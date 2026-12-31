// How team changes reach main (docs/SPEC.md section 5.2).
//
// Leader commands (task new, assign, ...) and `join` change a few .team/
// files. We want that change on main quickly, so teammates see it, but we
// must never disturb the user's own work. So we:
//   1. fetch the latest main,
//   2. build a commit on top of it *without touching the working files or
//      switching branches* (git "plumbing" with a temporary index file),
//   3. push it to main,
//   4. move the local main branch forward to match.
// If someone else pushed first, we rebuild the change on the new main and try
// again: nothing was published yet, so no history is rewritten. If main is
// protected, the same commit goes to a short branch for a pull request.

import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fetchRefs } from './download.js';
import { LanesError } from './errors.js';
import { remoteProblem } from './access.js';
import { firstLine, git, gitValue } from './git.js';
import { compareUrl } from './github.js';
import { requireCommitIdentity } from './identity.js';
import { ARCHIVE_DIR, TASKS_DIR, TEAM_FILE, TODO_FILE } from './paths.js';
import { atCommit, isAncestor, listRefs, preload, remoteUrl, type Repo } from './repo.js';
import { loadTeam, type FileSource } from './team.js';
import { readMainTasks, todoFileText, todoGithubPath } from './todo.js';

/** Path -> new content, or null to delete the file. */
export type FileChanges = Map<string, string | null>;

/**
 * The files as they are on main, plus the changes a command wants to make.
 * Reads see pending changes, so a command can build on its own edits.
 */
export class ChangeSet implements FileSource {
  readonly changes: FileChanges = new Map();

  /**
   * @param base where unchanged files are read from
   * @param baseRev the commit those files come from (null in a repo with no commits)
   */
  constructor(
    private readonly base: FileSource,
    readonly baseRev: string | null = null,
  ) {}

  async read(repoPath: string): Promise<string | null> {
    if (this.changes.has(repoPath)) {
      return this.changes.get(repoPath) ?? null;
    }
    return this.base.read(repoPath);
  }

  async list(repoDir: string): Promise<string[]> {
    const names = new Set(await this.base.list(repoDir));
    for (const [changedPath, content] of this.changes) {
      const name = changedPath.slice(repoDir.length + 1);
      if (!changedPath.startsWith(`${repoDir}/`) || name.includes('/')) {
        continue;
      }
      if (content === null) {
        names.delete(name);
      } else {
        names.add(name);
      }
    }
    return [...names].sort();
  }

  write(repoPath: string, content: string): void {
    this.changes.set(repoPath, content);
  }

  remove(repoPath: string): void {
    this.changes.set(repoPath, null);
  }
}

/** Which branch on which remote counts as "main" for this team. */
export interface MainTarget {
  remote: string;
  branch: string;
}

export interface TeamChangeRequest {
  /** Commit message, e.g. "team: add member riya". */
  message: string;
  /** Short name used if we need a pull-request branch, e.g. "add-member-riya". */
  slug: string;
  /**
   * Makes the change on top of main as it is right now. It may run more than
   * once (if main moves while we work), so it must only read from `files`.
   */
  apply(files: ChangeSet): Promise<void>;
}

export type TeamChangeOutcome =
  | { kind: 'pushed'; commit: string }
  | { kind: 'saved-locally'; commit: string; reason: string }
  | { kind: 'pull-request'; commit: string; branch: string; url: string | null }
  | { kind: 'no-change' };

const MAX_ATTEMPTS = 3;

