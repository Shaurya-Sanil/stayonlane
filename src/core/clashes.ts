// Two people changing the same file at the same time (docs/SPEC.md section 17.3).
// The board shows it (from the report's commits), and brief and the team news
// tell the AIs, so it reaches people who never open the board.

import type { Board, BoardTask } from './board.js';
import { isShared } from './commit-check.js';
import { uncommittedFiles } from './early-clash.js';
import { git } from './git.js';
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
  const owners = new Map(board.tasks.map(({ task }) => [task.id, task.owner]));
  const tasksByFile = new Map<string, string[]>();
  for (const [id, files] of filesByTask(commits, team, board)) {
    for (const file of files) {
      tasksByFile.set(file, [...(tasksByFile.get(file) ?? []), id]);
    }
  }
  return [...tasksByFile]
    .filter(([, ids]) => new Set(ids.map((id) => owners.get(id))).size > 1)
    .map(([file, ids]) => ({
      file,
      tasks: ids.sort((a, b) => (taskNumber(a) ?? 0) - (taskNumber(b) ?? 0)),
    }))
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** Per unmerged task, the files its commits change, without shared and .team/ files. */
function filesByTask(commits: ClashCommit[], team: Team, board: Board): Map<string, Set<string>> {
  const unmerged = new Set(board.tasks.filter(isUnmerged).map(({ task }) => task.id));
  const byTask = new Map<string, Set<string>>();
  for (const commit of commits) {
    const id = /^(T-\d{3,}): /.exec(commit.subject)?.[1];
    if (id === undefined || !unmerged.has(id)) {
      continue;
    }
    for (const { path } of commit.files) {
      if (!path.startsWith('.team/') && !isShared(team, path)) {
        byTask.set(id, (byTask.get(id) ?? new Set()).add(path));
      }
    }
  }
  return byTask;
}

const isUnmerged = ({ state }: BoardTask) => state === 'in-progress' || state === 'in-review';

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

/** Two teammates' unfinished tasks that change the same files. */
export interface OthersClash {
  tasks: [Side, Side];
  files: string[];
}

interface Side {
  id: string;
  title: string;
  /** "Riya" */
  name: string;
}

export interface SameFiles {
  yours: YourClash[];
  /** For a leader, who merges their work: they'd meet the conflict. */
  others: OthersClash[];
  /** Per unfinished task of a teammate, the files it changes: for the quick look (early-clash.ts). */
  theirFiles: Record<string, string[]>;
}

/**
 * Who is changing the same files right now, seen from one member. It reads
 * every branch's commits that aren't on main yet, plus what you changed
 * but haven't committed: a warning is worth most before the commit.
 */
export async function findSameFiles(
  repo: Repo,
  team: Team,
  board: Board,
  me: string | null,
): Promise<SameFiles> {
  const found: SameFiles = { yours: [], others: [], theirFiles: {} };
  const unmerged = new Map(
    board.tasks.filter(isUnmerged).map((entry) => [entry.task.id, entry] as const),
  );
  const isMine = (id: string) => unmerged.get(id)?.task.owner === me;
  // With nobody else at work, nothing can clash.
  if (me === null || [...unmerged.keys()].every(isMine)) {
    return found;
  }
  const current = [...unmerged.values()].find(
    ({ task, branch, state }) =>
      task.owner === me && state === 'in-progress' && branch === repo.branch,
  );
  const [commits, edited] = await Promise.all([
    unmergedCommits(repo, board),
    current === undefined ? [] : uncommittedFiles(repo.root).then(({ files }) => files),
  ]);
  if (current !== undefined && edited.length > 0) {
    commits.push({
      subject: `${current.task.id}: not committed yet`,
      files: edited.map((path) => ({ path })),
    });
  }

  for (const [id, files] of filesByTask(commits, team, board)) {
    if (!isMine(id)) {
      found.theirFiles[id] = [...files];
    }
  }
  const side = (id: string): Side => {
    const task = unmerged.get(id)?.task;
    const name = task?.owner === undefined ? 'someone' : displayName(team, task.owner);
    return { id, title: task?.title ?? '', name };
  };
  for (const { ids, files } of clashingPairs(clashesOf(commits, team, board), unmerged)) {
    const [first, second] = ids;
    if (isMine(first) || isMine(second)) {
      const [yourTask, theirTask] = isMine(first) ? [first, second] : [second, first];
      const { name, title } = side(theirTask);
      found.yours.push({ yourTask, theirTask, name, title, files });
    } else {
      found.others.push({ tasks: [side(first), side(second)], files });
    }
  }
  return found;
}

/** The clashes per pair of tasks: a file that three tasks change is in three pairs. */
function clashingPairs(clashes: FileClash[], unmerged: Map<string, BoardTask>) {
  const pairs = new Map<string, { ids: [string, string]; files: string[] }>();
  for (const { file, tasks } of clashes) {
    for (const [i, first] of tasks.entries()) {
      for (const second of tasks.slice(i + 1)) {
        if (unmerged.get(first)?.task.owner === unmerged.get(second)?.task.owner) {
          continue; // One person's two tasks.
        }
        const key = `${first} ${second}`;
        const pair = pairs.get(key) ?? { ids: [first, second], files: [] };
        pair.files.push(file);
        pairs.set(key, pair);
      }
    }
  }
  return [...pairs.values()];
}

/** How many file names a clash lists: enough to act on, short enough for brief. */
const FILES_SHOWN = 3;

/** "you (T-014) and Riya (T-012 Login page) both changed src/api.ts" */
export function describeClash({ yourTask, theirTask, name, title, files }: YourClash): string {
  return `you (${yourTask}) and ${name} (${theirTask} ${title}) both changed ${listFiles(files)}`;
}

/** "Riya (T-012 Login page) and Arjun (T-013 Navbar) both changed src/api.ts" */
export function describeOthersClash({ tasks, files }: OthersClash): string {
  const [first, second] = tasks.map(({ id, title, name }) => `${name} (${id} ${title})`);
  return `${first} and ${second} both changed ${listFiles(files)}`;
}

function listFiles(files: string[]): string {
  const more = files.length - FILES_SHOWN;
  return files.slice(0, FILES_SHOWN).join(', ') + (more > 0 ? ` (+${more} more)` : '');
}

/** Every commit on someone's branch, here or on the remote, that main doesn't have yet. */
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
