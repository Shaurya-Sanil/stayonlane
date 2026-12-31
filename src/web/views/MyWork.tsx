// "My work": your `brief` as a page (docs/SPEC.md section 12.2). The same
// data your AI gets from `stayonlane brief`, laid out for people: first what
// needs you, then your next step as a button, then the details.

import { useState } from 'react';
import type { BriefData, Snapshot } from '../../core/snapshot-types.js';
import { formatAge } from '../../core/staleness.js';
import { isLeader } from '../lib/actions.js';
import { attention } from '../lib/attention.js';
import { nextStep } from '../lib/next-step.js';
import { inSetup, stepToShow } from '../lib/setup.js';
import { AttentionList, NextStepCard } from '../components/Attention.js';
import { InviteDialog, SetupCard } from '../components/Setup.js';
import {
  Command,
  LaneChip,
  LastCommit,
  PathCode,
  StateBadge,
  TaskLink,
} from '../components/bits.js';
import { AddYourOwn } from '../components/AddYourOwn.js';
import { NewTaskDialog } from '../components/Forms.js';

interface Props {
  snapshot: Snapshot;
  onOpen(taskId: string): void;
}

export function MyWork({ snapshot, onOpen }: Props) {
  const { brief } = snapshot;
  // The new task form, from "Add a task" (in a lane, or any).
  const [creating, setCreating] = useState<{ lane?: string } | null>(null);
  const [inviting, setInviting] = useState(false);
  if (brief === null) {
    return (
      <div className="empty-state">
        <h1>You haven't joined yet</h1>
        <p>Link your git email to your member file once, in the terminal:</p>
        <Command>{`${snapshot.command} join`}</Command>
      </div>
    );
  }

  const mine = attention(snapshot).filter((item) => item.mine);
  const step = stepToShow(snapshot, nextStep(snapshot));
  const newTask = isLeader(snapshot) ? (lane?: string) => setCreating({ lane }) : null;
  return (
    <div className="work">
      {inviting && <InviteDialog snapshot={snapshot} onClose={() => setInviting(false)} />}
      {creating && (
        <NewTaskDialog snapshot={snapshot} lane={creating.lane} onClose={() => setCreating(null)} />
      )}
      <div className="work-main">
        <header className="page-header">
          <h1>Hi, {brief.me.name}</h1>
          <p className="muted">
            {brief.lanes.length > 0 ? 'Your lanes: ' : 'You have no lanes yet.'}
            {brief.lanes.map((lane) => (
              <LaneChip key={lane} snapshot={snapshot} lane={lane} />
            ))}
            {brief.branch && (
              <>
                {' '}
                &middot; on branch <PathCode path={brief.branch} />
              </>
            )}
          </p>
        </header>

        {inSetup(snapshot) && <SetupCard snapshot={snapshot} />}
        <AttentionList
          items={mine}
          title="Needs you"
          calm="Nothing needs you right now."
          onOpen={onOpen}
          onNewTask={newTask}
          onInvite={() => setInviting(true)}
        />
        {/* "Add something of your own" has its own card below. */}
        {step && step.kind !== 'own' && (
          <NextStepCard
            snapshot={snapshot}
            step={step}
            first={mine.length}
            onOpen={onOpen}
            onNewTask={newTask}
          />
        )}

        {brief.lanes.length > 0 && <AddYourOwn brief={brief} />}
        <CurrentTask brief={brief} onOpen={onOpen} />

        <section className="card-section">
          <h2>News from your team</h2>
          {snapshot.news.length > 0 ? (
            <ul className="plain-list">
              {snapshot.news.map(({ at, text }) => (
                <li key={`${at} ${text}`}>
                  {text} <span className="muted small">{formatAge(new Date(at), new Date())}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Nothing yet. When a teammate starts, finishes or pushes something, it shows up here by
              itself.
            </p>
          )}
        </section>
      </div>

      <aside className="work-side">
        <section className="card-section">
          <h2>Teammates</h2>
          {brief.teammates.length > 0 ? (
            <ul className="plain-list">
              {brief.teammates.map(({ name, task }) => {
                // The full task, for how recently it moved.
                const full = snapshot.tasks.find((candidate) => candidate.id === task.id);
                return (
                  <li key={task.id}>
                    <span className="muted">{name}</span>
                    <TaskLink task={task} onOpen={onOpen} />
                    {full && <LastCommit task={full} hint={`check in with ${name}`} />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted">Nobody else has a task in progress.</p>
          )}
        </section>

        <section className="card-section">
          <h2>Your files</h2>
          {brief.files.length > 0 ? (
            <ul className="plain-list">
              {brief.files.map((file) => (
                <li key={file}>
                  <PathCode path={file} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No lane paths yet.</p>
          )}
          {brief.shared.length > 0 && (
            <>
              <h3>Shared with everyone</h3>
              <p className="muted small">
                Smallest possible edit, and add "shared: &lt;file&gt;" to the commit message.
              </p>
              <ul className="plain-list">
                {brief.shared.map((file) => (
                  <li key={file}>
                    <PathCode path={file} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card-section">
          <h2>Rules</h2>
          <p>
            <PathCode path={brief.rules.file} />
            {brief.rules.sections.length > 0
              ? `: read the sections ${brief.rules.sections.join(', ')}.`
              : ': read the sections for your change.'}
          </p>
          {brief.laneNotes.map((note) => (
            <p key={note}>
              Lane notes: <PathCode path={note} />
            </p>
          ))}
          {brief.checks !== null && (
            <p>
              Checks ({brief.checks.size}): {brief.checks.text}
            </p>
          )}
        </section>

        <p className="muted small">
          Your AI gets this same page as text from <Command>{`${snapshot.command} brief`}</Command>
        </p>
      </aside>
    </div>
  );
}

function CurrentTask({ brief, onOpen }: { brief: BriefData; onOpen(taskId: string): void }) {
  const task = brief.current;
  if (task === null) {
    const list = brief.yourTasks.length > 0 ? brief.yourTasks : brief.freeTasks;
    return (
      <section className="card-section">
        <h2>{brief.yourTasks.length > 0 ? 'Your tasks' : 'Free tasks in your lanes'}</h2>
        {list.length > 0 ? (
          <ul className="plain-list">
            {list.map((item) => (
              <li key={item.id}>
                <TaskLink task={item} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing for you right now.</p>
        )}
      </section>
    );
  }

  const { acceptance } = task;
  return (
    <section className="card-section current-task">
      <div className="current-top">
        <span className="task-id">{task.id}</span>
        <StateBadge state={task.state} />
        <button type="button" className="link" onClick={() => onOpen(task.id)}>
          Details
        </button>
      </div>
      <h2 className="current-title">{task.title}</h2>
      {task.goal && <p>{task.goal}</p>}
      {acceptance.length > 0 && (
        <>
          <h3>Done when</h3>
          <ul className="checklist">
            {acceptance.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {brief.yourTasks.length > 0 && (
        <>
          <h3>Also started</h3>
          <ul className="plain-list">
            {brief.yourTasks.map((other) => (
              <li key={other.id}>
                <TaskLink task={other} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </>
      )}
      {task.dependsOn.length > 0 && (
        <>
          <h3>Depends on</h3>
          <ul className="plain-list">
            {task.dependsOn.map((dependency) => (
              <li key={dependency.id}>
                <TaskLink task={dependency} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </>
      )}
      {brief.contracts.length > 0 && (
        <>
          <h3>Contracts</h3>
          <ul className="plain-list">
            {brief.contracts.map((contract) => (
              <li key={contract.name}>
                <PathCode path={contract.file} />
                {contract.summary && <span className="muted"> {contract.summary}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
