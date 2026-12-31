// `stayonlane done`: share your work (docs/SPEC.md sections 6.1 and 22). It
// asks how each requirement of the task was met, marks the task done on your
// branch (its file moves to archive/, with the answers in it) and pushes.
// GitHub's check then puts it on main as one clean commit, and we wait for
// that, so your next task starts from the newest version. Running it again is
// safe: it only changes the answers you give, pushes and waits.

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadBoard, tasksWaitingOn } from '../board.js';
import { memberBranch } from '../branches.js';
import { LanesError } from '../errors.js';
import { git, runProgram } from '../git.js';
import { compareUrl, githubRepoPath } from '../github.js';
import { requireCommitIdentity, resolveMe } from '../identity.js';
import { ARCHIVE_DIR, TASKS_DIR, toDiskPath } from '../paths.js';
import { atCommit, remoteUrl, resolveRef, workingTree, type Repo } from '../repo.js';
import { fetchMain, parsePushResult } from '../team-commit.js';
import { displayName, loadTeam, type Member, type Settings } from '../team.js';
import { requirementsOf, withAnswers, type Answers, type Requirement } from '../requirements.js';
import { normalizeTaskId, parseTask, serializeTask, type Task } from '../tasks.js';
import { readTaskBody } from '../brief.js';
import { branchChanges, laneViolations, violationLines } from '../commit-check.js';
import { compareWithMain, requireNothingUnfinished, type MainCheck } from '../git-help.js';
import { quickChecks } from './ci.js';
import { catchUp, type CatchUp } from './catch-up.js';
import { fetchEverything, mainTarget, requireEmail } from './shared.js';
import { updateMain } from './sync.js';

export type PullRequest =
  | { kind: 'created'; url: string }
  | { kind: 'already-open'; url: string | null }
  /** gh isn't available: a link that opens GitHub's "new pull request" page. */
  | { kind: 'compare'; url: string }
  /** Not a GitHub remote: the person opens it by hand. */
  | { kind: 'manual' }
  | { kind: 'skipped' };

export interface DoneResult {
  task: Task;
  /** Requirements that aren't met, as `done` was told. */
  missing: Requirement[];
  branch: string;
  /** False if the task was already marked done here (a re-run). */
  committed: boolean;
  push: { ok: true } | { ok: false; reason: string };
  pr: PullRequest;
  /**
   * With merge: auto on GitHub, the page where the check that merges it runs
   * (no pull request is opened); null otherwise.
   */
  checksUrl: string | null;
  /** Did it reach main while we waited? Null when nothing merges it by itself, or with wait: false. */
  merged: boolean | null;
  /** After the merge: what your branch got from the team. */
  caughtUp: CatchUp | null;
  /** How the branch stands against main (null if there's no main to compare with). */
  main: MainCheck | null;
  settings: Settings;
  /** Unfinished tasks that wait on this one, so their people hear it's ready. */
  waiting: DoneWaiting[];
  warnings: string[];
}

/** One task that waits on the task you finished. */
export interface DoneWaiting {
  id: string;
  title: string;
  /** Its owner's name, or null if nobody has it yet. */
  owner: string | null;
  /** True if it's yours. */
  mine: boolean;
  /** Its other unfinished dependencies (empty: it can go ahead once yours is merged). */
  stillWaitsOn: string[];
}

export interface DoneOptions {
  /** The task id, if given. Otherwise your one task in progress. */
  taskId?: string;
  /** How each requirement was met, or that it's missing. */
  answers?: Answers;
  /** False with --no-pr. */
  openPr: boolean;
  /** How long to wait for GitHub to merge it, in milliseconds (0: don't). */
  waitMs?: number;
}

