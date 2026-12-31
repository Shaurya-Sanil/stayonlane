// What you can do with a task, at the top of its details: Start (or switch
// back to it), Share it, and for leaders, Assign. A button only shows when its
// command would work (src/web/lib/actions.ts).

import { useState } from 'react';
import type { Snapshot, SnapshotTask } from '../../core/snapshot-types.js';
import {
  assignNeedsForce,
  canAssign,
  canFinish,
  isRunning,
  sameAs,
  startKind,
  type ActionRequest,
} from '../lib/actions.js';
import { memberBranch } from '../../core/branches.js';
import { memberName } from '../lib/board-view.js';
import { useActions } from './Actions.js';
import { PathCode, SameAs } from './bits.js';

interface Props {
  snapshot: Snapshot;
  task: SnapshotTask;
}

export function TaskActions({ snapshot, task }: Props) {
  const start = startKind(snapshot, task);
  const finish = canFinish(snapshot, task);
  const assign = canAssign(snapshot, task);
  if (start === null && !finish && !assign) {
    return null;
  }
  return (
    <section className="panel-section task-actions" aria-label="Actions">
      {start !== null && <StartAction snapshot={snapshot} task={task} kind={start} />}
      {finish && <DoneAction snapshot={snapshot} task={task} />}
      {/* The key starts the form fresh for each task, and when its owner changes. */}
      {assign && <AssignAction key={`${task.id}:${task.owner}`} snapshot={snapshot} task={task} />}
    </section>
  );
}

function StartAction({ snapshot, task, kind }: Props & { kind: 'start' | 'switch' }) {
  const request: ActionRequest = { kind: 'start', taskId: task.id };
  const branch = memberBranch(snapshot.me?.id ?? '');
  return (
    <div className="action">
      <p>
        {kind === 'start'
          ? 'Claims it for you, on your own branch'
          : 'Switches this folder to your own branch'}{' '}
        <PathCode path={branch} />, with everyone&apos;s latest work in it. Uncommitted changes come
        along.
      </p>
      <ActionButton
        request={request}
        label={kind === 'start' ? `Start ${task.id}` : 'Switch to your branch'}
        primary
      />
      <SameAs command={sameAs(snapshot.command, request)} />
    </div>
  );
}

/** Share it: every requirement gets an answer first, so "done" means something. */
function DoneAction({ snapshot, task }: Props) {
  const [answers, setAnswers] = useState(() =>
    task.requirements.map(({ answer }) => ({
      met: answer?.met ?? false,
      text: answer?.text ?? '',
    })),
  );
  const change = (index: number, answer: { met?: boolean; text?: string }) =>
    setAnswers(answers.map((old, i) => (i === index ? { ...old, ...answer } : old)));
  const request: ActionRequest = { kind: 'done', taskId: task.id, body: { answers } };
  const unsaid = answers.some(({ met, text }) => !met && text.trim() === '');
  return (
    <div className="action">
      <p>
        {task.requirements.length > 0 && 'Tick what works. '}
        {snapshot.autoMerge
          ? 'GitHub checks your work and puts it on main for everyone.'
          : 'Pushes your work and gives you the pull request.'}{' '}
        Commit everything first.
      </p>
      {task.requirements.map(({ text }, i) => (
        <div key={text} className="requirement-answer">
          <label className="check">
            <input
              type="checkbox"
              checked={answers[i]?.met ?? false}
              onChange={(event) => change(i, { met: event.target.checked })}
            />
            {text}
          </label>
          {answers[i]?.met !== true && (
            <input
              type="text"
              aria-label={`What's missing: ${text}`}
              placeholder="Not ticked? Say what's missing."
              value={answers[i]?.text ?? ''}
              onChange={(event) => change(i, { text: event.target.value })}
            />
          )}
        </div>
      ))}
      <ActionButton request={request} label="Share it" primary disabled={unsaid} />
      <SameAs command={sameAs(snapshot.command, request)} />
    </div>
  );
}

function AssignAction({ snapshot, task }: Props) {
  const [member, setMember] = useState(task.owner ?? '');
  const [force, setForce] = useState(false);
  const needsForce = member !== '' && assignNeedsForce(task, member);
  const request: ActionRequest = {
    kind: 'assign',
    taskId: task.id,
    body: { member, ...(needsForce && force && { force: true }) },
  };
  const unchanged = member === '' || member === task.owner;

  return (
    <div className="action">
      <label className="assign">
        <span>Assign to</span>
        <select value={member} onChange={(event) => setMember(event.target.value)}>
          {task.owner === null && <option value="">Choose a member</option>}
          {snapshot.members.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
        <ActionButton
          request={request}
          label="Assign"
          disabled={unchanged || (needsForce && !force)}
        />
      </label>
      {needsForce && task.owner !== null && (
        <label className="check">
          <input
            type="checkbox"
            checked={force}
            onChange={(event) => setForce(event.target.checked)}
          />
          {memberName(snapshot, task.owner)} has already started it. Reassign anyway (talk to them
          first).
        </label>
      )}
      {!unchanged && <SameAs command={sameAs(snapshot.command, request)} />}
    </div>
  );
}

/** A button that runs one action, and says "Working..." while it runs. */
export function ActionButton({
  request,
  label,
  primary = false,
  disabled = false,
}: {
  request: ActionRequest;
  label: string;
  primary?: boolean;
  disabled?: boolean;
}) {
  const { run, running } = useActions();
  return (
    <button
      type="button"
      className={primary ? 'button button-primary' : 'button'}
      disabled={disabled || running !== null}
      onClick={() => void run(request)}
    >
      {isRunning(running, request) ? 'Working...' : label}
    </button>
  );
}
