// `stayonlane start <task>`: claim a task on your own branch (docs/SPEC.md
// sections 6.1 and 22). Your branch first gets everyone's latest work, then
// the claim: a small commit of the task file, pushed so teammates see it.
// Main is never touched, so claiming can't conflict with anyone.

import { writeFile } from 'node:fs/promises';
import { loadBoard, type Board, type BoardTask } from '../board.js';
import { memberBranch } from '../branches.js';
import { LanesError, UsageError } from '../errors.js';
import { firstLine, git } from '../git.js';
import { requireCommitIdentity, resolveMe } from '../identity.js';
import { TASKS_DIR, toDiskPath } from '../paths.js';
import { listRefs, remoteUrl, workingTree, type Repo } from '../repo.js';
import { commitTeamChange, parsePushResult } from '../team-commit.js';
import { slugify } from '../text.js';
import { displayName, lanesOf, type Lane, type Member, type Settings, type Team } from '../team.js';
import { normalizeTaskId, parseTask, serializeTask, type Task } from '../tasks.js';
import { addTask, taskIdsOnBranches } from './leader.js';
import { loadFreshTeam, loadTeamAndMe, mainTarget, requireEmail } from './shared.js';
import { requireNothingUnfinished } from '../git-help.js';
import { catchUp, type CatchUp } from './catch-up.js';

export interface StartResult {
  /**
   * started = claimed now; taken-over = claimed from someone else because the
   * leader assigned it to you; switched = it was already yours, and you're
   * back on your branch; already-on-it = you were on it already.
   */
  kind: 'started' | 'taken-over' | 'switched' | 'already-on-it';
  task: Task;
  branch: string;
  /** Did the claim reach the remote? Null when there was nothing new to push. */
  push: { ok: true } | { ok: false; reason: string } | null;
  /** What your branch got from the team before you began. */
  caughtUp: CatchUp;
  /** True if uncommitted changes came along to your branch. */
  carriedChanges: boolean;
  /** The folders this task may change, for the "what next" hint: the person's lanes. */
  lanePaths: string[];
  settings: Settings;
  warnings: string[];
}

export async function startTask(repo: Repo, input: string): Promise<StartResult> {
  const taskId = normalizeTaskId(input);
  if (taskId === null) {
    throw new UsageError(`"${input}" isn't a task id.`, 'use one from the board, e.g. start T-012');
  }
  await requireCommitIdentity(repo);
  const email = await requireEmail(repo);

  // Download everyone's latest claims before deciding anything.
  const fresh = await loadFreshTeam(repo, 'all');
  const { team } = fresh;
  const { settings } = team.config;
  // Switching branches in the middle of a merge would mix the two up.
  await requireNothingUnfinished(repo, `${settings.command} start ${taskId}`);
  const me = resolveMe(team, email);
  const board = await loadBoard(repo, settings);
  const entry = board.tasks.find((candidate) => candidate.task.id === taskId);
  if (!entry) {
    throw new LanesError(
      `there's no task ${taskId}.`,
      `${settings.command} status   (to see tasks)`,
    );
  }

  const warnings: string[] = [];
  if (fresh.offlineReason !== null) {
    warnings.push(
      `couldn't check teammates' latest claims (${fresh.offlineReason}), so someone may have started ${taskId} already.`,
    );
  }
  let kind: StartResult['kind'] = decide(entry, me, team, settings.command);
  const branch = memberBranch(me.id);
  if (kind === 'switched' && repo.branch === branch) {
    kind = 'already-on-it';
  }

  const carriedChanges = repo.branch !== branch && (await hasUncommittedChanges(repo));
  if (repo.branch !== branch) {
    await switchToYourBranch(repo, settings.remote, branch, board);
  }
  const caughtUp = await catchUp(repo, settings, me.id);
  const { task, committed } = await claim(repo, entry, me, kind);
  const push = await shareBranch(repo, settings, branch, committed);

  warnings.push(
    ...laneWarnings(team, me, task),
    ...dependencyWarnings(task, board),
    ...notMergedWarnings(board, me, task),
    ...(kind === 'taken-over' && entry.branch !== null
      ? [
          `what ${displayName(team, entry.task.owner ?? '')} already did on ${task.id} is on ${settings.remote}/${entry.branch}; to continue from it: git merge ${settings.remote}/${entry.branch}`,
        ]
      : []),
  );
  return {
    kind,
    task,
    branch,
    push,
    caughtUp,
    carriedChanges,
    lanePaths: lanesOf(team, me.id).flatMap((lane) => lane.paths),
    settings,
    warnings,
  };
}