export async function finishTask(repo: Repo, options: DoneOptions): Promise<DoneResult> {
  await requireCommitIdentity(repo);
  const team = await loadTeam(workingTree(repo));
  const { settings } = team.config;
  const me = resolveMe(team, await requireEmail(repo));
  // First, so a half-done merge never gets committed with its conflict markers.
  await requireNothingUnfinished(repo, `${settings.command} done`);
  const branch = memberBranch(me.id);
  if (repo.branch !== branch) {
    throw new LanesError(
      `your work is shared from your own branch, ${branch}, and you're ${repo.branch === null ? 'not on any branch (git calls this a "detached HEAD")' : `on ${repo.branch}`}.`,
      `${settings.command} start ${options.taskId ?? '<task>'}   (switches to it), then run done again`,
    );
  }
  const { fileName, task, open } = await taskToFinish(repo, settings, me, options.taskId);
  const taskFile = `${TASKS_DIR}/${fileName}`;
  const archiveFile = `${ARCHIVE_DIR}/${fileName}`;
  await requireCleanTree(repo, task.id);
  const answered = answerRequirements(task, options.answers ?? new Map(), settings.command);
  // The team's latest work first, so what you share is checked together with it
  // (and GitHub may have added its link to your branch since the last time you
  // shared). A conflict, or being offline, is reported further on.
  if ((await remoteUrl(repo, settings.remote)) !== null) {
    await fetchEverything(repo, settings.remote);
    await catchUp(repo, settings, me.id);
  }
  // Read before anything changes, so a problem here leaves nothing half done.
  const waiting: DoneWaiting[] = tasksWaitingOn(await loadBoard(repo, settings), task.id).map(
    ({ entry, stillWaitsOn }) => ({
      id: entry.task.id,
      title: entry.task.title,
      owner: entry.task.owner === undefined ? null : displayName(team, entry.task.owner),
      mine: entry.task.owner === me.id,
      stillWaitsOn,
    }),
  );

  // With merge: auto, GitHub's check merges the task, and it fails on the
  // quick checks: better to hear it here, before anything is pushed.
  const url = await remoteUrl(repo, settings.remote);
  const repoPath = url === null ? null : githubRepoPath(url);
  const autoMerge = settings.merge === 'auto' && repoPath !== null;
  if (autoMerge) {
    await requireQuickChecks(repo, settings, me);
  }

  const warnings: string[] = [];
  // Last chance to notice an out-of-lane edit before the pull request goes up.
  const changed = await branchChanges(repo, settings);
  const outside = laneViolations(team, me.id, changed.files);
  if (outside.length > 0) {
    const owners = [...new Set(outside.flatMap((v) => v.lane.owners))]
      .map((id) => displayName(team, id))
      .join(' and ');
    warnings.push(
      [
        "this branch changes files in someone else's lane:",
        ...violationLines(team, outside),
        `Say so in the pull request, so ${owners} can review those files.`,
      ].join('\n'),
    );
  }
  if (open && !(await hasWork(repo, settings))) {
    warnings.push(
      'there are no changes in here besides the task itself. If you meant to include work, commit it and run done again.',
    );
  }
  const committed = open || answered.body !== task.body;
  const finished = committed ? await markDone(repo, answered, taskFile, archiveFile, open) : task;

  // Would the pull request conflict? Better to hear it here than on GitHub.
  const main = await compareWithMain(repo, settings);
  const push = await pushBranch(repo, settings, branch);
  let pr: PullRequest = { kind: 'skipped' };
  if (push.ok && options.openPr && !autoMerge) {
    pr = await openPullRequest(repo, settings, branch, finished);
  }
  const checksUrl = autoMerge ? `https://github.com/${repoPath}/actions` : null;
  const waitMs = options.waitMs ?? 0;
  const merged =
    autoMerge && push.ok && waitMs > 0
      ? await waitForMerge(repo, settings, archiveFile, waitMs)
      : null;
  let caughtUp: CatchUp | null = null;
  if (merged === true && url !== null) {
    await fetchEverything(repo, settings.remote);
    await updateMain(repo, settings, url);
    caughtUp = await catchUp(repo, settings, me.id);
  }
  return {
    task: finished,
    missing: requirementsOf(finished.body).filter(({ answer }) => answer?.met === false),
    branch,
    committed,
    push,
    pr,
    checksUrl,
    merged,
    caughtUp,
    main,
    settings,
    waiting,
    warnings,
  };
}

/** The checks GitHub runs before it merges (SPEC 18.7), against main as just downloaded. */
async function requireQuickChecks(repo: Repo, settings: Settings, me: Member): Promise<void> {
  const main =
    (await resolveRef(repo, `refs/remotes/${settings.remote}/${settings.mainBranch}`)) ??
    (await resolveRef(repo, `refs/heads/${settings.mainBranch}`));
  if (main === null) {
    return;
  }
  const team = await loadTeam(atCommit(repo, main));
  const failed = (await quickChecks(repo, team, main, me.id)).find((check) => check.ok === false);
  if (failed !== undefined) {
    throw new LanesError(failed.text, failed.fix ?? `fix it, commit, then run done again`);
  }
}

