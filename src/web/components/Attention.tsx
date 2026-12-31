// The two answers a page gives first (docs/SPEC.md section 12.2): what needs
// a person right now, and what you do next. The Lanes page shows both above
// the lines, Tiles puts Needs attention in its rail, and My work keeps the
// items that are yours. The sentences come from lib/attention.ts and
// lib/next-step.ts; this file only draws them.

import { useId, useState, type ReactNode } from 'react';
import type { Snapshot } from '../../core/snapshot-types.js';
import { sameAs, type ActionRequest, unanswered } from '../lib/actions.js';
import { ATTENTION_SHOWN, type AttentionItem, type AttentionKind } from '../lib/attention.js';
import type { NextStep } from '../lib/next-step.js';
import { count } from '../lib/board-view.js';
import { CliText, SameAs } from './bits.js';
import {
  CheckIcon,
  CrossingIcon,
  PersonIcon,
  PlusIcon,
  QuietIcon,
  RequestIcon,
  ReviewIcon,
} from './icons.js';
import { ActionButton } from './TaskActions.js';

/** Opens a task's details, or the new task form (null where you can't add tasks). */
interface Handlers {
  onOpen(taskId: string): void;
  onNewTask: ((lane?: string) => void) | null;
  /** Opens the messages for people who haven't joined. */
  onInvite?: (() => void) | undefined;
}

const ICONS: Record<AttentionKind, () => ReactNode> = {
  clash: CrossingIcon,
  crossing: CrossingIcon,
  quiet: QuietIcon,
  decide: RequestIcon,
  review: ReviewIcon,
  missing: QuietIcon,
  'not-joined': PersonIcon,
  'empty-lane': PlusIcon,
  stray: CrossingIcon,
};

export function AttentionList({
  items,
  title = 'Needs attention',
  calm = 'Nothing needs attention right now.',
  onOpen,
  onNewTask,
  onInvite,
}: Handlers & {
  items: AttentionItem[];
  title?: string;
  /** What to say when the list is empty: that's worth knowing too. */
  calm?: string;
}) {
  const id = useId();
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? items : items.slice(0, ATTENTION_SHOWN);
  return (
    <section className="attention" aria-labelledby={id}>
      <h2 id={id} className="now-title">
        {title}
        {items.length > 0 && <span className="title-count">{items.length}</span>}
      </h2>
      {items.length === 0 ? (
        <p className="attention-calm">
          <CheckIcon /> {calm}
        </p>
      ) : (
        <ul className="attention-list">
          {shown.map((item) => {
            const Icon = ICONS[item.kind];
            return (
              <li key={`${item.kind}:${item.text}`} className={`attention-item tone-${item.tone}`}>
                <span className="attention-icon" aria-hidden="true">
                  <Icon />
                </span>
                <div className="attention-words">
                  <p className="attention-text">
                    <CliText text={item.text} />
                  </p>
                  <p className="attention-who">{item.who}</p>
                </div>
                <AttentionAction
                  item={item}
                  onOpen={onOpen}
                  onNewTask={onNewTask}
                  onInvite={onInvite}
                />
              </li>
            );
          })}
        </ul>
      )}
      {items.length > shown.length && (
        <button type="button" className="link" onClick={() => setShowAll(true)}>
          Show {items.length - shown.length} more
        </button>
      )}
    </section>
  );
}

function AttentionAction({
  item,
  onOpen,
  onNewTask,
  onInvite,
}: Handlers & { item: AttentionItem }) {
  const { action } = item;
  if (action === null) {
    return null;
  }
  switch (action.kind) {
    case 'open-task':
      return (
        <button type="button" className="button" onClick={() => onOpen(action.taskId)}>
          {action.label}
        </button>
      );
    case 'link':
      return (
        <a className="button" href={action.href}>
          {action.label}
        </a>
      );
    case 'new-task':
      return (
        onNewTask && (
          <button type="button" className="button" onClick={() => onNewTask(action.lane)}>
            {action.label}
          </button>
        )
      );
    case 'invite':
      return (
        onInvite && (
          <button type="button" className="button" onClick={onInvite}>
            {action.label}
          </button>
        )
      );
  }
}

/** Your next step: one sentence, how, and the button that does it. */
export function NextStepCard({
  snapshot,
  step,
  first = 0,
  onOpen,
  onNewTask,
}: Handlers & {
  snapshot: Snapshot;
  step: NextStep;
  /** How many items above need you first: the step comes after them. */
  first?: number;
}) {
  const id = useId();
  return (
    <section className="next-step" aria-labelledby={id}>
      <h2 id={id} className="now-title">
        Your next step
      </h2>
      {first > 0 && (
        <p className="next-first">
          After the {count(first, 'item')} above that {first === 1 ? 'needs' : 'need'} you:
        </p>
      )}
      <p className="next-text">{step.text}</p>
      <p className="next-detail">
        <CliText text={step.detail} />
      </p>
      <NextAction snapshot={snapshot} step={step} onOpen={onOpen} onNewTask={onNewTask} />
    </section>
  );
}

function NextAction({
  snapshot,
  step,
  onOpen,
  onNewTask,
}: Handlers & { snapshot: Snapshot; step: NextStep }) {
  const { task } = step;
  const run = (request: ActionRequest, label: string) => (
    <div className="next-action">
      <ActionButton request={request} label={label} primary />
      <SameAs command={sameAs(snapshot.command, request)} />
    </div>
  );
  switch (step.kind) {
    case 'start':
      return task && run({ kind: 'start', taskId: task.id }, `Start ${task.id}`);
    case 'switch':
      return task && run({ kind: 'start', taskId: task.id }, 'Switch to your branch');
    case 'done':
      // With requirements to answer first, the button opens them.
      return (
        task &&
        (unanswered(task) ? (
          <div className="next-action">
            <button type="button" className="button button-primary" onClick={() => onOpen(task.id)}>
              Share it
            </button>
          </div>
        ) : (
          run({ kind: 'done', taskId: task.id, body: { answers: [] } }, 'Share it')
        ))
      );
    case 'review':
      return (
        task && (
          <div className="next-action">
            <button type="button" className="button" onClick={() => onOpen(task.id)}>
              Open task
            </button>
          </div>
        )
      );
    case 'add-task':
      return (
        onNewTask && (
          <div className="next-action">
            <button type="button" className="button button-primary" onClick={() => onNewTask()}>
              Add a task
            </button>
          </div>
        )
      );
    case 'own':
      return (
        <a className="button button-primary" href="#/work">
          Add it on My work
        </a>
      );
    case 'ask':
      return null;
  }
}