/**
 * `start "<what>"`: something of your own, on your own part. No leader has to
 * add a task for it first: it becomes a task by itself, so everyone still
 * sees on the board what you're up to.
 */
export async function startOwn(repo: Repo, what: string, laneId?: string): Promise<StartResult> {
  const { team, me } = await loadTeamAndMe(repo);
  const { settings } = team.config;
  const title = what.trim().replace(/\s+/g, ' ');
  if (title === '' || title.length > 80) {
    throw new LanesError(
      'say in 1-80 characters what you want to add.',
      `${settings.command} start "Photo gallery"`,
    );
  }
  const lane = ownLane(team, me, laneId, title);
  // Before anything is saved: start would refuse these too, but then the task would be there.
  await requireNothingUnfinished(repo, `${settings.command} start "${title}"`);
  const branchIds = await taskIdsOnBranches(repo, team);
  let id = '';
  const outcome = await commitTeamChange(repo, mainTarget(settings), {
    message: `team: ${me.name} adds ${title}`,
    slug: `own-${slugify(title, 30)}`,
    async apply(files) {
      const task = {
        title,
        lane: lane.id,
        owner: me.id,
        from: me.id,
        body: `Goal: ${title}\nAcceptance:\n- ${me.name} likes how it looks and works\n`,
      };
      ({ id } = await addTask(files, branchIds, task, []));
    },
  });
  if (outcome.kind === 'pull-request') {
    throw new LanesError(
      `main only changes through pull requests here, so ${id} waits in one${outcome.url === null ? '' : `: ${outcome.url}`}.`,
      `merge it, then: ${settings.command} start ${id}`,
    );
  }
  return startTask(repo, id);
}

/** Which of your lanes it goes in. */
function ownLane(team: Team, me: Member, laneId: string | undefined, title: string): Lane {
  const { command } = team.config.settings;
  const lanes = lanesOf(team, me.id);
  const lane = laneId === undefined ? lanes[0] : lanes.find(({ id }) => id === laneId);
  if (lane === undefined) {
    throw laneId === undefined
      ? new LanesError(
          "you don't have a part of your own yet.",
          me.role === 'leader'
            ? `${command} plan   (or: ${command} task new "${title}" --lane <lane>)`
            : 'ask your leader to give you one',
        )
      : new LanesError(
          `${laneId} isn't your part.`,
          `ask its owner: ${command} request ${laneId} "${title}"`,
        );
  }
  if (laneId === undefined && lanes.length > 1) {
    throw new LanesError(
      `you have more than one part: ${lanes.map(({ id }) => id).join(', ')}.`,
      `say which: ${command} start "${title}" --lane ${lane.id}`,
    );
  }
  return lane;
}

/** May `me` start this task? Throws a clear error if not. */
function decide(
  entry: BoardTask,
  me: Member,
  team: Team,
  command: string,
): 'started' | 'taken-over' | 'switched' {
  const { task } = entry;
  if (entry.state === 'done') {
    throw new LanesError(`${task.id} is already done.`, 'ask your leader for a follow-up task');
  }
  const owner = task.owner;
  const ownerName = owner === undefined ? '' : displayName(team, owner);
  const leaderHint = `pick another task (${command} status), or ask your leader to assign it to you`;

  if (entry.branch !== null && owner !== undefined && owner !== me.id) {
    // Someone has claimed it on its branch. The leader can still hand it to
    // you (assign --force), which shows as you being the owner on main.
    if (entry.onMain?.owner === me.id && entry.state !== 'in-review') {
      return 'taken-over';
    }
    const what = entry.state === 'in-review' ? 'finished and in review' : 'in progress';
    throw new LanesError(`${task.id} is ${what} by ${ownerName}.`, leaderHint);
  }
  if (entry.branch !== null && owner === me.id) {
    return 'switched';
  }
  if (owner !== undefined && owner !== me.id) {
    throw new LanesError(`${task.id} is assigned to ${ownerName}.`, leaderHint);
  }
  return 'started';
}

/** Switches to your branch: the one here, else the remote's, else a new one from main. */
async function switchToYourBranch(
  repo: Repo,
  remote: string,
  branch: string,
  board: Board,
): Promise<void> {
  const local = await listRefs(repo, [`refs/heads/${branch}`]);
  const onRemote = await listRefs(repo, [`refs/remotes/${remote}/${branch}`]);
  let args: string[];
  if (local.length > 0) {
    args = ['switch', branch];
  } else if (onRemote.length > 0) {
    args = ['switch', '-c', branch, '--track', `${remote}/${branch}`];
  } else if (board.mainRev !== null) {
    // From the newest main we have, so you start from everyone's latest work.
    args = ['switch', '-c', branch, board.mainRev];
  } else {
    throw new LanesError('this repo has no commits yet.', 'git commit --allow-empty -m "Start"');
  }

  const result = await git(repo.root, args, { allowFailure: true });
  if (result.code !== 0) {
    throw new LanesError(
      `couldn't switch to ${branch}: ${firstLine(result.stderr)}`,
      'commit your changes, or put them aside with "git stash", then run start again',
    );
  }
}

