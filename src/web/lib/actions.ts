// The page's buttons, as plain data (docs/SPEC.md section 12.3): who sees
// which button, where it sends its request, and which CLI command does the
// same thing (for the "Same as:" hints). No DOM here, so tests can run it.

import type {
  Snapshot,
  SnapshotPrototype,
  SnapshotRound,
  SnapshotTask,
} from '../../core/snapshot-types.js';
import type {
  AcceptBody,
  AddLaneBody,
  AddMemberBody,
  ApprovePlanBody,
  AssignBody,
  ChangePlanBody,
  DeclineBody,
  InboxBody,
  JoinBody,
  NewRoundBody,
  NewTaskBody,
  OwnBody,
  PickBody,
  TalkBody,
} from '../../ui/api-types.js';

export type ActionRequest =
  | { kind: 'new-task'; body: NewTaskBody }
  | { kind: 'assign'; taskId: string; body: AssignBody }
  | { kind: 'start'; taskId: string }
  | { kind: 'done'; taskId: string }
  | { kind: 'add-member'; body: AddMemberBody }
  | { kind: 'add-lane'; body: AddLaneBody }
  | { kind: 'sync' }
  | { kind: 'inbox-add'; body: InboxBody }
  | { kind: 'accept'; itemId: string; body: AcceptBody }
  | { kind: 'decline'; itemId: string; body: DeclineBody }
  | { kind: 'talk'; itemId: string; body: TalkBody }
  | { kind: 'join'; body: JoinBody }
  | { kind: 'new-round'; body: NewRoundBody }
  | { kind: 'pick'; slug: string; body: PickBody }
  | { kind: 'approve-plan'; body: ApprovePlanBody }
  | { kind: 'change-plan'; body: ChangePlanBody }
  | { kind: 'ask-report' }
  | { kind: 'start-own'; body: OwnBody };

/** Where the request goes (relative, like every address the page uses). */
export function endpoint(request: ActionRequest): string {
  switch (request.kind) {
    case 'new-task':
      return './api/tasks';
    case 'assign':
    case 'start':
    case 'done':
      return `./api/tasks/${request.taskId}/${request.kind}`;
    case 'add-member':
      return './api/members';
    case 'add-lane':
      return './api/lanes';
    case 'sync':
      return './api/sync';
    case 'inbox-add':
      return './api/inbox';
    case 'accept':
    case 'decline':
    case 'talk':
      return `./api/inbox/${request.itemId}/${request.kind}`;
    case 'join':
      return './api/join';
    case 'new-round':
      return './api/prototypes';
    case 'pick':
      return `./api/prototypes/${request.slug}/pick`;
    case 'approve-plan':
      return './api/plan/approve';
    case 'change-plan':
      return './api/plan/change';
    case 'ask-report':
      return './api/report';
    case 'start-own':
      return './api/own';
  }
}

export function bodyOf(request: ActionRequest): object {
  return 'body' in request ? request.body : {};
}

/** Is this button's action the one running now? (It then says "Working...".) */
export function isRunning(running: ActionRequest | null, request: ActionRequest): boolean {
  if (running === null || running.kind !== request.kind) {
    return false;
  }
  // Same kind: it's this button's only if it's for the same task or item.
  // Every "This is me" button joins through one address, so compare who.
  if (running.kind === 'join' && request.kind === 'join') {
    return running.body.member === request.body.member;
  }
  // The same for picking one of a round's prototypes.
  if (running.kind === 'pick' && request.kind === 'pick') {
    return running.slug === request.slug && running.body.member === request.body.member;
  }
  return endpoint(running) === endpoint(request);
}

// ---------------------------------------------------------------------------
// Who sees which button. These mirror the rules in core (start.ts, done.ts,
// leader.ts), so a button only shows when the command would work. Core
// still checks everything, and the page shows its error if the data was old.

export function isLeader(snapshot: Snapshot): boolean {
  return snapshot.mode === 'local' && snapshot.me?.role === 'leader';
}

/**
 * What Start would do for this task: claim it ('start'), switch back to
 * your own task's branch ('switch'), or nothing (null) when `start` would
 * refuse or you're already on its branch.
 */
export function startKind(snapshot: Snapshot, task: SnapshotTask): 'start' | 'switch' | null {
  const { me } = snapshot;
  if (snapshot.mode !== 'local' || me === null || task.state === 'done') {
    return null;
  }
  if (task.owner !== null && task.owner !== me.id) {
    return null; // Someone else's: a leader can reassign it.
  }
  if (task.branch === null) {
    return 'start';
  }
  return snapshot.branch === task.branch ? null : 'switch';
}

/** Done: your own task in progress, from its branch (done works on the branch you're on). */
export function canFinish(snapshot: Snapshot, task: SnapshotTask): boolean {
  return (
    snapshot.mode === 'local' &&
    snapshot.me !== null &&
    task.owner === snapshot.me.id &&
    task.state === 'in-progress' &&
    task.branch !== null &&
    snapshot.branch === task.branch
  );
}

/** Anyone who has joined can propose an idea or ask a lane, from `ui` (not the site). */
export function canPropose(snapshot: Snapshot): boolean {
  return snapshot.mode === 'local' && snapshot.me !== null;
}

/** Inbox items you can decide (the Report tab shows how many). */
export function itemsForMe(snapshot: Snapshot): number {
  return snapshot.inbox.filter((item) => item.canAccept).length;
}

/** Start a prototype round: leaders, from `ui`, once someone owns a lane. */
export function canStartRound(snapshot: Snapshot): boolean {
  return isLeader(snapshot) && snapshot.members.some((member) => member.lanes.length > 0);
}

/**
 * Pick a prototype as the direction: leaders, once it's on main (the AIs
 * read it from there), and not when it's already the one.
 */
