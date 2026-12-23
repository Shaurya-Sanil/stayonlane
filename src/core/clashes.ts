// Two people changing the same file at the same time (docs/SPEC.md section 17.3).
// The board shows it (from the report's commits), and brief and the team news
// tell the AIs, so it reaches people who never open the board.

import type { Board } from './board.js';
import { isShared } from './commit-check.js';
import { WITHOUT_LOCKS, git } from './git.js';
import type { Repo } from './repo.js';
import type { FileClash } from './snapshot-types.js';
import { taskNumber } from './tasks.js';
import { displayName, type Team } from './team.js';

/** The part of a commit that matters here. */
export interface ClashCommit {
  subject: string;
  files: { path: string }[];
}

/**
 * Files that two people are changing at the same time: the commits of their
 * unmerged tasks ("T-012: ...") touch the same path. Said early, it's a chat
 * message; found at the merge, it's a conflict. Shared files are left out:
 * everyone changes those, and they have their own rule (small edits, append).
 */
export function clashesOf(commits: ClashCommit[], team: Team, board: Board): FileClash[] {
  const unmerged = new Map(
    board.tasks
      .filter((entry) => entry.state === 'in-progress' || entry.state === 'in-review')
      .map((entry) => [entry.task.id, entry.task.owner]),
  );
  const tasksByFile = new Map<string, Set<string>>();
  for (const commit of commits) {
    const id = /^(T-\d{3,}): /.exec(commit.subject)?.[1];
    if (id === undefined || !unmerged.has(id)) {
      continue;
    }
    for (const { path } of commit.files) {
      if (!path.startsWith('.team/') && !isShared(team, path)) {
        tasksByFile.set(path, (tasksByFile.get(path) ?? new Set()).add(id));
      }
    }
  }
  return [...tasksByFile]
    .filter(([, ids]) => new Set([...ids].map((id) => unmerged.get(id))).size > 1)
    .map(([file, ids]) => ({
      file,
      tasks: [...ids].sort((a, b) => (taskNumber(a) ?? 0) - (taskNumber(b) ?? 0)),
    }))
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** One teammate's unfinished task that changes files yours changes too. */
export interface YourClash {
  yourTask: string;
  theirTask: string;
  /** "Riya" */
  name: string;
  /** Its title, e.g. "Login page". */
  title: string;
  files: string[];
}

/**
 * The clashes your own tasks are part of, one entry per other task. It reads
 * every task branch's commits that aren't on main yet, plus what you changed
 * but haven't committed: a warning is worth most before the commit.
 */
export async function yourClashes(
  repo: Repo,
  team: Team,
  board: Board,
  me: string | null,
): Promise<YourClash[]> {
  const unmerged = board.tasks.filter(
    (entry) => entry.state === 'in-progress' || entry.state === 'in-review',
  );
  const mine = unmerged.filter((entry) => entry.task.owner === me);
  // With no open task of yours, or nobody else at work, nothing can clash.
  if (me === null || mine.length === 0 || mine.length === unmerged.length) {
    return [];
  }
  const current = mine.find((entry) => entry.branch !== null && entry.branch === repo.branch);
  const [commits, edited] = await Promise.all([
    unmergedCommits(repo, board),
    current === undefined ? [] : uncommittedFiles(repo),
  ]);
  if (current !== undefined && edited.length > 0) {
    commits.push({
      subject: `${current.task.id}: not committed yet`,
      files: edited.map((path) => ({ path })),
    });
  }

  const found = new Map<string, YourClash>();
  const myIds = new Set(mine.map((entry) => entry.task.id));
  for (const { file, tasks } of clashesOf(commits, team, board)) {
    const yourTask = tasks.find((id) => myIds.has(id));
    if (yourTask === undefined) {
      continue;
    }
    for (const theirTask of tasks.filter((id) => !myIds.has(id))) {
      const other = unmerged.find((entry) => entry.task.id === theirTask);
      const owner = other?.task.owner;
      const clash = found.get(`${yourTask} ${theirTask}`) ?? {
        yourTask,
        theirTask,
        name: owner === undefined ? 'someone' : displayName(team, owner),
        title: other?.task.title ?? '',
        files: [],
      };
      clash.files.push(file);
      found.set(`${yourTask} ${theirTask}`, clash);
    }
  }
  return [...found.values()];
}

/** How many file names a clash lists: enough to act on, short enough for brief. */
const FILES_SHOWN = 3;

/** "you (T-014) and Riya (T-012 Login page) both changed src/api.ts" */
export function describeClash({ yourTask, theirTask, name, title, files }: YourClash): string {
  const more = files.length - FILES_SHOWN;
  const shown = files.slice(0, FILES_SHOWN).join(', ') + (more > 0 ? ` (+${more} more)` : '');
  return `you (${yourTask}) and ${name} (${theirTask} ${title}) both changed ${shown}`;
}

/** Every commit on a task branch, here or on the remote, that main doesn't have yet. */
async function unmergedCommits(repo: Repo, board: Board): Promise<ClashCommit[]> {
  const { stdout } = await git(
    repo.root,
    [
      // File names as they are, also outside ASCII (git writes "\\303\\274" by default).
      '-c',
      'core.quotePath=false',
      'log',
      '--no-merges',
      '--no-renames',
      '--name-only',
      '--format=%x00%s',
      '--glob=refs/heads/lanes/*',
      '--glob=refs/remotes/*/lanes/*',
      ...(board.mainRev === null ? [] : ['--not', board.mainRev]),
    ],
    { allowFailure: true },
  );
  return stdout
    .split('\0')
    .slice(1)
    .map((block) => {
      const [subject = '', ...lines] = block.split('\n');
      return {
        subject,
        files: lines.filter((line) => line.trim() !== '').map((path) => ({ path })),
      };
    });
}

/** Files you changed or added and haven't committed. */
async function uncommittedFiles(repo: Repo): Promise<string[]> {
  const { stdout } = await git(
    repo.root,
    ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'],
    { allowFailure: true, env: WITHOUT_LOCKS },
  );
  // Each entry is "XY path"; without renames there's never a second path.
  return stdout
    .split('\0')
    .filter((entry) => entry.length > 3)
    .map((entry) => entry.slice(3));
}
