// Ask and answer (docs/SPEC.md section 21): which requests pop up for you,
// which answers you haven't seen, and the words around them. No DOM here, so
// tests can read the sentences.

import type { Snapshot, SnapshotInboxItem } from '../../core/snapshot-types.js';
import { memberName } from './board-view.js';

/** A teammate asked, you decide, and nobody has answered yet: these pop up on every page. */
export function questionsForMe(snapshot: Snapshot): SnapshotInboxItem[] {
  return snapshot.inbox.filter(
    (item) => item.canAccept && item.talk === null && item.from !== snapshot.me?.id,
  );
}

/** More than this would push the page itself out of sight. The rest is on Ideas. */
const SHOWN = 2;

/** The ones above every page right now. */
export function popUps(snapshot: Snapshot): SnapshotInboxItem[] {
  return questionsForMe(snapshot).slice(0, SHOWN);
}

/** "Riya asks for something in your part, home" */
export function askedLine(snapshot: Snapshot, item: SnapshotInboxItem): string {
  const name = memberName(snapshot, item.from);
  if (item.kind === 'idea' || item.lane === null) {
    return `${name} has an idea`;
  }
  const owners = snapshot.lanes.find((lane) => lane.id === item.lane)?.owners ?? [];
  const mine = snapshot.me !== null && owners.includes(snapshot.me.id);
  return `${name} asks for a change in ${mine ? 'your part' : 'the part'}, ${item.lane}`;
}

/** What pressing Yes does, so it's no surprise. */
export function yesMeans(snapshot: Snapshot, item: SnapshotInboxItem): string {
  return item.kind === 'idea'
    ? `Yes gives ${memberName(snapshot, item.from)} the task to build it.`
    : `Yes adds a task to ${item.lane ?? 'that part'}.`;
}

/** "You want to talk about it first: ..." once someone said so. */
export function talkLine(snapshot: Snapshot, item: SnapshotInboxItem): string | null {
  if (item.talk === null) {
    return null;
  }
  const me = snapshot.me?.id === item.talk.by;
  const who = me ? 'You want' : `${memberName(snapshot, item.talk.by)} wants`;
  return `${who} to talk about it first${item.talk.note === '' ? '.' : `: "${item.talk.note}"`}`;
}

const DAY_MS = 24 * 60 * 60_000;

/** Answers of the last day that you haven't pressed OK on, newest first. */
export function newAnswers(
  snapshot: Snapshot,
  seenUpTo: string | null,
  now = new Date(),
): Snapshot['news'] {
  return snapshot.news.filter(
    ({ kind, at }) =>
      kind === 'answer' &&
      now.getTime() - Date.parse(at) < DAY_MS &&
      (seenUpTo === null || at > seenUpTo),
  );
}
