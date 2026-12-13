// Prototype rounds (docs/SPEC.md section 16). Each person's AI tries their own
// part in their own style, as a page that opens in a browser. The leader looks
// at them together and picks the direction, and every AI's brief then says to
// follow it.
//
// A round is one file in .team/prototypes/, like a task: a short header and
// the brief. Each person's prototype lives in prototypes/<round>/<their id>/,
// a folder only they edit. The lane check knows that from the path alone, so
// no team.yml change is needed per round.

import path from 'node:path';
import type { Board } from './board.js';
import { LanesError } from './errors.js';
import { parseFrontmatter, stringifyFrontmatter } from './frontmatter.js';
import { PROTOTYPES_DIR } from './paths.js';
import type { PrototypeState, TaskState } from './snapshot-types.js';
import type { FileSource, Lane } from './team.js';
import { plainStyle, type TextStyle } from './text.js';
import { optionalString, requireString, stringList, type FieldContext } from './yaml-io.js';

/** The folder every prototype goes in: prototypes/<round>/<member>/. */
export const PROTOTYPE_ROOT = 'prototypes';

/** The page each prototype opens with, and the note on what was tried. */
export const PROTOTYPE_PAGE = 'index.html';
export const PROTOTYPE_NOTE = 'note.md';

export interface Round {
  /** From the file name: "first-look" for .team/prototypes/first-look.md. */
  slug: string;
  title: string;
  /** Who makes a prototype in this round, in the order they were given. */
  members: string[];
  /** Whose prototype the team picked as its direction, if anyone's yet. */
  picked?: string;
  /** Why the leader picked it, in their words. */
  why?: string;
  /** When `prototype new` started it (ISO time), so the newest round comes first. */
  started?: string;
  /** What to try, as the leader wrote it (may be empty). */
  brief: string;
}

export function roundFile(slug: string): string {
  return `${PROTOTYPES_DIR}/${slug}.md`;
}

/** "first-look" + "riya" -> "prototypes/first-look/riya" */
export function prototypeFolder(slug: string, memberId: string): string {
  return `${PROTOTYPE_ROOT}/${slug}/${memberId}`;
}

export function parseRound(text: string, file: string): Round {
  const { data, body } = parseFrontmatter(text, file);
  const context: FieldContext = { file };
  const round: Round = {
    slug: path.posix.basename(file, '.md'),
    title: requireString(data, 'title', context, 'title: First look'),
    members: stringList(data, 'members', context, 'members: [riya, arjun]'),
    brief: body.trim(),
  };
  if (round.members.length === 0) {
    throw new LanesError(
      `${file}: the round has nobody in it.`,
      'list who makes a prototype, like: members: [riya, arjun]',
    );
  }
  const picked = optionalString(data, 'picked', context, 'picked: riya');
  if (picked !== undefined) {
    if (!round.members.includes(picked)) {
      throw new LanesError(
        `${file}: picked "${picked}" isn't one of the round's members.`,
        `pick one of: ${round.members.join(', ')}`,
      );
    }
    round.picked = picked;
  }
  const why = optionalString(data, 'why', context, 'why: "Clear, and it works on a phone"');
  if (why !== undefined) {
    round.why = why;
  }
  const started = optionalString(data, 'started', context, 'started: 2026-12-13T10:00:00.000Z');
  if (started !== undefined) {
    round.started = started;
  }
  return round;
}

export function serializeRound(round: Round): string {
  return stringifyFrontmatter(
    {
      title: round.title,
      members: round.members,
      started: round.started,
      picked: round.picked,
      why: round.why,
    },
    round.brief,
  );
}

/** Every round, by file name. */
export async function readRounds(source: FileSource): Promise<Round[]> {
  const names = (await source.list(PROTOTYPES_DIR)).filter((name) => name.endsWith('.md'));
  const rounds: Round[] = [];
  for (const name of names.sort()) {
    const file = `${PROTOTYPES_DIR}/${name}`;
    const text = await source.read(file);
    if (text !== null) {
      rounds.push(parseRound(text, file));
    }
  }
  return rounds;
}

/** "prototypes/first-look/riya/index.html" -> { slug: "first-look", member: "riya" }; else null. */
export function prototypeOf(file: string): { slug: string; member: string } | null {
  const match = /^prototypes\/([^/]+)\/([^/]+)\/./.exec(file);
  return match ? { slug: match[1] ?? '', member: match[2] ?? '' } : null;
}

/**
 * The lane a prototype folder makes: only its owner edits it. It isn't in
 * team.yml; lanesForPath adds it, so the commit hook, done and the report all
 * treat someone else's prototype like someone else's lane.
 */
export function prototypeLane(slug: string, memberId: string): Lane {
  return {
    id: 'prototypes',
    owners: [memberId],
    paths: [`${prototypeFolder(slug, memberId)}/**`],
    rules: [],
  };
}

/** True for the lane lanesForPath makes for a prototype folder. */
export function isPrototypeLane(lane: Lane): boolean {
  const glob = lane.paths[0];
  return (
    lane.id === 'prototypes' &&
    lane.paths.length === 1 &&
    glob !== undefined &&
    prototypeOf(glob) !== null
  );
}