export async function commitTeamChange(
  repo: Repo,
  target: MainTarget,
  request: TeamChangeRequest,
): Promise<TeamChangeOutcome> {
  await requireCommitIdentity(repo);
  const url = await remoteUrl(repo, target.remote);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const fetched =
      url === null ? { ok: false, reason: 'no remote' } : await fetchMain(repo, target);
    const mains = await readMains(repo, target);
    const base = await newerMain(repo, target, mains.local, mains.remote);

    const files = new ChangeSet(atCommit(repo, base), base);
    await request.apply(files);
    if (files.changes.size === 0) {
      return { kind: 'no-change' };
    }
    await refreshTodo(repo, files, url);
    const commit = await buildCommit(repo, base, files.changes, request.message);
    if (commit === null) {
      return { kind: 'no-change' };
    }

    if (!fetched.ok) {
      await advanceLocalMain(repo, target, commit, false);
      return { kind: 'saved-locally', commit, reason: fetched.reason };
    }

    const push = await pushCommit(repo, target.remote, commit, target.branch);
    if (push.result === 'ok') {
      await advanceLocalMain(repo, target, commit, true);
      return { kind: 'pushed', commit };
    }
    if (push.result === 'behind') {
      continue; // Someone pushed first. Rebuild on the new main and try again.
    }
    if (push.result === 'declined') {
      // Git's wording for a lost race changes between versions, so before
      // deciding main is protected, look: if main moved on the remote while
      // we pushed, someone else got there first. Rebuild and try again.
      if (await remoteMainMoved(repo, target, mains.remote)) {
        continue;
      }
      return openPullRequestBranch(repo, target, request.slug, commit, url);
    }
    await advanceLocalMain(repo, target, commit, false);
    return { kind: 'saved-locally', commit, reason: push.reason };
  }

  throw new LanesError(
    `main kept changing while saving your change (tried ${MAX_ATTEMPTS} times).`,
    'run the same command again',
  );
}

// ---------------------------------------------------------------------------
// The steps

/**
 * Brings TODO.md (docs/SPEC.md section 18.3) up to date inside a team change:
 * whatever the change did to tasks, members or lanes, the list shows it in
 * the same commit. Task branches never write it, so it can't conflict.
 */
async function refreshTodo(repo: Repo, files: ChangeSet, url: string | null): Promise<void> {
  if ((await files.read(TEAM_FILE)) === null) {
    return; // No team (yet): nothing to list.
  }
  const team = await loadTeam(files);
  const existing = await files.read(TODO_FILE);
  const text = todoFileText(existing, {
    team,
    tasks: await readMainTasks(await taskFiles(repo, files)),
    githubPath: todoGithubPath(url),
  });
  if (text !== existing) {
    files.write(TODO_FILE, text);
  }
}

/**
 * The task files as the change leaves them. Read in one go from the base
 * commit (a team has dozens of finished tasks, and one git process each would
 * be slow on Windows), with the change's own edits on top.
 */
async function taskFiles(repo: Repo, files: ChangeSet): Promise<FileSource> {
  if (files.baseRev === null) {
    return files;
  }
  const view = new ChangeSet(await preload(repo, files.baseRev, [TASKS_DIR, ARCHIVE_DIR]));
  for (const [file, content] of files.changes) {
    if (content === null) {
      view.remove(file);
    } else {
      view.write(file, content);
    }
  }
  return view;
}

/** Downloads the remote's main (no changes to your files). Fails softly when offline. */
export async function fetchMain(
  repo: Repo,
  target: MainTarget,
): Promise<{ ok: boolean; reason: string }> {
  const result = await fetchRefs(repo, [target.remote, target.branch]);
  if (result.code === 0) {
    return { ok: true, reason: '' };
  }
  if (/couldn't find remote ref/i.test(result.stderr)) {
    // An empty remote (e.g. a brand-new GitHub repo): our push will create main.
    return { ok: true, reason: '' };
  }
  return { ok: false, reason: `couldn't reach ${target.remote} (${remoteProblem(result.stderr)})` };
}

/**
 * The commit to build on: the remote main, unless the local main has commits
 * that aren't pushed yet (then the local one, so they're kept). Null means
 * the repo has no commits at all.
 */
export async function chooseBase(repo: Repo, target: MainTarget): Promise<string | null> {
  const mains = await readMains(repo, target);
  return newerMain(repo, target, mains.local, mains.remote);
}

