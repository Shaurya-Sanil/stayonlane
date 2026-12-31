// Task files: one markdown file per task in .team/tasks/ (docs/SPEC.md section 2.4).
// One file per task means two people changing two tasks never touch the same
// file, so git can always merge their work without conflicts.

import { LanesError } from './errors.js';
import { parseFrontmatter, stringifyFrontmatter } from './frontmatter.js';
import { ARCHIVE_DIR, TASKS_DIR } from './paths.js';
import { slugify } from './text.js';
import { optionalString, requireString, stringList, type FieldContext } from './yaml-io.js';

export const TASK_STATUSES = ['todo', 'in-progress', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Task {
  id: string;
  title: string;
  lane: string;
  owner?: string;
  status: TaskStatus;
  dependsOn: string[];
  contracts: string[];
  /** The member whose idea this task was (from the ideas inbox). */
  from?: string;
  /** The markdown under the header: Goal, Acceptance, notes. */
  body: string;
}

const TASK_ID_PATTERN = /^T-(\d{3,})$/;

export function isTaskId(value: string): boolean {
  return TASK_ID_PATTERN.test(value);
}

/** "T-012" -> 12, or null if it isn't a task id. */
export function taskNumber(id: string): number | null {
  const match = TASK_ID_PATTERN.exec(id);
  return match ? Number(match[1]) : null;
}

/** 12 -> "T-012". Always at least 3 digits so ids sort nicely in folders. */
export function formatTaskId(number: number): string {
  return `T-${String(number).padStart(3, '0')}`;
}

/** What people type -> a task id: "T-012", "t-12" and "12" all mean "T-012". Null if it isn't one. */
export function normalizeTaskId(input: string): string | null {
  const match = /^(?:t-?)?(\d+)$/i.exec(input.trim());
  return match ? formatTaskId(Number(match[1])) : null;
}

/** The next free id after every id we know about (main, archive and task branches). */
export function nextTaskId(knownIds: Iterable<string>): string {
  let highest = 0;
  for (const id of knownIds) {
    highest = Math.max(highest, taskNumber(id) ?? 0);
  }
  return formatTaskId(highest + 1);
}

/** "T-012" + "Login page" -> "T-012-login-page.md" */
export function taskFileName(id: string, title: string): string {
  return `${id}-${slugify(title)}.md`;
}

/** "T-012-login-page.md" or a branch "lanes/T-012-login-page" -> "T-012" */
export function taskIdFromName(name: string): string | null {
  const match = /(?:^|\/)(T-\d{3,})(?:-|\.md$|$)/.exec(name);
  return match ? (match[1] ?? null) : null;
}

export function taskPath(fileName: string, archived = false): string {
  return `${archived ? ARCHIVE_DIR : TASKS_DIR}/${fileName}`;
}

/** The git branch for a task file: "T-012-login-page.md" -> "lanes/T-012-login-page". */
export function taskBranch(fileName: string): string {
  return `lanes/${fileName.replace(/\.md$/, '')}`;
}

export function parseTask(text: string, file: string): Task {
  const { data, body } = parseFrontmatter(text, file);
  const context: FieldContext = { file };

  const id = requireString(data, 'id', context, 'id: T-012');
  if (!isTaskId(id)) {
    throw new LanesError(
      `${file}: "${id}" isn't a valid task id.`,
      `use "T-" and at least 3 digits, like: id: T-012`,
    );
  }

  const status = requireString(data, 'status', context, 'status: todo');
  if (!(TASK_STATUSES as readonly string[]).includes(status)) {
    throw new LanesError(
      `${file}: status "${status}" isn't one of ${TASK_STATUSES.join(', ')}.`,
      `set it like: status: todo`,
    );
  }

  const task: Task = {
    id,
    title: requireString(data, 'title', context, 'title: Login page'),
    lane: requireString(data, 'lane', context, 'lane: auth'),
    status: status as TaskStatus,
    dependsOn: stringList(data, 'depends_on', context, 'depends_on: [T-009]'),
    contracts: stringList(data, 'contracts', context, 'contracts: [api-auth]'),
    body,
  };
  const owner = optionalString(data, 'owner', context, 'owner: riya');
  if (owner !== undefined) {
    task.owner = owner;
  }
  const from = optionalString(data, 'from', context, 'from: riya');
  if (from !== undefined) {
    task.from = from;
  }
  return task;
}

/** Writes a task file. Empty optional fields are left out, to save tokens. */
export function serializeTask(task: Task): string {
  return stringifyFrontmatter(
    {
      id: task.id,
      title: task.title,
      lane: task.lane,
      owner: task.owner,
      status: task.status,
      depends_on: task.dependsOn.length > 0 ? task.dependsOn : undefined,
      contracts: task.contracts.length > 0 ? task.contracts : undefined,
      from: task.from,
    },
    task.body,
  );
}
