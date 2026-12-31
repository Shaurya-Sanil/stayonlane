// The board: every task's live state (docs/SPEC.md section 5.3).
//
// A task's file on main is the plan. Progress happens on task branches:
// `start` commits "in-progress" there, and `done` moves the file to archive/
// there. So a task's live state is main's copy, overlaid with its branch's
// copy. Reading it needs no network: we use the branches git has already
// fetched, and report how old that fetch is.

import { stat } from 'node:fs/promises';
import path from 'node:path';
import { LanesError } from './errors.js';
import { git, readBlobs } from './git.js';
import { ARCHIVE_DIR, TASKS_DIR } from './paths.js';
import { listRefs, type RefInfo, type Repo } from './repo.js';
import { newerMain } from './team-commit.js';
import type { Settings } from './team.js';
import type { TaskState } from './snapshot-types.js';
import { parseTask, taskBranch, taskIdFromName, taskNumber, type Task } from './tasks.js';

// Defined in snapshot-types.ts, so the web UI can use it too.
export type { TaskState } from './snapshot-types.js';

export interface BoardTask {
  /** The live copy of the task (from its branch if it has one, else from main). */
  task: Task;
  state: TaskState;
  /** File name, e.g. "T-012-login-page.md". */
  fileName: string;
  /** The task branch, if one exists here or on the remote. */
  branch: string | null;
  /** Main's copy (the plan), or null if main doesn't have it. */
  onMain: Task | null;
  /** The newest commit on the task branch (here or on the remote); null without a branch. */
  lastCommitAt: Date | null;
  /** That commit's message, first line; null without a branch. */
  lastCommitSubject: string | null;
}

export interface Board {
  /** Sorted by task number. */
  tasks: BoardTask[];
  /** The main commit the board was read from (null in a repo with no commits). */
  mainRev: string | null;
  /** When branches were last downloaded from the remote; null if never. */
  fetchedAt: Date | null;
  warnings: string[];
}

/** A task branch's tip, here (local) or on the remote. */
interface BranchCopy {
  oid: string;
  local: boolean;
  committedAt: Date | null;
  subject: string;
}

/** Branches made by team changes on a protected main, not by tasks. */
const TEAM_BRANCH_PREFIX = 'lanes/team-';

