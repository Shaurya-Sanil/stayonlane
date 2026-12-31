// The board: every task's live state (docs/SPEC.md section 5.3).
//
// A task's file on main is the plan. Progress happens on each person's own
// branch (lanes/<id>): `start` commits "in-progress" there, and `done` moves
// the file to archive/ there. So a task's live state is main's copy, overlaid
// with the copy on the branch of whoever has it. Reading it needs no network:
// we use the branches git has already fetched, and report how old that fetch is.

import { stat } from 'node:fs/promises';
import path from 'node:path';
import { branchMember, memberBranch, oldBranchTask } from './branches.js';
import { LanesError } from './errors.js';
import { git, readBlobs } from './git.js';
import { ARCHIVE_DIR, TASKS_DIR } from './paths.js';
import { listRefs, type RefInfo, type Repo } from './repo.js';
import { newerMain } from './team-commit.js';
import type { Settings } from './team.js';
import type { TaskState } from './snapshot-types.js';
import { parseTask, taskNumber, type Task } from './tasks.js';

// Defined in snapshot-types.ts, so the web UI can use it too.
export type { TaskState } from './snapshot-types.js';

export interface BoardTask {
  /** The live copy of the task (from its branch if it has one, else from main). */
  task: Task;
  state: TaskState;
  /** File name, e.g. "T-012-login-page.md". */
  fileName: string;
  /** The branch of the person who has it, once they started it. */
  branch: string | null;
  /** Main's copy (the plan), or null if main doesn't have it. */
  onMain: Task | null;
  /** The newest commit on that branch (here or on the remote); null without a branch. */
  lastCommitAt: Date | null;
  /** That commit's message, first line; null without a branch, or when it's about another task. */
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

/** The tip of someone's branch, here (local) or on the remote. */
interface BranchCopy {
  oid: string;
  local: boolean;
  committedAt: Date | null;
  subject: string;
}

export async function loadBoard(repo: Repo, settings: Settings): Promise<Board> {
  const { remote, mainBranch } = settings;
  const localMain = `refs/heads/${mainBranch}`;
  const remoteMain = `refs/remotes/${remote}/${mainBranch}`;
  const remoteLanes = `refs/remotes/${remote}/lanes/`;
  // Three git processes side by side: one lists main (both copies) and
  // everyone's branch; the other two list the task files on each copy of main. We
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
  const branches = memberBranches(refs, remote);
  const mainFiles = mainRev === oidOf(localMain) ? localFiles : remoteFiles;

  // Every file we need, read in one git process.
  const specs = mainFiles.map((file) => `${mainRev}:${file}`);
  const openFiles = mainFiles
    .filter((file) => !isArchived(file))
    .map((file) => path.posix.basename(file));
  for (const copy of [...branches.values()].flat()) {
    for (const fileName of openFiles) {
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

  for (const [fileName, planned] of tasks) {
    if (planned.state === 'done') {
      continue; // Merged: what branches say about it is old.
    }
    const claim = claimOf(blobs, branches, fileName, planned.task, remote, warnings);
    if (claim === null) {
      continue;
    }
    const latest = newestCopy(claim.copies);
    tasks.set(fileName, {
      ...planned,
      task: claim.live.task,
      state: claim.live.archived ? 'in-review' : 'in-progress',
      branch: memberBranch(claim.member),
      lastCommitAt: latest?.committedAt ?? null,
      lastCommitSubject: aboutTask(latest?.subject ?? null, planned.task.id),
    });
  }
  warnAboutOldBranches(refs, tasks, warnings);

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

/** Everyone's branch by member id, local copy first (it's the newest you have). */
function memberBranches(refs: RefInfo[], remote: string): Map<string, BranchCopy[]> {
  const branches = new Map<string, BranchCopy[]>();
  for (const ref of refs) {
    // "refs/heads/lanes/riya" or "refs/remotes/origin/lanes/riya" -> "riya"
    const local = ref.name.startsWith('refs/heads/');
    const member = branchMember(
      ref.name.replace(local ? 'refs/heads/' : `refs/remotes/${remote}/`, ''),
    );
    if (member === null) {
      continue; // main, or a branch from before everyone had their own.
    }
    const copies = branches.get(member) ?? [];
    copies.push({ oid: ref.oid, local, committedAt: ref.committedAt, subject: ref.subject });
    copies.sort((a, b) => Number(b.local) - Number(a.local));
    branches.set(member, copies);
  }
  return branches;
}

interface Claim {
  member: string;
  copies: BranchCopy[];
  live: LiveCopy;
}

/**
 * Who is on this task, from their own branch. A branch also carries copies of
 * everyone else's task files, so only what it says about its own person counts.
 */
function claimOf(
  blobs: Map<string, string | null>,
  branches: Map<string, BranchCopy[]>,
  fileName: string,
  onMain: Task,
  remote: string,
  warnings: string[],
): Claim | null {
  const claims: Claim[] = [];
  for (const [member, copies] of branches) {
    const live = copies
      .map((copy) => readBranchCopy(blobs, copy, fileName))
      .find(
        (copy) =>
          copy !== null &&
          copy.task.owner === member &&
          (copy.archived || copy.task.status === 'in-progress'),
      );
    if (live) {
      claims.push({ member, copies, live });
    }
  }
  // Two claims: a leader gave it to someone else, or two people started it at once.
  const given = claims.find(({ member }) => member === onMain.owner);
  const claim = given ?? claims[0];
  if (claim === undefined) {
    return null;
  }
  if (claims.length > 1 && given === undefined) {
    warnings.push(
      `${onMain.id}: ${claims.map(({ member }) => member).join(' and ')} both started it. Agree who does it.`,
    );
  }
  if (onMain.owner !== undefined && onMain.owner !== claim.member) {
    warnings.push(
      `${onMain.id} is assigned to ${onMain.owner} on main, but ${claim.member} is working on it.`,
    );
  }
  return claim;
}

/** A branch's newest message says what's going on with this task, unless it names another one. */
function aboutTask(subject: string | null, taskId: string): string | null {
  const other = /^(T-\d{3,})\b/.exec(subject ?? '')?.[1];
  return subject === null ||
    subject.startsWith('Bring in ') ||
    (other !== undefined && other !== taskId)
    ? null
    : subject;
}

/** Before 0.3.0 a task had its own branch. Unfinished work there would look like it's gone. */
function warnAboutOldBranches(
  refs: RefInfo[],
  tasks: Map<string, BoardTask>,
  warnings: string[],
): void {
  const open = [...tasks.values()].filter(
    ({ state, branch }) => state !== 'done' && branch === null,
  );
  for (const { task } of open) {
    const ref = refs.find(
      ({ name }) => oldBranchTask(name.replace(/^refs\/(heads|remotes\/[^/]+)\//, '')) === task.id,
    );
    if (ref !== undefined) {
      const branch = ref.name.replace(/^refs\/(heads|remotes)\//, '');
      warnings.push(
        `${task.id} has work on ${branch}, from an older stayonlane. Fix: start ${task.id}, then: git merge ${branch}`,
      );
    }
  }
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
