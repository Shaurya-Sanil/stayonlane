// "Needs attention" (docs/SPEC.md section 12.2): what on the team needs a
// person right now, most urgent first. Each item says what's going on, who
// should act, and gives one thing to click. The Lanes page shows the list
// above the lines, Tiles at the top of its rail, and My work keeps the items
// that are yours. Sentences are built here, not in React, so tests can read
// them. No DOM here.

import type { Snapshot, SnapshotInboxItem, SnapshotTask } from '../../core/snapshot-types.js';
import { formatDuration } from '../../core/staleness.js';
import { isLeader } from './actions.js';
import { capitalize, count, leaderNames, memberName, nameList, personName } from './board-view.js';
import { lanesView, type LaneRow } from './lane-view.js';
import { questionsForMe } from './questions.js';
import { inSetup } from './setup.js';

/** How many items show before "Show N more": a list that's always long stops being read. */
export const ATTENTION_SHOWN = 5;

export type AttentionKind =
  | 'clash'
  | 'crossing'
  | 'quiet'
  | 'decide'
  | 'missing'
  | 'review'
  | 'not-joined'
  | 'empty-lane'
  | 'stray';

export type AttentionAction =
  | { kind: 'open-task'; taskId: string; label: string }
  | { kind: 'link'; href: string; label: string }
  | { kind: 'new-task'; lane: string; label: string }
  /** Open each person's message (snapshot.invite), to send to them. */
  | { kind: 'invite'; label: string };

export interface AttentionItem {
  kind: AttentionKind;
  /** danger (red) and warning (amber) are problems; info is something to do. */
  tone: 'danger' | 'warning' | 'info';
  /** What's going on, one sentence. A file path is in backticks, shown as code. */
  text: string;
  /** Who should act, one sentence. */
  who: string;
  /** The one thing to click. */
  action: AttentionAction | null;
  /** Yours to act on: My work lists only these. */
  mine: boolean;
}

/** Everything that needs a person, most urgent first. */
export function attention(snapshot: Snapshot, now = new Date()): AttentionItem[] {
  const { lanes } = lanesView(snapshot, now);
  const open = snapshot.tasks.filter((task) => task.state !== 'done');
  return [
    ...clash(snapshot),
    ...lanes.flatMap((lane) => crossing(snapshot, lane)),
    ...open.filter((task) => task.quiet).map((task) => quiet(snapshot, task, now)),
    ...decide(snapshot),
    ...snapshot.tasks.flatMap((task) => missing(snapshot, task)),
    ...open.filter((task) => task.state === 'in-review').map((task) => review(snapshot, task)),
    ...notJoined(snapshot),
    ...lanes.filter((lane) => lane.total === 0).map((lane) => emptyLane(snapshot, lane)),
    ...open
      .filter((task) => !snapshot.lanes.some((lane) => lane.id === task.lane))
      .map((task) => stray(snapshot, task)),
  ];
}

/** Two people's unfinished tasks change the same file: they should talk before it's a conflict. */
function clash(snapshot: Snapshot): AttentionItem[] {
  const [first, ...more] = snapshot.report?.clashes ?? [];
  if (first === undefined) {
    return [];
  }
  const tasks = snapshot.tasks.filter((task) => first.tasks.includes(task.id));
  const owners = [...new Set(tasks.flatMap((task) => (task.owner === null ? [] : [task.owner])))];
  const names = nameList(
    owners.map((owner) => personName(snapshot, owner)),
    'and',
  );
  const others = more.length > 0 ? ` (and ${count(more.length, 'more file')})` : '';
  return [
    {
      kind: 'clash',
      tone: 'danger',
      text: `${first.tasks.join(' and ')} both change \`${first.file}\`${others}.`,
      who: `${capitalize(names)} should agree who changes it before either one merges.`,
      action: { kind: 'open-task', taskId: first.tasks[0] ?? '', label: 'Open task' },
      mine: snapshot.me !== null && owners.includes(snapshot.me.id),
    },
  ];
}