/** The task `done` is about: the one you named, else your one task in progress. */
async function taskToFinish(
  repo: Repo,
  settings: Settings,
  me: Member,
  typed: string | undefined,
): Promise<{ fileName: string; task: Task; open: boolean }> {
  const { command } = settings;
  const wanted = typed === undefined ? null : (normalizeTaskId(typed) ?? typed);
  const mine = (await readTasks(repo, TASKS_DIR)).filter(({ task }) => task.owner === me.id);
  const started = mine.filter(({ task }) => task.status === 'in-progress');
  if (wanted === null) {
    const [first, second] = started;
    if (first !== undefined && second === undefined) {
      return { ...first, open: true };
    }
    if (first !== undefined) {
      throw new LanesError(
        `you're on more than one task: ${started.map(({ task }) => `${task.id} ${task.title}`).join(', ')}.`,
        `say which one is finished: ${command} done ${first.task.id}`,
      );
    }
  } else {
    const found = started.find(({ task }) => task.id === wanted);
    if (found !== undefined) {
      return { ...found, open: true };
    }
  }
  // Run again: to push once more, or to answer a requirement that was missing.
  const board = await loadBoard(repo, settings);
  const id =
    wanted ??
    board.tasks.filter(({ task, state }) => state === 'in-review' && task.owner === me.id).at(-1)
      ?.task.id;
  const archived = (await readTasks(repo, ARCHIVE_DIR)).find(({ task }) => task.id === id);
  if (archived !== undefined && archived.task.owner === me.id) {
    return { ...archived, open: false };
  }
  if (wanted === null) {
    throw new LanesError(
      "you haven't started a task, so there's nothing to share.",
      `${command} start <task>, or ${command} start "<what you built>"`,
    );
  }
  const entry = board.tasks.find(({ task }) => task.id === wanted);
  if (entry === undefined) {
    throw new LanesError(`there's no task ${wanted}.`, `${command} status   (to see tasks)`);
  }
  const { task } = entry;
  throw task.owner === me.id || task.owner === undefined
    ? new LanesError(`you haven't started ${task.id} yet.`, `${command} start ${task.id}`)
    : new LanesError(
        `${task.id} belongs to ${displayName(await loadTeam(workingTree(repo)), task.owner)}, not you.`,
        `only its owner finishes it; to take it over, ask your leader: ${command} assign ${task.id} ${me.id} --force`,
      );
}

async function readTasks(repo: Repo, folder: string): Promise<{ fileName: string; task: Task }[]> {
  const files = workingTree(repo);
  const names = (await files.list(folder)).filter((name) => name.endsWith('.md')).sort();
  return Promise.all(
    names.map(async (fileName) => {
      const file = `${folder}/${fileName}`;
      return { fileName, task: parseTask((await files.read(file)) ?? '', file) };
    }),
  );
}

/**
 * The task with its answers written in. "Done" isn't taken on trust: every
 * requirement gets one, even if that's "missing", and the team sees it.
 */
function answerRequirements(task: Task, answers: Answers, command: string): Task {
  const requirements = requirementsOf(task.body);
  const unknown = [...answers.keys()].find((n) => requirements[n - 1] === undefined);
  if (unknown !== undefined) {
    throw new LanesError(
      `${task.id} has no requirement ${unknown}: ${requirements.length === 0 ? 'it has none' : `it has 1 to ${requirements.length}`}.`,
      `${command} done ${task.id}   (lists them)`,
    );
  }
  const body = withAnswers(task.body, answers);
  const open = requirementsOf(body).flatMap(({ text, answer }, i) =>
    answer === null ? [`  ${i + 1}. ${text}`] : [],
  );
  if (open.length > 0) {
    throw new LanesError(
      [`say how ${task.id} ${task.title} meets each requirement:`, ...open].join('\n'),
      `${command} done ${task.id} --met "1: <how>" --missing "2: <why>"   (one for each; missing ones are shared too, and the team sees them)`,
    );
  }
  return { ...task, body };
}

/** Asks GitHub every few seconds whether the task is on main yet. */
async function waitForMerge(
  repo: Repo,
  settings: Settings,
  archiveFile: string,
  waitMs: number,
): Promise<boolean> {
  const mine = await atCommit(repo, 'HEAD').read(archiveFile);
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await sleep(MERGE_POLL_MS);
    await fetchMain(repo, mainTarget(settings));
    const main = `refs/remotes/${settings.remote}/${settings.mainBranch}`;
    if ((await atCommit(repo, main).read(archiveFile)) === mine) {
      return true;
    }
  }
  return false;
}

