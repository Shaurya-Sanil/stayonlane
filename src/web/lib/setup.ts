// "Getting your group going" (docs/SPEC.md section 12.2): the checklist the
// home page and My work show while a new team sets up. Each step says who
// acts, so "who are we waiting for?" always has an answer. It goes away once
// the first task is done: from then on, someone who hasn't joined shows up in
// Needs attention instead. Sentences are built here so tests can read them.

import type { Snapshot, SnapshotMember } from '../../core/snapshot-types.js';
import { isLeader } from './actions.js';
import { capitalize, leaderNames, nameList, personName } from './board-view.js';
import type { NextStep } from './next-step.js';

export type SetupStepKind = 'team' | 'plan' | 'skeleton' | 'join' | 'start';

export type SetupAction =
  /** Copy a message for your AI. */
  | { kind: 'copy'; text: string; label: string }
  /** Open each person's message (snapshot.invite). */
  | { kind: 'invite'; label: string };

export interface SetupStep {
  kind: SetupStepKind;
  done: boolean;
  /** The step, e.g. "Everyone joins: 1 of 3". */
  title: string;
  /** What's left and who does it, one sentence. A command is in backticks. Null when done. */
  detail: string | null;
  /** The one thing to click. Null when done, and on the public site. */
  action: SetupAction | null;
}

/** True while the team is still setting up: no task done yet, and a step is left. */
export function inSetup(snapshot: Snapshot): boolean {
  return snapshot.progress.done === 0 && setupSteps(snapshot).some((step) => !step.done);
}

/**
 * Your next step, unless the checklist already says it better: while the
 * group sets up, "add a task" or "ask for one" would compete with the step
 * the group is on (say, sending the invite). A task to start or finish stays.
 */
export function stepToShow(snapshot: Snapshot, step: NextStep | null): NextStep | null {
  if (step !== null && (step.kind === 'add-task' || step.kind === 'ask') && inSetup(snapshot)) {
    return null;
  }
  return step;
}

/** The checklist, in order. Callers show it only while inSetup(). */
export function setupSteps(snapshot: Snapshot): SetupStep[] {
  return [
    { kind: 'team', done: true, title: 'Team set up', detail: null, action: null },
    planStep(snapshot),
    ...skeletonStep(snapshot),
    joinStep(snapshot),
    startStep(snapshot),
  ];
}

const PLAN_PROMPT =
  "Plan our project with stayonlane. First ask me what we're building and who's in the group.";

/**
 * The starting code, before anyone is invited: joining an empty repo leaves a
 * teammate with nothing to do. Not on the public site, which can't tell.
 */
function skeletonStep(snapshot: Snapshot): SetupStep[] {
  if (snapshot.start === null) {
    return [];
  }
  const done = snapshot.start === 'ready';
  const planned = snapshot.start !== 'plan';
  return [
    {
      kind: 'skeleton',
      done,
      title: 'Starting code, so everyone can begin at once',
      detail: done
        ? null
        : !planned
          ? 'Comes right after the plan.'
          : !isLeader(snapshot)
            ? `${capitalize(leaderNames(snapshot))}'s AI builds it. Nothing to do yet.`
            : snapshot.start === 'push'
              ? "It's only on your computer. Your AI puts it on GitHub with `git push`."
              : 'Your AI builds it now. If it isn\'t working, send it any message, like "go on".',
      action: null,
    },
  ];
}

/** Lanes and first tasks: the leader's job, with their AI or by hand. */
function planStep(snapshot: Snapshot): SetupStep {
  const done = snapshot.lanes.length > 0 && snapshot.tasks.length > 0;
  const leader = isLeader(snapshot);
  return {
    kind: 'plan',
    done,
    title: 'Plan the work: who builds what',
    detail: done
      ? null
      : snapshot.plan !== null
        ? 'The plan is at the top of this page: it needs your OK.'
        : leader
          ? "Tell your AI what you're building and who's in. It splits the work and shows you the plan here, for your OK."
          : `${capitalize(leaderNames(snapshot))} plans it. Nothing to do yet.`,
    action:
      done || !leader || snapshot.plan !== null
        ? null
        : { kind: 'copy', text: PLAN_PROMPT, label: 'Copy what to tell your AI' },
  };
}

/** Everyone links their git email with `join`. */
function joinStep(snapshot: Snapshot): SetupStep {
  const waiting = snapshot.members.filter((member) => !member.joined);
  const total = snapshot.members.length;
  const done = waiting.length === 0;
  const canInvite = snapshot.invite !== null && snapshot.invite.people.length > 0;
  // Too early to send anything: the steps above come first.
  const tooEarly = snapshot.invite !== null && snapshot.invite.blocked !== null;
  return {
    kind: 'join',
    done,
    title: `Everyone joins: ${total - waiting.length} of ${total}`,
    detail: done
      ? null
      : tooEarly
        ? 'Nothing to send yet: the steps above come first.'
        : `Waiting for ${names(snapshot, waiting)}. ${waiting.length === 1 ? 'Send them their' : 'Send each of them their'} message.`,
    action: done || !canInvite ? null : { kind: 'invite', label: 'Get the messages' },
  };
}

/** Everyone with work starts a task: then each person's next step takes over. */
function startStep(snapshot: Snapshot): SetupStep {
  // The people with work: those who own a lane or a task. A leader who
  // only organizes isn't waited for.
  const people = snapshot.members.filter(
    (member) => member.lanes.length > 0 || snapshot.tasks.some((task) => task.owner === member.id),
  );
  const started = (member: SnapshotMember) =>
    snapshot.tasks.some((task) => task.owner === member.id && task.state !== 'todo');
  const waiting = people.filter((member) => !started(member));
  const done = people.length > 0 && waiting.length === 0;
  return {
    kind: 'start',
    done,
    // "With work": a leader without a lane or task has nothing to start.
    title: `Everyone with work starts a task: ${people.length - waiting.length} of ${people.length}`,
    detail: done
      ? null
      : people.length === 0
        ? 'Nobody has work yet: plan the work first.'
        : `Waiting for ${names(snapshot, waiting)}. Each presses Start on their own My work page.`,
    action: null,
  };
}

/** "you and Arjun Mehta": you first, since that's what you can change. */
function names(snapshot: Snapshot, members: SnapshotMember[]): string {
  const ordered = [...members].sort(
    (a, b) => Number(b.id === snapshot.me?.id) - Number(a.id === snapshot.me?.id),
  );
  return nameList(
    ordered.map((member) => personName(snapshot, member.id)),
    'and',
  );
}
