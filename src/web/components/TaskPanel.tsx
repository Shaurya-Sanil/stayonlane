// A task's details, in a panel that slides over the board's right side.
// Escape, the close button, or a click outside closes it. While it's open,
// keyboard focus is inside it, and it goes back where it was when it closes.

import { useEffect, useRef } from 'react';
import type { Snapshot, SnapshotTask } from '../../core/snapshot-types.js';
import { LaneChip, PathCode, Person, StateBadge } from './bits.js';
import { CloseIcon } from './icons.js';
import { TaskActions } from './TaskActions.js';

interface Props {
  snapshot: Snapshot;
  task: SnapshotTask;
  onOpen(taskId: string): void;
  onClose(): void;
}

export function TaskPanel({ snapshot, task, onOpen, onClose }: Props) {
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const before = document.activeElement;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (before instanceof HTMLElement) before.focus();
    };
  }, [onClose]);

  return (
    <>
      <div className="panel-backdrop" onClick={onClose} />
      <aside
        className="panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="panel-title"
        tabIndex={-1}
        ref={panel}
      >
        <header className="panel-header">
          <span className="task-id">{task.id}</span>
          <StateBadge state={task.state} />
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <h2 id="panel-title">{task.title}</h2>

        <dl className="facts">
          <dt>Lane</dt>
          <dd>
            <LaneChip snapshot={snapshot} lane={task.lane} />
          </dd>
          <dt>Owner</dt>
          <dd>
            <Person snapshot={snapshot} id={task.owner} />
          </dd>
          <dt>Branch</dt>
          <dd>
            {task.branch ? (
              <PathCode path={task.branch} />
            ) : (
              <span className="muted">none yet</span>
            )}
          </dd>
          <dt>File</dt>
          <dd>
            <PathCode path={task.file} />
          </dd>
        </dl>

        <TaskActions snapshot={snapshot} task={task} />

        <section className="panel-section">
          <h3>Goal</h3>
          {task.goal ? <p>{task.goal}</p> : <p className="muted">No goal written yet.</p>}
        </section>

        <section className="panel-section">
          <h3>Done when</h3>
          {task.requirements.length > 0 ? (
            <ul className="checklist">
              {task.requirements.map(({ text, answer }) => (
                <li key={text}>
                  {text}
                  {answer !== null && (
                    <span className={answer.met ? 'answer' : 'answer answer-missing'}>
                      <strong>{answer.met ? 'Works' : 'Missing'}:</strong> {answer.text}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Not written yet. It goes under "Acceptance:" in the task file.</p>
          )}
        </section>

        {task.dependsOn.length > 0 && (
          <section className="panel-section">
            <h3>Depends on</h3>
            <ul className="links">
              {task.dependsOn.map((id) => {
                const other = snapshot.tasks.find((candidate) => candidate.id === id);
                return (
                  <li key={id}>
                    <button type="button" className="link" onClick={() => onOpen(id)}>
                      {id} {other?.title ?? '(unknown task)'}
                    </button>
                    {other && <StateBadge state={other.state} />}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {task.contracts.length > 0 && (
          <section className="panel-section">
            <h3>Contracts</h3>
            <ul className="links">
              {task.contracts.map((name) => (
                <li key={name}>
                  <code>.team/contracts/{name}.md</code>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </>
  );
}
