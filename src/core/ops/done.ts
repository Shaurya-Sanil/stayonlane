// `stayonlane done`: finish your task (docs/SPEC.md section 6.1). On the
// task branch, the task file moves to archive/ with status done; that commit
// goes into the pull request, so merging the PR is what marks the task done
// for everyone. Running it again is safe: it re-pushes and re-checks the PR.

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadBoard, tasksWaitingOn } from '../board.js';
import { LanesError } from '../errors.js';
import { git, runProgram } from '../git.js';
import { compareUrl, githubRepoPath } from '../github.js';
import { requireCommitIdentity, resolveMe } from '../identity.js';
import { ARCHIVE_DIR, TASKS_DIR, toDiskPath } from '../paths.js';
import { atCommit, listRefs, remoteUrl, resolveRef, workingTree, type Repo } from '../repo.js';
import { fetchMain, parsePushResult } from '../team-commit.js';
import { displayName, loadTeam, type Settings } from '../team.js';
import { normalizeTaskId, parseTask, serializeTask, taskIdFromName, type Task } from '../tasks.js';
import { readTaskBody } from '../brief.js';
import { branchChanges, laneViolations, violationLines } from '../commit-check.js';
import {
  compareWithMain,
  isTaskBranch,
  requireNothingUnfinished,
  type MainCheck,
} from '../git-help.js';
import { quickChecks } from './ci.js';
import { mainTarget, requireEmail } from './shared.js';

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
  /** The task id, if given. Otherwise the task of the branch you're on. */
  taskId?: string;
  /** False with --no-pr. */
  openPr: boolean;
}

export async function finishTask(repo: Repo, options: DoneOptions): Promise<DoneResult> {
  await requireCommitIdentity(repo);
  const team = await loadTeam(workingTree(repo));
  const { settings } = team.config;
  const me = resolveMe(team, await requireEmail(repo));
  // First, so a half-done merge never gets committed with its conflict markers.
  await requireNothingUnfinished(repo, `${settings.command} done`);
  const { branch, fileName } = currentTaskBranch(repo, options.taskId, settings.command);

  const taskFile = `${TASKS_DIR}/${fileName}`;
  const archiveFile = `${ARCHIVE_DIR}/${fileName}`;
  const files = workingTree(repo);
  const open = await files.read(taskFile);
  const archived = await files.read(archiveFile);
  if (open === null && archived === null) {
    throw new LanesError(
      `${taskFile} isn't on this branch.`,
      'run "git log --stat" to see where it went, or ask your leader',
    );
  }
  const task = parseTask(open ?? archived ?? '', open !== null ? taskFile : archiveFile);
  if (task.owner !== me.id) {
    throw new LanesError(
      `${task.id} belongs to ${task.owner ? displayName(team, task.owner) : 'nobody'}, not you.`,
      `only its owner finishes it; to take it over, ask your leader: ${settings.command} assign ${task.id} ${me.id} --force`,
    );
  }
  await requireCleanTree(repo, task.id);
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
    await requireQuickChecks(repo, settings, task, fileName);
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
  let committed = false;
  let finished = task;
  if (open !== null) {
    if (!(await hasWorkCommits(repo, settings))) {
      warnings.push(
        `this branch has no commits besides the claim. If you meant to include work, commit it and run done again.`,
      );
    }
    finished = await markDone(repo, task, taskFile, archiveFile);
    committed = true;
  }

  // Would the pull request conflict? Better to hear it here than on GitHub.
  const main = await compareWithMain(repo, settings);
  const push = await pushBranch(repo, settings, branch);
  let pr: PullRequest = { kind: 'skipped' };
  if (push.ok && options.openPr && !autoMerge) {
    pr = await openPullRequest(repo, settings, branch, finished);
  }
  const checksUrl = autoMerge ? `https://github.com/${repoPath}/actions` : null;
  return {
    task: finished,
    branch,
    committed,
    push,
    pr,
    checksUrl,
    main,
    settings,
    waiting,
    warnings,
  };
}

/** The checks GitHub runs before it merges (SPEC 18.7), against main as just downloaded. */
async function requireQuickChecks(
  repo: Repo,
  settings: Settings,
  task: Task,
  fileName: string,
): Promise<void> {
  await fetchMain(repo, mainTarget(settings));
  const main =
    (await resolveRef(repo, `refs/remotes/${settings.remote}/${settings.mainBranch}`)) ??
    (await resolveRef(repo, `refs/heads/${settings.mainBranch}`));
  if (main === null) {
    return;
  }
  const team = await loadTeam(atCommit(repo, main));
  const failed = (await quickChecks(repo, team, main, task, fileName)).find(
    (check) => check.ok === false,
  );
  if (failed !== undefined) {
    throw new LanesError(failed.text, failed.fix ?? `fix it, commit, then run done again`);
  }
}

/** The task branch you're on, checked against the id you typed (if any). */
function currentTaskBranch(
  repo: Repo,
  typed: string | undefined,
  command: string,
): { branch: string; fileName: string } {
  const wanted = typed === undefined ? null : (normalizeTaskId(typed) ?? typed);
  const branch = repo.branch;
  if (!isTaskBranch(branch)) {
    throw new LanesError(
      branch === null
        ? `you're not on any branch (git calls this a "detached HEAD").`
        : `you're not on a task branch (you're on ${branch}).`,
      wanted
        ? `${command} start ${wanted}   (switches to its branch), then run done again`
        : `${command} start <task>   (switches to the task's branch), then run done again`,
    );
  }
  const id = taskIdFromName(branch);
  if (wanted !== null && wanted !== id) {
    throw new LanesError(
      `you're on the branch for ${id}, not ${wanted}.`,
      `${command} start ${wanted}   (switches to its branch), then run done again`,
    );
  }
  return { branch, fileName: `${branch.slice('lanes/'.length)}.md` };
}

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

/** Are there commits on this branch besides "T-012: start"? */
async function hasWorkCommits(repo: Repo, settings: Settings): Promise<boolean> {
  const mains = await listRefs(repo, [
    `refs/heads/${settings.mainBranch}`,
    `refs/remotes/${settings.remote}/${settings.mainBranch}`,
  ]);
  const { stdout } = await git(repo.root, [
    'log',
    '--format=%s',
    'HEAD',
    '--not',
    ...mains.map((ref) => ref.oid),
  ]);
  return stdout
    .split('\n')
    .some((subject) => subject.trim() !== '' && !CLAIM_SUBJECT.test(subject));
}

/**
 * The exact subject start writes: "T-012: start", or "T-012: start (taking
 * over from riya)". Exact, so a work commit like "T-012: start screen" counts.
 */
const CLAIM_SUBJECT = /^T-\d+: start( \(taking over from [^)]+\))?$/;

/** Moves the task file to archive/ with status done, and commits just that. */
async function markDone(
  repo: Repo,
  task: Task,
  taskFile: string,
  archiveFile: string,
): Promise<Task> {
  const finished: Task = { ...task, status: 'done' };
  const archivePath = toDiskPath(repo.root, archiveFile);
  await mkdir(path.dirname(archivePath), { recursive: true });
  await writeFile(archivePath, serializeTask(finished));
  await rm(toDiskPath(repo.root, taskFile));
  // The tree was clean, so these two paths are the only changes.
  await git(repo.root, ['add', '--all', '--', taskFile, archiveFile]);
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