/** Someone changed files in a lane they don't own: its owners should look. */
function crossing(snapshot: Snapshot, lane: LaneRow): AttentionItem[] {
  const [latest, ...older] = lane.crossings;
  if (latest === undefined) {
    return [];
  }
  const me = snapshot.me?.id;
  const author = capitalize(personName(snapshot, latest.author));
  const owners = lane.owners.map((owner) => personName(snapshot, owner));
  // A lane always has an owner when it's added; a hand edit could still leave none.
  const lookers = owners.length > 0 ? owners : [leaderNames(snapshot)];
  const where =
    me !== undefined && lane.owners.includes(me)
      ? `your lane, ${lane.id}`
      : owners.length > 0
        ? `${nameList(owners, 'and')}'s lane, ${lane.id}`
        : `the ${lane.id} lane`;
  const more = older.length > 0 ? ` (and ${count(older.length, 'more change')})` : '';
  return [
    {
      kind: 'crossing',
      tone: 'danger',
      text: `${author} changed \`${latest.file}\` in ${where}${more}.`,
      // Why it matters, in the same breath: two people's work in one place can clash.
      who:
        latest.author === me
          ? `Tell ${nameList(lookers, 'and')} what you changed, so your work doesn't clash.`
          : `${capitalize(nameList(lookers, 'or'))} should look at it, so the two changes don't clash.`,
      action: { kind: 'link', href: '#/report', label: 'See the change' },
      mine: me !== undefined && (latest.author === me || lane.owners.includes(me)),
    },
  ];
}

/** A task in progress with no commits for a while: is its owner stuck? */
function quiet(snapshot: Snapshot, task: SnapshotTask, now: Date): AttentionItem {
  const mine = task.owner !== null && task.owner === snapshot.me?.id;
  const since =
    task.lastCommitAt === null
      ? 'has no commits yet'
      : `has had no commits for ${formatDuration(new Date(task.lastCommitAt), now)}`;
  return {
    kind: 'quiet',
    tone: 'warning',
    text: `${task.title} ${since}.`,
    who: mine
      ? "Commit what you have, or tell the team if you're stuck."
      : task.owner === null
        ? 'Check in with whoever started it.'
        : `Check in with ${memberName(snapshot, task.owner)}, who may be stuck.`,
    action: { kind: 'open-task', taskId: task.id, label: 'Open task' },
    mine,
  };
}

/**
 * Ideas and requests in the inbox: one item for all of them. The ones that
 * pop up for you above every page (./questions.ts) aren't said twice.
 */
function decide(snapshot: Snapshot): AttentionItem[] {
  const popUp = questionsForMe(snapshot);
  const items = snapshot.inbox.filter((item) => !popUp.includes(item));
  const first = items[0];
  if (first === undefined) {
    return [];
  }
  const ideas = items.filter((item) => item.kind === 'idea').length;
  const what = ideas === items.length ? 'idea' : ideas === 0 ? 'request' : 'idea and request';
  const text =
    items.length === 1
      ? `${first.kind === 'idea' ? 'An idea' : 'A request'} waits for a decision: "${first.title}".`
      : `${items.length} ${what === 'idea and request' ? 'ideas and requests' : `${what}s`} wait for a decision.`;
  const yours = items.filter((item) => item.canAccept).length;
  const deciders = [...new Set(items.flatMap((item) => decidersOf(snapshot, item)))];
  // Name the others who may decide too, so two people told "you decide" know about each other.
  const others = deciders
    .filter((id) => id !== snapshot.me?.id)
    .map((id) => memberName(snapshot, id));
  const who =
    yours === items.length
      ? others.length > 0
        ? `You or ${nameList(others)} can decide.`
        : 'You decide.'
      : yours > 0
        ? `You can decide ${yours} of them.`
        : `${nameList(others) || 'A leader'} decides.`;
  return [
    {
      kind: 'decide',
      tone: 'info',
      text,
      who,
      action: { kind: 'link', href: '#/ideas', label: yours > 0 ? 'Decide' : 'See them' },
      mine: yours > 0,
    },
  ];
}

/** Shared, but its AI said that something it should do isn't there. */
function missing(snapshot: Snapshot, task: SnapshotTask): AttentionItem[] {
  const [first, ...more] = task.requirements.filter(({ answer }) => answer?.met === false);
  if (first === undefined || (task.state !== 'done' && task.state !== 'in-review')) {
    return [];
  }
  const owned = task.owner !== null && task.owner === snapshot.me?.id;
  const others = more.length > 0 ? ` (and ${count(more.length, 'more thing')})` : '';
  return [
    {
      kind: 'missing',
      tone: 'warning',
      text: `${task.title} was shared with something missing: "${first.text}"${others}. ${capitalize(first.answer?.text ?? '')}`,
      who: owned
        ? 'Finish it, or ask your AI to: it shares it again.'
        : `${task.owner === null ? 'Its owner' : memberName(snapshot, task.owner)} finishes it, or you agree it can stay like this.`,
      action: { kind: 'open-task', taskId: task.id, label: 'Open task' },
      mine: owned,
    },
  ];
}

