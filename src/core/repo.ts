// The repository we're working in, and ways to read files from it:
// from the disk (your working copy) or from any commit or branch.

import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { LanesError } from './errors.js';
import { git, gitValue, readBlobs } from './git.js';
import { toDiskPath } from './paths.js';
import type { FileSource } from './team.js';

export interface Repo {
  /** Absolute path of the folder that contains .git. */
  root: string;
  /** Absolute path of the shared .git folder (the same for every worktree). */
  commonDir: string;
  /** The checked-out branch, or null when HEAD is detached. */
  branch: string | null;
}

/** Finds the git repo that contains `cwd`. */
export async function openRepo(cwd: string): Promise<Repo> {
  // One git process answers all three questions in the common case.
  const quick = await git(
    cwd,
    [
      'rev-parse',
      '--path-format=absolute',
      '--show-toplevel',
      '--git-common-dir',
      '--abbrev-ref',
      'HEAD',
    ],
    { allowFailure: true },
  );
  if (quick.code === 0) {
    const [root = '', commonDir = '', branch = ''] = quick.stdout.trim().split('\n');
    return {
      root: path.resolve(root),
      commonDir: path.resolve(commonDir),
      branch: branch === 'HEAD' ? null : branch,
    };
  }

  if (/not a git repository/i.test(quick.stderr)) {
    throw new LanesError(
      "this folder isn't inside a git repository.",
      'cd into your project folder (or run "git clone <url>" first)',
    );
  }

  // A brand-new repo with no commits yet has no HEAD to describe, so ask separately.
  const paths = await gitValue(cwd, [
    'rev-parse',
    '--path-format=absolute',
    '--show-toplevel',
    '--git-common-dir',
  ]);
  const [root = '', commonDir = ''] = paths.split('\n');
  const branch = await gitValue(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
    allowFailure: true,
  });
  return {
    root: path.resolve(root),
    commonDir: path.resolve(commonDir),
    branch: branch === '' ? null : branch,
  };
}

/**
 * The shared .git folder for `cwd`, found by looking at the disk instead of
 * asking git, or null outside a repo. The AI hooks run after every edit
 * (docs/SPEC.md section 17.2), and starting git takes ~40 ms on Windows.
 */
export async function findCommonDir(cwd: string): Promise<string | null> {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const dotGit = path.join(dir, '.git');
    const found = await stat(dotGit).catch(() => null);
    if (found?.isDirectory()) {
      return dotGit;
    }
    if (found?.isFile()) {
      // A worktree: .git is a file saying "gitdir: <folder>", and that folder's
      // "commondir" file leads to the .git folder all worktrees share.
      const link = /^gitdir: (.+)$/m.exec(await readFile(dotGit, 'utf8'))?.[1]?.trim() ?? '';
      const gitDir = path.resolve(dir, link);
      const common = await readFile(path.join(gitDir, 'commondir'), 'utf8').catch(() => '.');
      return path.resolve(gitDir, common.trim());
    }
    if (path.dirname(dir) === dir) {
      return null;
    }
  }
}

/** Reads files from your working copy (what's on disk right now). */
export function workingTree(repo: Repo): FileSource {
  return {
    async read(repoPath) {
      try {
        return await readFile(toDiskPath(repo.root, repoPath), 'utf8');
      } catch (error) {
        if (isMissing(error)) {
          return null;
        }
        throw error;
      }
    },
    async list(repoDir) {
      try {
        const entries = await readdir(toDiskPath(repo.root, repoDir), { withFileTypes: true });
        return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
      } catch (error) {
        if (isMissing(error)) {
          return [];
        }
        throw error;
      }
    },
  };
}

/**
 * Reads files as they are in a commit or branch (`rev`), without checking it
 * out. A null rev means "no commits yet": everything reads as missing.
 */