/** The commits your main and the fetched remote main point at (null = missing). */
async function readMains(
  repo: Repo,
  target: MainTarget,
): Promise<{ local: string | null; remote: string | null }> {
  const localRef = `refs/heads/${target.branch}`;
  const remoteRef = `refs/remotes/${target.remote}/${target.branch}`;
  const refs = await listRefs(repo, [localRef, remoteRef]);
  return {
    local: refs.find((ref) => ref.name === localRef)?.oid ?? null,
    remote: refs.find((ref) => ref.name === remoteRef)?.oid ?? null,
  };
}

/** Fetches main again and says whether it changed since `before`. */
async function remoteMainMoved(
  repo: Repo,
  target: MainTarget,
  before: string | null,
): Promise<boolean> {
  if (!(await fetchMain(repo, target)).ok) {
    return false;
  }
  return (await readMains(repo, target)).remote !== before;
}

/** chooseBase for when you already know both commits (saves a git process). */
export async function newerMain(
  repo: Repo,
  target: MainTarget,
  local: string | null,
  remote: string | null,
): Promise<string | null> {
  if (local === null || remote === null || local === remote) {
    return remote ?? local;
  }
  if (await isAncestor(repo, local, remote)) {
    return remote;
  }
  if (await isAncestor(repo, remote, local)) {
    return local;
  }
  throw new LanesError(
    `your local ${target.branch} and ${target.remote}/${target.branch} have both changed.`,
    `git switch ${target.branch} && git pull --no-rebase   (then run the command again)`,
  );
}

/** Builds a commit = base + changes, using a temporary index so the user's files are untouched. */
/** How `ci` builds a merge: from the merged tree, with both parents, as GitHub's bot. */
export interface CommitShape {
  /** The tree to start from, instead of base's. */
  startTree?: string;
  /** The parents, instead of just base. */
  parents?: string[];
  /** Extra environment for git, e.g. who the author is. */
  env?: Record<string, string>;
}

/**
 * Builds a commit on top of `base` with `changes`, without touching your
 * files or your branch (a temporary index file). Null when nothing changed.
 */
export async function buildCommit(
  repo: Repo,
  base: string | null,
  changes: FileChanges,
  message: string,
  shape: CommitShape = {},
): Promise<string | null> {
  const indexFile = path.join(repo.commonDir, 'stayonlane', `index-${process.pid}`);
  await mkdir(path.dirname(indexFile), { recursive: true });
  const env = { ...shape.env, GIT_INDEX_FILE: indexFile };

  try {
    const start = shape.startTree ?? base;
    await git(repo.root, start === null ? ['read-tree', '--empty'] : ['read-tree', start], {
      env,
    });

    const entries: string[] = [];
    const removals: string[] = [];
    for (const [filePath, content] of [...changes].sort(([a], [b]) => a.localeCompare(b))) {
      if (content === null) {
        removals.push(filePath);
        continue;
      }
      // --no-filters stores our bytes exactly as written (always LF line endings).
      const oid = await gitValue(repo.root, ['hash-object', '-w', '--no-filters', '--stdin'], {
        input: content,
      });
      entries.push(`100644 ${oid}\t${filePath}`);
    }
    if (entries.length > 0) {
      await git(repo.root, ['update-index', '--index-info'], {
        env,
        input: `${entries.join('\n')}\n`,
      });
    }
    if (removals.length > 0) {
      await git(repo.root, ['update-index', '--force-remove', '--', ...removals], { env });
    }

    const tree = await gitValue(repo.root, ['write-tree'], { env });
    const parents = shape.parents ?? (base === null ? [] : [base]);
    // A merge is a commit even when the tree doesn't change; anything else isn't.
    const unchanged =
      shape.parents === undefined &&
      base !== null &&
      tree === (await gitValue(repo.root, ['rev-parse', `${base}^{tree}`]));
    if (unchanged) {
      return null; // The change was already there.
    }
    return await gitValue(
      repo.root,
      ['commit-tree', tree, ...parents.flatMap((parent) => ['-p', parent]), '-m', message],
      { env },
    );
  } finally {
    await rm(indexFile, { force: true });
  }
}