/** Finished on its branch, and not on main yet. */
function review(snapshot: Snapshot, task: SnapshotTask): AttentionItem {
  const mine = task.owner !== null && task.owner === snapshot.me?.id;
  const reviewer = mine
    ? 'Ask a teammate to review your pull request.'
    : task.owner === null
      ? 'Anyone on the team can review its pull request.'
      : `Anyone but ${personName(snapshot, task.owner)} can review its pull request.`;
  return {
    kind: 'review',
    tone: 'info',
    text: `${task.title} is finished and waits ${snapshot.autoMerge ? 'to go on main' : 'for review'}.`,
    who: snapshot.autoMerge
      ? 'GitHub does that in a minute or two. Still here after that? Its check found a problem.'
      : reviewer,
    action: { kind: 'open-task', taskId: task.id, label: 'Open task' },
    mine,
  };
}

/**
 * Teammates who haven't run `join`: their commits can't be counted and their
 * tasks wait. While the team is still setting up, the setup checklist says
 * this instead (./setup.ts), so it isn't said twice.
 */
function notJoined(snapshot: Snapshot): AttentionItem[] {
  const waiting = snapshot.members.filter((member) => !member.joined);
  if (waiting.length === 0 || inSetup(snapshot)) {
    return [];
  }
  const names = nameList(
    waiting.map((member) => member.name),
    'and',
  );
  const canInvite = snapshot.invite !== null && snapshot.invite.people.length > 0;
  return [
    {
      kind: 'not-joined',
      tone: 'info',
      text: `${names} ${waiting.length === 1 ? "hasn't" : "haven't"} joined yet.`,
      who: `Send ${waiting.length === 1 ? 'them' : 'each of them'} their message: it says what they build and how to join.`,
      action: canInvite ? { kind: 'invite', label: 'Get the messages' } : null,
      mine: isLeader(snapshot),
    },
  ];
}

/** A lane with nothing to do: its owner can't start. */
function emptyLane(snapshot: Snapshot, lane: LaneRow): AttentionItem {
  const me = snapshot.me?.id;
  const ownsIt = me !== undefined && lane.owners.includes(me);
  const leader = isLeader(snapshot);
  const owners = lane.owners.map((owner) => memberName(snapshot, owner));
  return {
    kind: 'empty-lane',
    tone: 'info',
    text: ownsIt
      ? `Your lane, ${lane.id}, has no tasks yet.`
      : `${lane.id}${owners.length > 0 ? ` (${nameList(owners, 'and')})` : ''} has no tasks yet.`,
    who: leader
      ? 'Add its first task.'
      : ownsIt
        ? "It's yours: add something of your own on My work."
        : `${capitalize(leaderNames(snapshot))} adds its first task.`,
    action: leader ? { kind: 'new-task', lane: lane.id, label: 'Add a task' } : null,
    // On My work, "Make it yours" offers it already: nothing there is waiting for you.
    mine: leader,
  };
}

/** A task whose lane was removed: nobody's files, so nobody's job until it gets one. */
function stray(snapshot: Snapshot, task: SnapshotTask): AttentionItem {
  const leader = isLeader(snapshot);
  return {
    kind: 'stray',
    tone: 'warning',
    text: `${task.title} is in a lane that isn't on the team anymore: ${task.lane}.`,
    who: leader
      ? 'Give it a lane again.'
      : `${capitalize(leaderNames(snapshot))} gives it a lane again.`,
    action: { kind: 'open-task', taskId: task.id, label: 'Open task' },
    mine: leader,
  };
}

/**
 * Who may turn an idea or request into a task: the leaders, and the owners
 * of the lane it's for, unless they asked themselves (docs/SPEC.md section 21.1).
 * As member ids.
 */
export function decidersOf(snapshot: Snapshot, item: SnapshotInboxItem): string[] {
  const leaders = snapshot.members.filter((member) => member.role === 'leader');
  const laneOwners = snapshot.lanes.find((lane) => lane.id === item.lane)?.owners ?? [];
  const owners = laneOwners.filter((id) => id !== item.from);
  return [...new Set([...leaders.map((member) => member.id), ...owners])];
}
