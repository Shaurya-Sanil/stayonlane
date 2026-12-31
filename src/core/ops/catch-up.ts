// Brings everyone's latest work into your branch (docs/SPEC.md section 22.2),
// so the next thing you build starts from what the team has now. It only ever
// merges, and only when there's nothing to sort out by hand: a conflict is
// reported, never left half done in your files.

import { writeFile } from 'node:fs/promises';
import { firstLine, git, gitValue } from '../git.js';
import { mergeConflicts } from '../git-help.js';
import { memberBranch } from '../branches.js';
import { TASKS_DIR, toDiskPath } from '../paths.js';
import { atCommit, isAncestor, resolveRef, workingTree, type Repo } from '../repo.js';
import type { Settings } from '../team.js';
import { parseTask } from '../tasks.js';

export type CatchUp =
  | { kind: 'up-to-date' }
  /** `commits`: how many of main's commits are new in your branch. */
  | { kind: 'updated'; commits: number }
  | { kind: 'conflicts'; files: string[] }
  /** Git wouldn't merge, e.g. because of changes that aren't committed. */
  | { kind: 'refused'; reason: string };

/** Call it on the person's own branch, after a fetch. */
export async function catchUp(repo: Repo, settings: Settings, memberId: string): Promise<CatchUp> {
  const { remote, mainBranch } = settings;
  // Your branch on GitHub first: after a merge, the check links it to main there.
  const shared = await resolveRef(repo, `refs/remotes/${remote}/${memberBranch(memberId)}`);
  const main =
    (await resolveRef(repo, `refs/remotes/${remote}/${mainBranch}`)) ??
    (await resolveRef(repo, `refs/heads/${mainBranch}`));
  const before = await gitValue(repo.root, ['rev-parse', 'HEAD']);
  for (const source of [shared, main]) {
    if (source === null || (await isAncestor(repo, source, 'HEAD'))) {
      continue;
    }
    if (source === main) {
      await leaveHandedOver(repo, main, memberId);
    }
    const conflicts = await mergeConflicts(repo, source);
    if (conflicts !== null && conflicts.length > 0) {
      return { kind: 'conflicts', files: conflicts };
    }
    const merge = await git(
      repo.root,
      ['merge', '--quiet', '-m', `Bring in the team's latest work`, source],
      { allowFailure: true },
    );
    if (merge.code !== 0) {
      // Old git can't check for conflicts first: put things back as they were.
      await git(repo.root, ['merge', '--abort'], { allowFailure: true });
      return { kind: 'refused', reason: firstLine(merge.stderr) || 'git could not merge it' };
    }
  }
  const after = await gitValue(repo.root, ['rev-parse', 'HEAD']);
  if (after === before || main === null) {
    return { kind: 'up-to-date' };
  }
  const commits = Number(
    await gitValue(repo.root, ['rev-list', '--count', '--no-merges', main, `^${before}`]),
  );
  return commits === 0 ? { kind: 'up-to-date' } : { kind: 'updated', commits };
}

/**
 * Tasks you had started that a leader gave to someone else: your branch takes
 * main's version of the task file, or the two would conflict over who has it.
 */
async function leaveHandedOver(repo: Repo, main: string, memberId: string): Promise<void> {
  const mine = workingTree(repo);
  const theirs = atCommit(repo, main);
  // Only task files (the folder also holds a .gitkeep).
  for (const name of (await mine.list(TASKS_DIR)).filter((file) => file.endsWith('.md'))) {
    const file = `${TASKS_DIR}/${name}`;
    const text = await mine.read(file);
    if (text === null) {
      continue;
    }
    const task = parseTask(text, file);
    if (task.owner !== memberId || task.status !== 'in-progress') {
      continue;
    }
    const onMain = await theirs.read(file);
    const owner = onMain === null ? undefined : parseTask(onMain, file).owner;
    if (onMain !== null && owner !== undefined && owner !== memberId) {
      await writeFile(toDiskPath(repo.root, file), onMain);
      await git(repo.root, ['commit', '--quiet', '-m', `${task.id}: now ${owner}'s`, '--', file]);
    }
  }
}

/** In plain words, for `sync`, `start` and `done`. */
export function describeCatchUp(
  caughtUp: CatchUp,
  settings: Settings,
): { note: string | null; warning: { message: string; fix: string } | null } {
  const main = `${settings.remote}/${settings.mainBranch}`;
  switch (caughtUp.kind) {
    case 'up-to-date':
      return { note: null, warning: null };
    case 'updated': {
      const { commits } = caughtUp;
      return {
        note: `Your copy has the team's latest work now (${commits} new commit${commits === 1 ? '' : 's'}).`,
        warning: null,
      };
    }
    case 'conflicts': {
      const files = caughtUp.files.slice(0, 5).join(', ');
      return {
        note: null,
        warning: {
          message: `you and a teammate both changed ${files}, so the team's latest work isn't in your copy yet.`,
          fix: `git merge ${main}, fix those files, then: git add -A && git commit --no-edit`,
        },
      };
    }
    case 'refused':
      return {
        note: null,
        warning: {
          message: `the team's latest work isn't in your copy yet: ${caughtUp.reason}.`,
          fix: `commit your changes, then run: ${settings.command} sync`,
        },
      };
  }
}