export async function loadBoard(repo: Repo, settings: Settings): Promise<Board> {
  const { remote, mainBranch } = settings;
  const localMain = `refs/heads/${mainBranch}`;
  const remoteMain = `refs/remotes/${remote}/${mainBranch}`;
  const remoteLanes = `refs/remotes/${remote}/lanes/`;
  // Three git processes side by side: one lists main (both copies) and every
  // task branch; the other two list the task files on each copy of main. We
  // don't know yet which main is newer, but waiting to find out would cost
  // another round of git (~40 ms on Windows).
  const [refs, localFiles, remoteFiles] = await Promise.all([
    listRefs(repo, [localMain, remoteMain, 'refs/heads/lanes/', remoteLanes]),
    listMainFiles(repo, localMain),
    listMainFiles(repo, remoteMain),
  ]);
  const warnings: string[] = [];

  const oidOf = (name: string) => refs.find((ref) => ref.name === name)?.oid ?? null;
  const mainRev = await pickMain(repo, settings, oidOf(localMain), oidOf(remoteMain), warnings);
  const branches = taskBranches(refs, remote);
  const mainFiles = mainRev === oidOf(localMain) ? localFiles : remoteFiles;

  // Every file we need, read in one git process.
  const specs = mainFiles.map((file) => `${mainRev}:${file}`);
  for (const [fileName, copies] of branches) {
    for (const copy of copies) {
      specs.push(`${copy.oid}:${TASKS_DIR}/${fileName}`, `${copy.oid}:${ARCHIVE_DIR}/${fileName}`);
    }
  }
  const blobs = await readBlobs(repo.root, specs);

  const tasks = new Map<string, BoardTask>();
  // tasks/ first, then archive/, so an archived copy wins.
  for (const file of [...mainFiles].sort((a, b) => Number(isArchived(a)) - Number(isArchived(b)))) {
    const text = blobs.get(`${mainRev}:${file}`);
    if (text === null || text === undefined) {
      continue;
    }
    const task = parseTask(text, file);
    const fileName = path.posix.basename(file);
    // On main, archive/ means done. Otherwise the file's own status counts.
    const state = isArchived(file) ? 'done' : task.status;
    tasks.set(fileName, {
      task,
      state,
      fileName,
      branch: null,
      onMain: task,
      lastCommitAt: null,
      lastCommitSubject: null,
    });
  }

  for (const [fileName, copies] of branches) {
    const planned = tasks.get(fileName);
    if (planned?.state === 'done') {
      continue; // Merged: the branch is just left over.
    }
    const live = copies
      .map((copy) => readBranchCopy(blobs, copy, fileName))
      .filter((copy) => copy !== null);
    const winner = live[0];
    if (winner === undefined) {
      continue; // A branch without its task file: nothing to show.
    }
    warnAboutOwners(live, planned?.onMain ?? null, remote, warnings);
    const latest = newestCopy(copies);
    tasks.set(fileName, {
      task: winner.task,
      state: winner.archived || winner.task.status === 'done' ? 'in-review' : winner.task.status,
      fileName,
      branch: taskBranch(fileName),
      onMain: planned?.onMain ?? null,
      lastCommitAt: latest?.committedAt ?? null,
      lastCommitSubject: latest?.subject ?? null,
    });
  }

  return {
    tasks: [...tasks.values()].sort(
      (a, b) => (taskNumber(a.task.id) ?? 0) - (taskNumber(b.task.id) ?? 0),
    ),
    mainRev,
    fetchedAt: await lastFetch(repo),
    warnings,
  };
}

/** The newer of local main and the remote's main (they differ after a fetch or an offline change). */
async function pickMain(
  repo: Repo,
  settings: Settings,
  local: string | null,
  remote: string | null,
  warnings: string[],
): Promise<string | null> {
  const target = { remote: settings.remote, branch: settings.mainBranch };
  try {
    return await newerMain(repo, target, local, remote);
  } catch (error) {
    if (!(error instanceof LanesError)) {
      throw error;
    }
    // Both changed. A read-only command shouldn't fail over that: show the
    // remote's version and say how to fix it.
    warnings.push(`${error.message} Fix: ${error.fix}`);
    return remote;
  }
}

/**
 * The copy with the newest commit (here or on the remote), ignoring ones
 * without a time. Its time and message are the task's latest activity.
 */
function newestCopy(copies: BranchCopy[]): BranchCopy | null {
  let latest: { copy: BranchCopy; at: Date } | null = null;
  for (const copy of copies) {
    if (copy.committedAt !== null && (latest === null || copy.committedAt > latest.at)) {
      latest = { copy, at: copy.committedAt };
    }
  }
  return latest?.copy ?? null;
}

/** Task branches by task file name, local copy first (it's the newest you have). */
function taskBranches(refs: RefInfo[], remote: string): Map<string, BranchCopy[]> {
  const remotePrefix = `refs/remotes/${remote}/`;
  const branches = new Map<string, BranchCopy[]>();
  for (const ref of refs) {
    // "refs/heads/lanes/T-012-x" or "refs/remotes/origin/lanes/T-012-x" -> "lanes/T-012-x"
    let branch: string;
    let local: boolean;
    if (ref.name.startsWith('refs/heads/lanes/')) {
      branch = ref.name.slice('refs/heads/'.length);
      local = true;
    } else if (ref.name.startsWith(`${remotePrefix}lanes/`)) {
      branch = ref.name.slice(remotePrefix.length);
      local = false;
    } else {
      continue; // main
    }
    if (branch.startsWith(TEAM_BRANCH_PREFIX) || taskIdFromName(branch) === null) {
      continue;
    }
    const fileName = `${branch.slice('lanes/'.length)}.md`;
    const copies = branches.get(fileName) ?? [];
    copies.push({ oid: ref.oid, local, committedAt: ref.committedAt, subject: ref.subject });
    copies.sort((a, b) => Number(b.local) - Number(a.local));
    branches.set(fileName, copies);
  }
  return branches;
}