export function atCommit(repo: Repo, rev: string | null): FileSource {
  return {
    async read(repoPath) {
      if (rev === null) {
        return null;
      }
      const result = await git(repo.root, ['cat-file', 'blob', `${rev}:${repoPath}`], {
        allowFailure: true,
      });
      return result.code === 0 ? result.stdout : null;
    },
    async list(repoDir) {
      if (rev === null) {
        return [];
      }
      // -z separates names with NUL, so unusual file names come through unchanged.
      const result = await git(
        repo.root,
        ['ls-tree', '-z', '--name-only', rev, '--', `${repoDir}/`],
        {
          allowFailure: true,
        },
      );
      return result.stdout
        .split('\0')
        .filter((name) => name !== '')
        .map((name) => name.slice(repoDir.length + 1));
    },
  };
}

/**
 * Like atCommit, but reads everything under `folders` at once: two git
 * processes however many files there are, instead of one per file.
 */
export async function preload(repo: Repo, rev: string, folders: string[]): Promise<FileSource> {
  const { stdout } = await git(repo.root, [
    'ls-tree',
    '-r',
    '-z',
    '--name-only',
    rev,
    '--',
    ...folders,
  ]);
  const files = stdout.split('\0').filter((file) => file !== '');
  const blobs = await readBlobs(
    repo.root,
    files.map((file) => `${rev}:${file}`),
  );
  return {
    read: (repoPath) => Promise.resolve(blobs.get(`${rev}:${repoPath}`) ?? null),
    list: (repoDir) =>
      Promise.resolve(
        files
          .filter((file) => path.posix.dirname(file) === repoDir)
          .map((file) => path.posix.basename(file)),
      ),
  };
}

/** The object id a ref points to, or null if the ref doesn't exist. */
export async function resolveRef(repo: Repo, ref: string): Promise<string | null> {
  const value = await gitValue(repo.root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], {
    allowFailure: true,
  });
  return value === '' ? null : value;
}

/** True if commit `ancestor` is already contained in `descendant`. */
export async function isAncestor(
  repo: Repo,
  ancestor: string,
  descendant: string,
): Promise<boolean> {
  const result = await git(repo.root, ['merge-base', '--is-ancestor', ancestor, descendant], {
    allowFailure: true,
  });
  return result.code === 0;
}

/** The URL of a remote, or null if there's no such remote. */
export async function remoteUrl(repo: Repo, remote: string): Promise<string | null> {
  const value = await gitValue(repo.root, ['config', '--get', `remote.${remote}.url`], {
    allowFailure: true,
  });
  return value === '' ? null : value;
}

export interface RefInfo {
  /** Full ref name, e.g. "refs/remotes/origin/lanes/T-012-login-page". */
  name: string;
  oid: string;
  /** When the commit it points to was made (null if it isn't a commit). */
  committedAt: Date | null;
  /** That commit's message, first line ("" if it isn't a commit). */
  subject: string;
}

/** Lists refs matching the given patterns (e.g. "refs/heads/lanes/") in one git process. */
export async function listRefs(repo: Repo, patterns: string[]): Promise<RefInfo[]> {
  // The commit time and message come free with the same git call: status
  // uses the time to show when someone last committed (docs/SPEC.md section
  // 14.1), and the web pages show the message as what they're doing.
  const output = await gitValue(repo.root, [
    'for-each-ref',
    // %09 is a tab: a ref name can't contain one, a commit message can contain spaces.
    '--format=%(objectname) %(committerdate:unix) %(refname)%09%(contents:subject)',
    ...patterns,
  ]);
  return output
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      // "<oid> <seconds> <ref>\t<subject>"; the seconds are empty for a ref that isn't a commit.
      const tab = line.indexOf('\t');
      const head = tab === -1 ? line : line.slice(0, tab);
      const subject = tab === -1 ? '' : line.slice(tab + 1);
      const [oid = '', seconds = '', ...name] = head.split(' ');
      return {
        oid,
        name: name.join(' '),
        committedAt: seconds === '' ? null : new Date(Number(seconds) * 1000),
        subject,
      };
    });
}

function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}