/** The check takes half a minute or more, so asking more often wouldn't help. */
const MERGE_POLL_MS = 5_000;

/** done needs everything committed: what's left out wouldn't be in the pull request. */
async function requireCleanTree(repo: Repo, taskId: string): Promise<void> {
  const { stdout } = await git(repo.root, ['status', '--porcelain', '--untracked-files=all']);
  const files = stdout
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => line.slice(3));
  if (files.length > 0) {
    const shown =
      files.slice(0, 3).join(', ') + (files.length > 3 ? `, +${files.length - 3} more` : '');
    throw new LanesError(
      `you have changes that aren't committed: ${shown}.`,
      `git add -A && git commit -m "${taskId}: <what you did>"   (then run done again)`,
    );
  }
}

/** Does your branch have anything for main besides task files? */
async function hasWork(repo: Repo, settings: Settings): Promise<boolean> {
  const { files } = await branchChanges(repo, settings);
  return files.some((file) => !file.startsWith('.team/'));
}

/** Moves the task file to archive/ with status done and its answers, and commits just that. */
async function markDone(
  repo: Repo,
  task: Task,
  taskFile: string,
  archiveFile: string,
  open: boolean,
): Promise<Task> {
  const finished: Task = { ...task, status: 'done' };
  const archivePath = toDiskPath(repo.root, archiveFile);
  await mkdir(path.dirname(archivePath), { recursive: true });
  await writeFile(archivePath, serializeTask(finished));
  if (open) {
    await rm(toDiskPath(repo.root, taskFile));
  }
  // The tree was clean, so these are the only changes.
  await git(repo.root, ['add', '--all', '--', ...(open ? [taskFile] : []), archiveFile]);
  await git(repo.root, ['commit', '--quiet', '-m', `${task.id}: done`]);
  return finished;
}

async function pushBranch(
  repo: Repo,
  settings: Settings,
  branch: string,
): Promise<DoneResult['push']> {
  if ((await remoteUrl(repo, settings.remote)) === null) {
    return { ok: false, reason: 'no remote' };
  }
  const result = await git(
    repo.root,
    [
      'push',
      '--porcelain',
      '--set-upstream',
      settings.remote,
      `refs/heads/${branch}:refs/heads/${branch}`,
    ],
    { allowFailure: true },
  );
  const push = parsePushResult(result.code, result.stdout, result.stderr);
  if (push.result === 'ok') {
    return { ok: true };
  }
  if (push.result === 'behind') {
    throw new LanesError(
      `${settings.remote}/${branch} has commits you don't have (did someone else push to it?).`,
      `git pull --no-rebase   (a merge), then run: ${settings.command} done`,
    );
  }
  return { ok: false, reason: push.reason };
}

/**
 * Opens the pull request with GitHub's `gh` tool when it's installed and
 * logged in; otherwise gives the link to GitHub's "new pull request" page.
 */
async function openPullRequest(
  repo: Repo,
  settings: Settings,
  branch: string,
  task: Task,
): Promise<PullRequest> {
  const url = await remoteUrl(repo, settings.remote);
  if (url === null || githubRepoPath(url) === null) {
    return { kind: 'manual' };
  }
  const { goal } = readTaskBody(task.body);
  const body = [
    `Task ${task.id}: ${task.title} (lane ${task.lane})`,
    ...(goal ? ['', `Goal: ${goal}`] : []),
    '',
    `Merging this marks ${task.id} as done for the whole team (its task file moves to .team/archive/).`,
  ].join('\n');

  try {
    const result = await runProgram(
      'gh',
      [
        'pr',
        'create',
        '--base',
        settings.mainBranch,
        '--head',
        branch,
        '--title',
        `${task.id}: ${task.title}`,
        '--body',
        body,
      ],
      { cwd: repo.root, env: { GH_PROMPT_DISABLED: '1' } },
    );
    const output = result.stdout.toString();
    const link = /https:\/\/\S+\/pull\/\d+/.exec(`${output}\n${result.stderr}`)?.[0] ?? null;
    if (result.code === 0 && link !== null) {
      return { kind: 'created', url: link };
    }
    if (/already exists/i.test(result.stderr)) {
      return { kind: 'already-open', url: link };
    }
  } catch {
    // gh isn't installed: fall through to the link.
  }
  // gh missing, not logged in, or it failed: the link works for everyone.
  const link = compareUrl(url, settings.mainBranch, branch);
  return link === null ? { kind: 'manual' } : { kind: 'compare', url: link };
}