/** Paths of every task file in tasks/ and archive/ on a branch; empty if it doesn't exist. */
async function listMainFiles(repo: Repo, ref: string): Promise<string[]> {
  const { stdout } = await git(
    repo.root,
    ['ls-tree', '-z', '--name-only', ref, '--', `${TASKS_DIR}/`, `${ARCHIVE_DIR}/`],
    { allowFailure: true },
  );
  return stdout.split('\0').filter((file) => file.endsWith('.md'));
}

function isArchived(file: string): boolean {
  return file.startsWith(`${ARCHIVE_DIR}/`);
}

interface LiveCopy {
  task: Task;
  archived: boolean;
  local: boolean;
}

/** The task file on a branch: in tasks/, or already moved to archive/ by `done`. */
function readBranchCopy(
  blobs: Map<string, string | null>,
  copy: BranchCopy,
  fileName: string,
): LiveCopy | null {
  for (const archived of [true, false]) {
    const file = `${archived ? ARCHIVE_DIR : TASKS_DIR}/${fileName}`;
    const text = blobs.get(`${copy.oid}:${file}`);
    if (text !== null && text !== undefined) {
      return { task: parseTask(text, file), archived, local: copy.local };
    }
  }
  return null;
}

/** Two people working on one task is worth a warning; the board can't decide who's right. */
function warnAboutOwners(
  live: LiveCopy[],
  onMain: Task | null,
  remote: string,
  warnings: string[],
): void {
  const [first, second] = live;
  if (first === undefined) {
    return;
  }
  const id = first.task.id;
  if (second !== undefined && first.task.owner !== second.task.owner) {
    warnings.push(
      `${id}: your branch says ${first.task.owner ?? 'nobody'} is on it, but ${remote}'s says ${second.task.owner ?? 'nobody'}.`,
    );
  }
  if (
    onMain?.owner !== undefined &&
    first.task.owner !== undefined &&
    onMain.owner !== first.task.owner
  ) {
    warnings.push(
      `${id} is assigned to ${onMain.owner} on main, but ${first.task.owner} is working on it.`,
    );
  }
}

/**
 * When we last fetched: the time of .git/FETCH_HEAD, which every fetch
 * rewrites (ours, yours, or your IDE's). One file check, no git process.
 */
export async function lastFetch(repo: Repo): Promise<Date | null> {
  try {
    return (await stat(path.join(repo.commonDir, 'FETCH_HEAD'))).mtime;
  } catch {
    return null;
  }
}

/** A task that lists another in depends_on, and what else still holds it back. */
export interface WaitingTask {
  entry: BoardTask;
  /** Its other unfinished dependencies (empty: it can go ahead once `id` is done). */
  stillWaitsOn: string[];
}

/**
 * The unfinished tasks that wait on task `id`, so `done` and `sync` can say
 * "this one can go ahead now". Finished means done or in review, like the
 * board shows it; a dependency the board doesn't know counts as unfinished.
 */
export function tasksWaitingOn(board: Board, id: string): WaitingTask[] {
  const states = new Map(board.tasks.map((entry) => [entry.task.id, entry.state]));
  const finished = (taskId: string) => {
    const state = states.get(taskId);
    return state === 'done' || state === 'in-review';
  };
  return board.tasks
    .filter((entry) => entry.task.dependsOn.includes(id) && !finished(entry.task.id))
    .map((entry) => ({
      entry,
      stillWaitsOn: entry.task.dependsOn.filter((other) => other !== id && !finished(other)),
    }));
}