/** What a prototype task asks for: written into its Goal and Acceptance, so brief shows it all. */
export function prototypeTaskBody(round: Round, memberId: string, lane: string): string {
  const folder = prototypeFolder(round.slug, memberId);
  const brief = round.brief === '' ? '' : ` ${round.brief.replace(/\s+/g, ' ')}`;
  return [
    `Goal: Prototype your part (${lane}) in your own style, for "${round.title}".${brief} Only in ${folder}/, as a page that opens in a browser.`,
    'Acceptance:',
    `- ${folder}/${PROTOTYPE_PAGE} opens with a double-click: plain HTML, CSS and JS, no build or packages, made-up data`,
    '- It shows your part as a page (a part with no screen, like an API, shows what it returns)',
    `- ${folder}/${PROTOTYPE_NOTE} says in 2-3 sentences what you tried and why`,
    '- Nothing else in the repo changes (start and done updating the task file is fine)',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Where each prototype is, from the board

export type { PrototypeState } from './snapshot-types.js';

export interface RoundEntry {
  member: string;
  /** Their prototype task, or null if it was removed or nobody owns it any more. */
  taskId: string | null;
  state: PrototypeState;
  /** "prototypes/first-look/riya" */
  folder: string;
}

const STATE_OF_TASK: Record<TaskState, PrototypeState> = {
  todo: 'todo',
  'in-progress': 'building',
  // `done` ran: the pull request is open, so the leader can look before merging.
  'in-review': 'in-review',
  done: 'merged',
};

/** One entry per round member, in the round's order. */
export function roundEntries(round: Round, board: Board): RoundEntry[] {
  return round.members.map((member) => {
    const entry = board.tasks.find(
      (candidate) => candidate.task.prototype === round.slug && candidate.task.owner === member,
    );
    return {
      member,
      taskId: entry?.task.id ?? null,
      state: entry === undefined ? 'no-task' : STATE_OF_TASK[entry.state],
      folder: prototypeFolder(round.slug, member),
    };
  });
}

// ---------------------------------------------------------------------------
// The text: `prototype list`

// The same words as for any task (the board uses them too), plus "no task".
const STATE_LABELS: Record<PrototypeState, string> = {
  'no-task': 'no task',
  todo: 'to do',
  building: 'in progress',
  'in-review': 'in review',
  merged: 'done',
};

export interface RoundsInput {
  rounds: Round[];
  board: Board;
  /** Display name for a member id. */
  name: (memberId: string) => string;
  /** Leaders see how to start a round and how to pick. */
  isLeader: boolean;
  command: string;
  fetchNote: string;
  style?: TextStyle;
}

/** The rounds, newest first, each person's state, and the pick (or how to make it). */
export function renderRounds({
  rounds,
  board,
  name,
  isLeader,
  command,
  fetchNote,
  style = plainStyle,
}: RoundsInput): string {
  const start = `${command} prototype new "<title>" --brief "<what to try>"`;
  if (rounds.length === 0) {
    return [
      `No prototype rounds yet (${fetchNote}).`,
      isLeader
        ? `Start one, and each person's AI prototypes their own part in their own style: ${start}`
        : 'A leader starts one; then your AI prototypes your part in your own style.',
    ].join('\n');
  }
  const lines = [style.heading('Prototype rounds') + ` (${fetchNote})`];
  for (const round of newestFirst(rounds)) {
    const entries = roundEntries(round, board);
    const width = Math.max(...entries.map((entry) => name(entry.member).length));
    lines.push(
      '',
      `${style.heading(round.title)} (${round.slug})${round.brief === '' ? '' : `: ${round.brief}`}`,
    );
    for (const entry of entries) {
      const task = entry.taskId ?? '-'.padEnd(5);
      const folder = entry.state === 'merged' ? `  ${entry.folder}/` : '';
      lines.push(
        `  ${name(entry.member).padEnd(width)}  ${task}  ${STATE_LABELS[entry.state]}${folder}`,
      );
    }
    lines.push(`  ${pickLine(round, entries, name, isLeader, command)}`);
  }
  return lines.join('\n');
}

function pickLine(
  round: Round,
  entries: RoundEntry[],
  name: (memberId: string) => string,
  isLeader: boolean,
  command: string,
): string {
  if (round.picked !== undefined) {
    const why = round.why === undefined ? '' : ` Why: ${round.why}`;
    return `Direction: ${name(round.picked)}'s prototype.${why}`;
  }
  const merged = entries.filter((entry) => entry.state === 'merged');
  if (merged.length === 0) {
    return 'Not picked yet: a prototype can be picked once it is merged.';
  }
  if (!isLeader) {
    return 'Not picked yet: a leader picks the direction.';
  }
  return `Not picked yet. Open each ${PROTOTYPE_PAGE}, then: ${command} prototype pick ${round.slug} <member> --why "<what makes it the one>"`;
}

/** Newest round first; rounds without a start time (written by hand) last, by name. */
export function newestFirst(rounds: Round[]): Round[] {
  return [...rounds].sort(
    (a, b) => (b.started ?? '').localeCompare(a.started ?? '') || a.slug.localeCompare(b.slug),
  );
}