export function canPick(
  snapshot: Snapshot,
  round: SnapshotRound,
  prototype: SnapshotPrototype,
): boolean {
  return isLeader(snapshot) && prototype.shownFrom === 'main' && round.picked !== prototype.member;
}

/** Who a new round is for by default, as `prototype new` decides: everyone who owns a lane. */
export function roundMembers(snapshot: Snapshot): string[] {
  return snapshot.members.filter((member) => member.lanes.length > 0).map((member) => member.id);
}

export function canAssign(snapshot: Snapshot, task: SnapshotTask): boolean {
  return isLeader(snapshot) && task.state !== 'done';
}

/** assign won't take a task someone else has started unless you add --force. */
export function assignNeedsForce(task: SnapshotTask, memberId: string): boolean {
  return task.branch !== null && task.owner !== null && task.owner !== memberId;
}

// ---------------------------------------------------------------------------
// "Same as:" hints

/** The command that does what this request does, e.g. `npx stayonlane assign T-003 riya`. */
export function sameAs(command: string, request: ActionRequest): string {
  const words = [command, ...commandWords(request)];
  return words.join(' ');
}

function commandWords(request: ActionRequest): string[] {
  switch (request.kind) {
    case 'new-task': {
      const { title, lane, owner, goal, dependsOn = [] } = request.body;
      return [
        'task',
        'new',
        arg(title, '"<title>"'),
        '--lane',
        arg(lane, '<lane>'),
        ...option('--owner', owner),
        ...option('--goal', goal),
        ...option('--depends', dependsOn.join(',')),
      ];
    }
    case 'assign':
      return [
        'assign',
        request.taskId,
        arg(request.body.member, '<member>'),
        ...(request.body.force ? ['--force'] : []),
      ];
    case 'start':
      return ['start', request.taskId];
    case 'done':
      // done finishes the task of the branch you're on.
      return ['done'];
    case 'add-member': {
      const { id, name, github, leader } = request.body;
      return [
        'member',
        'add',
        arg(id, '<id>'),
        '--name',
        arg(name, '"<name>"'),
        ...option('--github', github),
        ...(leader ? ['--leader'] : []),
      ];
    }
    case 'add-lane': {
      const { id, paths, owners, notes } = request.body;
      return [
        'lane',
        'add',
        arg(id, '<id>'),
        '--paths',
        arg(paths.join(','), '"<glob>"'),
        '--owner',
        arg(owners.join(','), '<member>'),
        ...option('--notes', notes),
      ];
    }
    case 'sync':
      return ['sync'];
    case 'inbox-add': {
      const { kind, title, lane, details } = request.body;
      const extra = option('--details', details);
      return kind === 'request'
        ? ['request', arg(lane, '<lane>'), arg(title, '"<what you need>"'), ...extra]
        : ['request', arg(title, '"<idea>"'), ...option('--lane', lane), ...extra];
    }
    case 'accept':
      return [
        'inbox',
        'accept',
        request.itemId,
        ...option('--owner', request.body.owner),
        ...option('--lane', request.body.lane),
      ];
    case 'decline':
      return ['inbox', 'decline', request.itemId, ...option('--reason', request.body.reason)];
    case 'talk': {
      const { note } = request.body;
      return ['inbox', 'talk', request.itemId, ...(note ? [arg(note, '')] : [])];
    }
    case 'join':
      return request.body.member !== undefined
        ? ['join', request.body.member]
        : ['join', '--new', '--name', arg(request.body.name, '"<your name>"')];
    case 'new-round': {
      const { title, brief, members = [] } = request.body;
      return [
        'prototype',
        'new',
        arg(title, '"<title>"'),
        ...option('--brief', brief),
        ...option('--for', members.join(',')),
      ];
    }
    case 'pick':
      return [
        'prototype',
        'pick',
        request.slug,
        request.body.member,
        '--why',
        arg(request.body.why, '"<what makes it the one>"'),
      ];
    case 'approve-plan':
      return ['plan', 'apply'];
    // These two go to the leader's AI. In a terminal, this is what it would run.
    case 'change-plan':
      return ['plan', 'review'];
    case 'ask-report':
      return ['report', 'write'];
    case 'start-own':
      return [
        'start',
        arg(request.body.what, '"<what you want to add>"'),
        ...(request.body.lane === undefined ? [] : ['--lane', request.body.lane]),
      ];
  }
}

/** A value as typed, quoted if needed, or a placeholder while it's still empty. */
function arg(value: string | undefined, placeholder: string): string {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? placeholder : quoteArg(trimmed);
}

function option(flag: string, value: string | undefined): string[] {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? [] : [flag, quoteArg(trimmed)];
}

/**
 * Puts quotes around a value the terminal would otherwise split or expand
 * (spaces, *, quotes...), so the hint can be copied and run as it is.
 */
export function quoteArg(value: string): string {
  return /^[\w./:@,+=-]+$/.test(value) ? value : `"${value.replace(/(["\\$`])/g, '\\$1')}"`;
}

// ---------------------------------------------------------------------------
// Reading what people typed

/** "T-001, 2 t-3" -> ["T-001", "T-002", "T-003"], like the CLI reads task ids. */
export function splitTaskIds(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .filter((word) => word !== '')
    .map((word) => {
      const number = /^(?:t-?)?(\d+)$/i.exec(word)?.[1];
      // Anything else stays as typed, and core says it doesn't exist.
      return number === undefined ? word : `T-${String(Number(number)).padStart(3, '0')}`;
    });
}

/**
 * Commas or new lines between items, like the CLI's --paths "a,b". Not
 * spaces: a folder name may have one.
 */
export function splitList(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}