export type PushResult =
  | { result: 'ok' }
  | { result: 'behind' }
  | { result: 'declined'; reason: string }
  | { result: 'offline'; reason: string };

/** Pushes a commit to a branch on the remote and explains what happened. */
export async function pushCommit(
  repo: Repo,
  remote: string,
  commit: string,
  branch: string,
): Promise<PushResult> {
  // --porcelain gives stable, machine-readable status lines.
  const result = await git(
    repo.root,
    ['push', '--porcelain', remote, `${commit}:refs/heads/${branch}`],
    { allowFailure: true },
  );
  return parsePushResult(result.code, result.stdout, result.stderr);
}

/**
 * Reads what `git push --porcelain` said. Exported for tests: the messages
 * differ between a protected branch, a lost race and being offline.
 */
export function parsePushResult(code: number, stdout: string, stderr: string): PushResult {
  if (code === 0) {
    return { result: 'ok' };
  }
  if (stdout.includes('[remote rejected]')) {
    const reason = /\[remote rejected\] \(([^)]*)\)/.exec(stdout)?.[1] ?? 'declined';
    // Two pushes to the same branch at the same moment: the server took the
    // other one first, so ours no longer fits ("cannot lock ref" on older
    // git, "incorrect old value provided" on newer). That's a race to retry,
    // not a protected branch.
    if (/lock|but expected|failed to update ref|incorrect old value/i.test(reason)) {
      return { result: 'behind' };
    }
    // The server refused it on purpose, e.g. a protected branch.
    return { result: 'declined', reason };
  }
  if (stdout.includes('[rejected]')) {
    return { result: 'behind' };
  }
  return { result: 'offline', reason: `couldn't push (${remoteProblem(stderr)})` };
}

/** Moves the local main branch forward to `commit`, never backwards. */
async function advanceLocalMain(
  repo: Repo,
  target: MainTarget,
  commit: string,
  shared: boolean,
): Promise<void> {
  if (repo.branch === target.branch) {
    // main is checked out, so its files are on disk: a fast-forward merge
    // moves the branch and updates those files together.
    const result = await git(repo.root, ['merge', '--ff-only', '--quiet', commit], {
      allowFailure: true,
    });
    if (result.code !== 0) {
      throw new LanesError(
        `your change was ${shared ? 'saved and shared' : 'saved'}, but your copy of ${target.branch} ` +
          `couldn't be updated: ${firstLine(result.stderr)}`,
        `commit or stash your own changes, then run: git merge --ff-only ${commit.slice(0, 12)}`,
      );
    }
    return;
  }

  const localRef = `refs/heads/${target.branch}`;
  const current = (await listRefs(repo, [localRef])).find((ref) => ref.name === localRef)?.oid;
  if (current === undefined) {
    await git(repo.root, ['update-ref', localRef, commit]);
  } else if (await isAncestor(repo, current, commit)) {
    // The old value is passed too, so git refuses if main moved meanwhile.
    await git(repo.root, ['update-ref', localRef, commit, current]);
  }
}

/** Pushes a commit to a "lanes/team-<slug>" branch for a pull request (when main is protected). */
export async function openPullRequestBranch(
  repo: Repo,
  target: MainTarget,
  slug: string,
  commit: string,
  url: string | null,
): Promise<TeamChangeOutcome> {
  let branch = `lanes/team-${slug}`;
  let push = await pushCommit(repo, target.remote, commit, branch);
  if (push.result === 'behind') {
    // That branch name is taken by an earlier change; make it unique.
    branch = `${branch}-${commit.slice(0, 7)}`;
    push = await pushCommit(repo, target.remote, commit, branch);
  }
  if (push.result !== 'ok') {
    throw new LanesError(
      `${target.branch} is protected, and pushing a branch for a pull request failed too.`,
      'ask your team leader to check the repository settings on GitHub',
    );
  }
  return { kind: 'pull-request', commit, branch, url: compareUrl(url, target.branch, branch) };
}
