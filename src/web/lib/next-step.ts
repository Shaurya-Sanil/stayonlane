// "Your next step" (docs/SPEC.md section 12.2): the one thing to do now, as
// a sentence and a button. It follows the same order as the "Next:" line of
// `brief` (src/core/brief.ts): your current task first, then the next task
// you could start, then getting more work. The page draws the button; this
// file only decides which one. No DOM here.

import type { Snapshot, SnapshotTask } from '../../core/snapshot-types.js';
import { canFinish, isLeader, startKind } from './actions.js';
import { leaderNames } from './board-view.js';

export type NextStepKind = 'start' | 'switch' | 'done' | 'review' | 'own' | 'add-task' | 'ask';

export interface NextStep {
  /** Which button the page shows (review, own and ask have none). */
  kind: NextStepKind;
  /** What to do, one sentence. */
  text: string;
  /** How, or what happens, one sentence. A command is in backticks. */
  detail: string;
  /** The task it's about, if any. */
  task: SnapshotTask | null;
}

/** Your next step, or null where there's no "you" (before `join`). */
export function nextStep(snapshot: Snapshot): NextStep | null {
  const { brief } = snapshot;
  if (snapshot.mode !== 'local' || snapshot.me === null || brief === null) {
    return null;
  }
  const find = (id: string) => snapshot.tasks.find((task) => task.id === id) ?? null;

  // The task you're on (the branch you're on, or your one task in progress).
  const current = brief.current === null ? null : find(brief.current.id);
  if (current !== null) {
    const step = stepFor(snapshot, current);
    if (step !== null) {
      return step;
    }
  }

  // Otherwise the first task you could pick up: yours, else a free one in your lanes.
  const pick = brief.yourTasks.find((task) => task.state !== 'in-review') ?? brief.freeTasks[0];
  const task = pick === undefined ? null : find(pick.id);
  if (task !== null) {
    const step = stepFor(snapshot, task);
    if (step !== null && step.kind !== 'review') {
      return step;
    }
  }

  const inReview = brief.yourTasks.some((ref) => ref.state === 'in-review');
  // Nothing planned: your own part is still yours to add to, with nobody's yes.
  if (brief.lanes.length > 0) {
    return {
      kind: 'own',
      text: inReview
        ? 'Your work is in review. Meanwhile, add something of your own.'
        : 'Add something of your own to your part.',
      detail: "It's yours, so you don't need to ask anyone.",
      task: null,
    };
  }
  // No part of your own: leaders make the next task, members ask for one.
  if (isLeader(snapshot)) {
    return {
      kind: 'add-task',
      text: inReview
        ? 'Your work is in review. Meanwhile, add the next task.'
        : 'No task is waiting for you. Add the next one.',
      detail: `Or let your AI plan the work, in a terminal: \`${snapshot.command} plan\``,
      task: null,
    };
  }
  return {
    kind: 'ask',
    text: inReview
      ? `Your work is in review. Ask ${leaderNames(snapshot)} for another task meanwhile.`
      : `Ask ${leaderNames(snapshot)} for a task.`,
    detail: 'Or propose an idea of your own on the Ideas page.',
    task: null,
  };
}

/** The step for one of your tasks, or null when there's nothing to press for it. */
function stepFor(snapshot: Snapshot, task: SnapshotTask): NextStep | null {
  if (task.state === 'in-review') {
    return snapshot.autoMerge
      ? {
          kind: 'review',
          text: `${task.title} is on its way to the team.`,
          detail: 'GitHub checks it, then puts it on main by itself.',
          task,
        }
      : {
          kind: 'review',
          text: `${task.title} is waiting for review.`,
          detail: 'If reviewers ask for changes, make them and share it again.',
          task,
        };
  }
  if (canFinish(snapshot, task)) {
    return {
      kind: 'done',
      text: `Keep building ${task.title} with your AI.`,
      detail: `Commit as \`${task.id}: what you did\`. When it works, press Share it.`,
      task,
    };
  }
  const start = startKind(snapshot, task);
  if (start === 'start') {
    return {
      kind: 'start',
      text: `Start ${task.id} ${task.title}.`,
      detail:
        task.owner === null
          ? "It becomes yours, and you get everyone's latest work."
          : "You get everyone's latest work, on your own branch.",
      task,
    };
  }
  if (start === 'switch') {
    return {
      kind: 'switch',
      text: `Go back to ${task.title}.`,
      detail: "This folder isn't on your own branch; switching brings your work back.",
      task,
    };
  }
  return null;
}
