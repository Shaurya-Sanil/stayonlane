// "What changed?" for `sync`: compares the board (and some .team/ files)
// before and after a fetch, and describes the differences in short lines.
// `brief` shows them later as "Changed at your last sync", so an AI
// starting a session knows what's new without reading any diffs.

import { tasksWaitingOn, type Board, type BoardTask } from './board.js';
import { displayName, type Member, type Team } from './team.js';
import { splitSections } from './text.js';

/** At most this many lines, so the summary stays cheap to read. */
export const MAX_CHANGE_LINES = 10;

/** Task changes between two boards: new tasks, claims, reviews, done, reassignments. */
export function describeTaskChanges(
  before: Board,
  after: Board,
  me: Member | null,
  team: Team,
): string[] {
  const old = new Map(before.tasks.map((entry) => [entry.task.id, entry]));
  const lines: string[] = [];
  for (const entry of after.tasks) {
    const line = describeTask(old.get(entry.task.id), entry, me, team, after);
    if (line !== null) {
      lines.push(line);
    }
  }
  return lines;
}

/**
 * New picks in prototype rounds. A pick changes what every AI builds, so it
 * comes first in "What changed" (the real run showed a sync that only said
 * the prototype tasks were done).
 */
export function describeRoundChanges(
  before: Board,
  after: Board,
  me: Member | null,
  team: Team,
): string[] {
  const old = new Map(before.rounds.map((round) => [round.slug, round]));
  const lines: string[] = [];
  for (const round of after.rounds) {
    const picked = round.picked;
    const was = old.get(round.slug)?.picked;
    if (picked === undefined || picked === was) {
      continue;
    }
    const whose = me !== null && picked === me.id ? 'your' : `${displayName(team, picked)}'s`;
    const changed = was === undefined ? '' : ' changed';
    lines.push(`Direction (${round.title})${changed}: the team picked ${whose} prototype`);
  }
  return lines;
}

function describeTask(
  before: BoardTask | undefined,
  after: BoardTask,
  me: Member | null,
  team: Team,
  board: Board,
): string | null {
  const { task } = after;
  const name = `${task.id} ${task.title}`;
  const mine = me !== null && task.owner === me.id;
  const who = task.owner === undefined ? 'someone' : displayName(team, task.owner);

  if (before === undefined) {
    return after.state === 'done' ? null : `new task ${name}${mine ? ' for you' : ''}`;
  }
  if (before.state !== after.state) {
    switch (after.state) {
      case 'in-progress':
        return before.state === 'todo' ? `${who} started ${name}` : `${name} is back in progress`;
      case 'in-review':
        return `${name} is in review (${who})`;
      case 'done': {
        // Who finished it, so an AI passing it on doesn't have to guess.
        const notes = [
          ...(task.owner === undefined ? [] : [who]),
          ...unblocked(board, task.id, me),
        ];
        return `${name} is done${notes.length > 0 ? ` (${notes.join('; ')})` : ''}`;
      }
      case 'todo':
        return `${name} is open again`;
    }
  }
  if (before.task.owner !== task.owner) {
    return mine ? `${name} is now yours` : `${name} now belongs to ${who}`;
  }
  return null;
}

/**
 * "your T-006 can start now" when one of your tasks waited on a task that
 * just got done, so the AI tells its person at the start of the next session.
 */
function unblocked(board: Board, id: string, me: Member | null): string[] {
  if (me === null) {
    return [];
  }
  const notes = tasksWaitingOn(board, id)
    .filter(({ entry }) => entry.task.owner === me.id)
    .map(({ entry, stillWaitsOn }) => {
      if (stillWaitsOn.length > 0) {
        return `your ${entry.task.id} still waits on ${stillWaitsOn.join(', ')}`;
      }
      return entry.state === 'todo'
        ? `your ${entry.task.id} can start now`
        : `your ${entry.task.id} was waiting on it`;
    });
  return notes;
}

/** Headings of RULES.md sections that were added, changed or removed. */
export function changedSections(oldText: string, newText: string): string[] {
  const oldSections = new Map(splitSections(oldText).map((s) => [s.heading, s.content.trim()]));
  const newSections = new Map(splitSections(newText).map((s) => [s.heading, s.content.trim()]));
  const headings = new Set([...oldSections.keys(), ...newSections.keys()]);
  return [...headings].filter((heading) => oldSections.get(heading) !== newSections.get(heading));
}

/** Keeps the summary to MAX_CHANGE_LINES, saying how many more there were. */
export function capLines(lines: string[], more: string): string[] {
  if (lines.length <= MAX_CHANGE_LINES) {
    return lines;
  }
  const kept = lines.slice(0, MAX_CHANGE_LINES - 1);
  return [...kept, `...and ${lines.length - kept.length} more (${more})`];
}
