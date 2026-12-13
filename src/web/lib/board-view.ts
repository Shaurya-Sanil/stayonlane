// The board's logic, kept apart from React so it can be tested without a
// browser (test/web-board.test.ts): which column a task goes in, filters,
// and the small labels cards show. No DOM here, and no Node either.

import type { Snapshot, SnapshotTask, TaskState } from '../../core/snapshot-types.js';

export interface Column {
  state: TaskState;
  title: string;
  /** Shown when the column has no tasks. */
  empty: string;
}

/** Left to right: the life of a task (docs/SPEC.md section 5.3). */
export const COLUMNS: Column[] = [
  { state: 'todo', title: 'To do', empty: 'Nothing waiting to start.' },
  { state: 'in-progress', title: 'In progress', empty: 'Nobody is working on a task.' },
  { state: 'in-review', title: 'In review', empty: 'No pull requests waiting.' },
  { state: 'done', title: 'Done', empty: 'Nothing finished yet.' },
];

export const STATE_LABELS: Record<TaskState, string> = {
  todo: 'To do',
  'in-progress': 'In progress',
  'in-review': 'In review',
  done: 'Done',
};

export interface BoardFilter {
  /** A lane id, or null for every lane. */
  lane: string | null;
  /** A member id, UNASSIGNED, or null for everyone. */
  person: string | null;
}

export const UNASSIGNED = '(unassigned)';
export const NO_FILTER: BoardFilter = { lane: null, person: null };

export function filterTasks(tasks: SnapshotTask[], filter: BoardFilter): SnapshotTask[] {
  return tasks.filter((task) => {
    if (filter.lane !== null && task.lane !== filter.lane) {
      return false;
    }
    if (filter.person === UNASSIGNED) {
      return task.owner === null;
    }
    return filter.person === null || task.owner === filter.person;
  });
}

/**
 * Tasks per column. Done is newest first (highest id), because the latest
 * finished work is the interesting part; the others keep the plan's order.
 */
export function groupByState(tasks: SnapshotTask[]): Record<TaskState, SnapshotTask[]> {
  const groups: Record<TaskState, SnapshotTask[]> = {
    todo: [],
    'in-progress': [],
    'in-review': [],
    done: [],
  };
  for (const task of tasks) {
    groups[task.state].push(task);
  }
  groups.done.reverse();
  return groups;
}

/** The tasks this one depends on that aren't done yet (unknown ids count as not done). */
export function waitingOn(task: SnapshotTask, tasks: SnapshotTask[]): string[] {
  return task.dependsOn.filter((id) => tasks.find((other) => other.id === id)?.state !== 'done');
}

/** "Riya Sharma" -> "RS", "riya" -> "R". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return letters.map((word) => (word ?? '').charAt(0).toUpperCase()).join('');
}

/** A member's name from their id (falls back to the id if they're not on the team). */
export function memberName(snapshot: Snapshot, id: string | null): string {
  if (id === null) {
    return 'No owner yet';
  }
  return snapshot.members.find((member) => member.id === id)?.name ?? id;
}

/**
 * A member's name in a sentence, or "you" when it's you. Callers capitalize
 * it at the start of a sentence.
 */
export function personName(snapshot: Snapshot, id: string | null): string {
  return id !== null && id === snapshot.me?.id ? 'you' : memberName(snapshot, id);
}

/** "Riya", "Riya or Arjun", "Riya, Arjun or Meera" (or "and"). */
export function nameList(names: string[], joiner: 'or' | 'and' = 'or'): string {
  if (names.length <= 1) {
    return names[0] ?? '';
  }
  return `${names.slice(0, -1).join(', ')} ${joiner} ${names[names.length - 1] ?? ''}`;
}

/** The team's leaders by name, for "ask Shaurya for a task". */
export function leaderNames(snapshot: Snapshot): string {
  const leaders = snapshot.members.filter((member) => member.role === 'leader');
  return leaders.length > 0 ? nameList(leaders.map((member) => member.name)) : 'your leader';
}

/** How many lane colors styles.css defines (.lane-0 to .lane-7). */
export const LANE_COLORS = 8;

/** A stable color for each lane, from its place in team.yml. */
export function laneColor(snapshot: Snapshot, laneId: string): number {
  const index = snapshot.lanes.findIndex((lane) => lane.id === laneId);
  return index < 0 ? LANE_COLORS - 1 : index % LANE_COLORS;
}

/** "1 task", "3 tasks". */
export function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Messages from core start lowercase (they follow "Error: " in the terminal). */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Is this fix a command to type (rather than advice in words)? */
export function looksLikeCommand(fix: string): boolean {
  return /^(npx|node|npm|git|stayonlane)\s/.test(fix);
}

/** How many tasks are in each state. */
export function countByState(tasks: SnapshotTask[]): Record<TaskState, number> {
  const counts: Record<TaskState, number> = { todo: 0, 'in-progress': 0, 'in-review': 0, done: 0 };
  for (const task of tasks) {
    counts[task.state] += 1;
  }
  return counts;
}

/** What a member is busy with right now: their tasks in progress or in review. */
export function activeTasks(snapshot: Snapshot, memberId: string): SnapshotTask[] {
  return snapshot.tasks.filter(
    (task) =>
      task.owner === memberId && (task.state === 'in-progress' || task.state === 'in-review'),
  );
}

/**
 * What to say about someone's activity: a quiet task first (it needs a
 * nudge), else their newest commit among the tasks they're on. Null if none.
 */
export function latestActivity(
  active: SnapshotTask[],
): { lastCommitAt: string | null; quiet: boolean } | null {
  const quiet = active.find((task) => task.quiet);
  if (quiet !== undefined) {
    return quiet;
  }
  const times = active
    .map((task) => task.lastCommitAt)
    .filter((time) => time !== null)
    .sort();
  const newest = times[times.length - 1];
  return newest === undefined ? null : { lastCommitAt: newest, quiet: false };
}

export interface TextPart {
  text: string;
  code: boolean;
}

/**
 * Splits CLI text like 'run `stayonlane done`' into plain and `code` parts,
 * so the page can show commands in a code font. An unclosed ` stays text.
 */
export function splitCode(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const pattern = /`([^`]+)`/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) {
      parts.push({ text: text.slice(last, match.index), code: false });
    }
    parts.push({ text: match[1] ?? '', code: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    parts.push({ text: text.slice(last), code: false });
  }
  return parts;
}
