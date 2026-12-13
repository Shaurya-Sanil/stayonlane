// The Prototypes page's words (docs/SPEC.md section 16.7): which station
// shape a prototype gets, and what an empty preview says. No DOM here, so
// tests can run it.

import type {
  PrototypeState,
  Snapshot,
  SnapshotPrototype,
  SnapshotRound,
  TaskState,
} from '../../core/snapshot-types.js';
import { isLeader } from './actions.js';
import { memberName } from './board-view.js';

/** A prototype's state is its task's state, so it gets the same shape and word. */
export function taskStateOf(state: PrototypeState): TaskState | null {
  switch (state) {
    case 'no-task':
      return null;
    case 'todo':
      return 'todo';
    case 'building':
      return 'in-progress';
    case 'in-review':
      return 'in-review';
    case 'merged':
      return 'done';
  }
}

/** What the preview box says when there's no page to show. */
export function emptyPreview(snapshot: Snapshot, prototype: SnapshotPrototype): string {
  const name = memberName(snapshot, prototype.member);
  switch (prototype.state) {
    case 'no-task':
      return `${name} has no task for this round.`;
    case 'todo':
      return `${name} hasn't started yet.`;
    case 'building':
      return `${name}'s AI is building it. It shows here once it's in review.`;
    case 'in-review':
      // The site only has what's merged.
      return snapshot.mode === 'site'
        ? 'It shows here once it is merged.'
        : `There's no ${prototype.folder}/index.html on its branch yet.`;
    case 'merged':
      return `There's no ${prototype.folder}/index.html on main.`;
  }
}

/** The line under a round's brief: its direction, or how one gets picked. */
export function pickHint(snapshot: Snapshot, round: SnapshotRound): string | null {
  if (round.picked !== null) {
    return null; // The picked card says it.
  }
  const merged = round.prototypes.some((prototype) => prototype.shownFrom === 'main');
  if (!isLeader(snapshot)) {
    return 'Not picked yet: a leader picks the direction.';
  }
  return merged
    ? 'Not picked yet. Look at them side by side, then pick the one the team follows.'
    : 'Not picked yet: you can pick a prototype once it is merged.';
}

/** "First look: Riya Sharma's prototype" for the frame's title (screen readers say it). */
export function frameTitle(snapshot: Snapshot, round: SnapshotRound, member: string): string {
  return `${round.title}: ${memberName(snapshot, member)}'s prototype`;
}
