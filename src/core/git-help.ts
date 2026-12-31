// Plain help for the places where people new to git get stuck
// (docs/SPEC.md section 14.6). Every fix here only ever merges: nothing
// rebases, resets or forces, so no one's work can be lost (section 5.5).

import { access } from 'node:fs/promises';
import { LanesError } from './errors.js';
import { git } from './git.js';
import { listRefs, type Repo } from './repo.js';
import type { Settings } from './team.js';

// ---------------------------------------------------------------------------
// Something git started and is waiting for you to finish

interface Unfinished {
  /** The file (or folder) git keeps in .git while it waits. */
  marker: string;
  what: string;
  /** What finishes it, once the conflicts are fixed. */
  finish: string;
  undo: string;
}

const UNFINISHED: Unfinished[] = [
  {
    marker: 'MERGE_HEAD',
    what: 'a merge',
    finish: 'git add -A && git commit --no-edit',
    undo: 'git merge --abort',
  },
  {
    marker: 'rebase-merge',
    what: 'a rebase',
    finish: 'git add -A && git rebase --continue',
    undo: 'git rebase --abort',
  },
  {
    marker: 'rebase-apply',
    what: 'a rebase',
    finish: 'git add -A && git rebase --continue',
    undo: 'git rebase --abort',
  },
  {
    marker: 'CHERRY_PICK_HEAD',
    what: 'a cherry-pick',
    finish: 'git add -A && git cherry-pick --continue',
    undo: 'git cherry-pick --abort',
  },
  {
    marker: 'REVERT_HEAD',
    what: 'a revert',
    finish: 'git add -A && git revert --continue',
    undo: 'git revert --abort',
  },
];

/**
 * Stops `start`, `done` and `sync` while a merge (or rebase...) is half done.
 * Going on would commit the conflict markers, or switch branches in the
 * middle of it. `rerun` is the command to run once it's sorted out.
 */
export async function requireNothingUnfinished(repo: Repo, rerun: string): Promise<void> {
  // One git call for all the paths: each worktree has its own markers.
  const { stdout } = await git(repo.root, [
    'rev-parse',
    '--path-format=absolute',
    ...UNFINISHED.flatMap((entry) => ['--git-path', entry.marker]),
  ]);
  const paths = stdout.split('\n').map((line) => line.trim());
  const found = await Promise.all(paths.map((file) => exists(file)));
  const unfinished = UNFINISHED.find((_, index) => found[index] === true);
  if (unfinished === undefined) {
    return;
  }

  const conflicts = await conflictedFiles(repo);
  const shown =
    conflicts.slice(0, 3).join(', ') +
    (conflicts.length > 3 ? `, +${conflicts.length - 3} more` : '');
  throw new LanesError(
    conflicts.length > 0
      ? `${unfinished.what} isn't finished yet: ${shown} still ${conflicts.length === 1 ? 'has' : 'have'} conflicts.`
      : `${unfinished.what} isn't finished yet.`,
    (conflicts.length > 0
      ? 'in each file, keep the right lines and delete the <<<<<<< ======= >>>>>>> markers; then '
      : '') + `${unfinished.finish}   (or undo it: ${unfinished.undo}), then run: ${rerun}`,
  );
}

/** Files git couldn't merge by itself. */
async function conflictedFiles(repo: Repo): Promise<string[]> {
  const { stdout } = await git(repo.root, ['diff', '--name-only', '--diff-filter=U', '-z']);
  return stdout.split('\0').filter((file) => file !== '');
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Your branch and main

export interface MainCheck {
  /** How main is called, e.g. "origin/main". */
  main: string;
  /** Commits on main that this branch doesn't have yet. */
  behind: number;
  /** Files that would conflict if main were merged in now; null if git is too old to tell. */
  conflicts: string[] | null;
}

/**
 * Files that would conflict if `source` were merged into what you're on; null
 * when this git is too old to tell. `git merge-tree --write-tree` (git 2.38+)
 * does the merge in memory only, so nothing changes.
 */
export async function mergeConflicts(repo: Repo, source: string): Promise<string[] | null> {
  const merge = await git(
    repo.root,
    ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', 'HEAD', source],
    { allowFailure: true },
  );
  if (merge.code === 0) {
    return [];
  }
  if (merge.code === 1) {
    // "<tree>\0<file>\0<file>\0": the merged tree's id, then each file once.
    const [, ...files] = merge.stdout.split('\0');
    return files.filter((file) => file !== '');
  }
  return null;
}

/**
 * How your branch stands against main, as last downloaded. Main moving on is
 * normal; this says whether merging it would conflict, and in which files, so
 * you can sort it out before the pull request does. It changes nothing.
 */
export async function compareWithMain(repo: Repo, settings: Settings): Promise<MainCheck | null> {
  const remoteRef = `refs/remotes/${settings.remote}/${settings.mainBranch}`;
  const localRef = `refs/heads/${settings.mainBranch}`;
  const refs = await listRefs(repo, [remoteRef, localRef]);
  // The remote's main is the one the pull request goes into.
  const ref =
    refs.find((entry) => entry.name === remoteRef) ?? refs.find((entry) => entry.name === localRef);
  if (ref === undefined) {
    return null;
  }
  const main =
    ref.name === remoteRef ? `${settings.remote}/${settings.mainBranch}` : settings.mainBranch;

  const count = await git(repo.root, ['rev-list', '--count', `HEAD..${ref.oid}`], {
    allowFailure: true,
  });
  const behind = count.code === 0 ? Number(count.stdout.trim()) : 0;
  if (behind === 0) {
    return { main, behind, conflicts: [] };
  }
  return { main, behind, conflicts: await mergeConflicts(repo, ref.oid) };
}

/**
 * The plain-words lines about a MainCheck, for `sync` and `done`: a note when
 * all is well, a warning with its fix when merging main would conflict.
 * `then` is what to do after the merge, e.g. "run: npx stayonlane done".
 */
export function describeMainCheck(
  check: MainCheck,
  then: string | null = null,
): { note: string | null; warning: { message: string; fix: string } | null } {
  if (check.behind === 0) {
    return { note: null, warning: null };
  }
  const commits = `${check.main} has ${check.behind} new commit${check.behind === 1 ? '' : 's'}`;
  if (check.conflicts === null) {
    return { note: `${commits} that your branch doesn't have yet.`, warning: null };
  }
  if (check.conflicts.length === 0) {
    return { note: `${commits}; your branch merges cleanly (nothing to do).`, warning: null };
  }
  const files = check.conflicts.slice(0, 5).join(', ');
  const more = check.conflicts.length > 5 ? `, +${check.conflicts.length - 5} more` : '';
  return {
    note: null,
    warning: {
      message: `${commits}, and your branch would conflict with it in: ${files}${more}.`,
      fix:
        `git merge ${check.main}, fix those files, then: git add -A && git commit --no-edit` +
        (then === null ? '' : `; then ${then}`),
    },
  };
}