/** Marks the task in-progress and yours, and commits only that file (if it wasn't already). */
async function claim(
  repo: Repo,
  entry: BoardTask,
  me: Member,
  kind: StartResult['kind'],
): Promise<{ task: Task; committed: boolean }> {
  if (entry.state === 'in-review') {
    // Back to fix something: it's already marked done on your branch.
    return { task: entry.task, committed: false };
  }
  const file = taskFile(entry);
  const text = await workingTree(repo).read(file);
  if (text === null) {
    throw new LanesError(
      `${file} is missing on branch ${repo.branch ?? '(unknown)'}.`,
      'run "git log --stat" to see where it went, or ask your leader',
    );
  }
  const task = parseTask(text, file);
  if (task.status === 'in-progress' && task.owner === me.id) {
    return { task, committed: false };
  }
  const claimed: Task = { ...task, status: 'in-progress', owner: me.id };
  await writeFile(toDiskPath(repo.root, file), serializeTask(claimed));
  // From the board: main's copy of the file already says it's yours.
  const { owner } = entry.task;
  const previous = kind === 'taken-over' && owner ? ` (taking over from ${owner})` : '';
  // "-- <file>" commits only the task file, even if you have other changes staged.
  await git(repo.root, ['commit', '--quiet', '-m', `${task.id}: start${previous}`, '--', file]);
  return { task: claimed, committed: true };
}

/** Pushes your branch so teammates see the claim. */
async function shareBranch(
  repo: Repo,
  settings: Settings,
  branch: string,
  committed: boolean,
): Promise<StartResult['push']> {
  const { remote } = settings;
  if ((await remoteUrl(repo, remote)) === null) {
    return { ok: false, reason: 'no remote' };
  }
  const onRemote = await listRefs(repo, [`refs/remotes/${remote}/${branch}`]);
  if (!committed && onRemote.length > 0) {
    return null; // Nothing new to share.
  }
  const result = await git(
    repo.root,
    ['push', '--porcelain', '--set-upstream', remote, `refs/heads/${branch}:refs/heads/${branch}`],
    { allowFailure: true },
  );
  const push = parsePushResult(result.code, result.stdout, result.stderr);
  if (push.result === 'ok') {
    return { ok: true };
  }
  if (push.result === 'behind') {
    // Your other computer pushed between our fetch and our push.
    throw new LanesError(
      `${settings.remote}/${branch} has newer work of yours, so this claim is only on this computer.`,
      `${settings.command} sync, then: git push`,
    );
  }
  return { ok: false, reason: push.reason };
}

/** Your last share is still on its way: what you commit now goes in with it. */
function notMergedWarnings(board: Board, me: Member, task: Task): string[] {
  const waiting = board.tasks
    .filter(
      (entry) =>
        entry.task.owner === me.id && entry.state === 'in-review' && entry.task.id !== task.id,
    )
    .map((entry) => entry.task.id);
  return waiting.length === 0
    ? []
    : [`${waiting.join(' and ')} isn't on main yet, so what you push now goes in with it.`];
}

function laneWarnings(team: Team, me: Member, task: Task): string[] {
  if (lanesOf(team, me.id).some((lane) => lane.id === task.lane)) {
    return [];
  }
  return [
    `${task.id} is in lane ${task.lane}, which isn't one of yours, so your commits there count as outside your lane.`,
  ];
}

function dependencyWarnings(task: Task, board: Board): string[] {
  const warnings: string[] = [];
  for (const id of task.dependsOn) {
    const dependency = board.tasks.find((entry) => entry.task.id === id);
    if (dependency && dependency.state !== 'done') {
      warnings.push(
        `${task.id} depends on ${id} (${dependency.task.title}), which is ${dependency.state}. ` +
          `You may need to wait for it or agree on the interface first.`,
      );
    }
  }
  return warnings;
}

function taskFile(entry: BoardTask): string {
  return `${TASKS_DIR}/${entry.fileName}`;
}

/** Changes to tracked files that aren't committed (new untracked files don't count). */
async function hasUncommittedChanges(repo: Repo): Promise<boolean> {
  const { stdout } = await git(repo.root, ['status', '--porcelain', '--untracked-files=no']);
  return stdout.trim() !== '';
}
