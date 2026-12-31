// The plan, waiting for the leader's OK (docs/SPEC.md section 19.2). It comes
// first on every page, because the whole group waits for it. It says who
// builds what in plain words; pressing "Looks good" does what `plan apply` does.

import { useId, useState } from 'react';
import type { Snapshot, SnapshotPlan } from '../../core/snapshot-types.js';
import { folderWords } from '../lib/plan-review.js';
import { initials } from '../lib/board-view.js';
import { useActions } from './Actions.js';
import { ActionButton } from './TaskActions.js';

export function PlanReview({ snapshot, plan }: { snapshot: Snapshot; plan: SnapshotPlan }) {
  const id = useId();
  // Your own part first: that's what you check first.
  const mine = (person: { id: string }) => person.id === snapshot.me?.id;
  const people = [...plan.people].sort((a, b) => Number(mine(b)) - Number(mine(a)));
  if (!plan.ready || plan.note !== null) {
    return (
      <section className="plan-review" aria-labelledby={id}>
        <h2 id={id}>
          {plan.note === null ? 'Your AI is planning the work' : 'Your AI is changing the plan'}
        </h2>
        {plan.note !== null && <p>You asked: &quot;{plan.note}&quot;</p>}
        <p className="muted">
          The plan shows up here by itself when it&apos;s ready.
          {plan.note !== null &&
            ' If your AI isn\'t working right now, send it any message, like "go on".'}
        </p>
      </section>
    );
  }
  return (
    <section className="plan-review" aria-labelledby={id}>
      <h2 id={id}>Does this split look good?</h2>
      <p className="plan-idea">{plan.idea}</p>
      <ul className="plan-people">
        {people.map((person) => (
          <li key={person.id} className="plan-person">
            <h3>
              <span className="avatar" aria-hidden="true">
                {initials(person.name)}
              </span>
              {person.name}
              {mine(person) && <span className="muted"> (you)</span>}
            </h3>
            <PersonPlan person={person} />
          </li>
        ))}
      </ul>
      {plan.warnings.length > 0 && (
        <ul className="notice notice-warning plain-list">
          {plan.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      <PlanAnswer plan={plan} />
    </section>
  );
}

function PersonPlan({ person }: { person: SnapshotPlan['people'][number] }) {
  return (
    <>
      {person.parts.map((part) => (
        <p key={part.lane}>
          Owns <strong>{part.lane}</strong>{' '}
          <span className="muted small">{folderWords(part.paths)}</span>
          {part.notes !== null && <span className="plan-notes small">Rule: {part.notes}</span>}
        </p>
      ))}
      {person.tasks.length > 0 && (
        <ol className="plan-tasks">
          {person.tasks.map((task) => (
            <li key={task.title}>
              {task.title}
              {task.goal !== null && <span className="muted small plan-goal">{task.goal}</span>}
            </li>
          ))}
        </ol>
      )}
      {person.fits.map((fit) => (
        <p key={fit} className="muted small">
          {fit}
        </p>
      ))}
    </>
  );
}

function PlanAnswer({ plan }: { plan: SnapshotPlan }) {
  const [changing, setChanging] = useState(false);
  const [text, setText] = useState('');
  const { run, running } = useActions();
  if (!changing) {
    return (
      <div className="plan-answer">
        <ActionButton
          request={{ kind: 'approve-plan', body: { key: plan.key } }}
          label="Looks good"
          primary
        />
        <button type="button" className="button" onClick={() => setChanging(true)}>
          Change something
        </button>
        <p className="muted small">
          After &quot;Looks good&quot; your AI builds the starting code. Then you get a message to
          send each person.
        </p>
      </div>
    );
  }
  return (
    <form
      className="plan-change"
      onSubmit={(event) => {
        event.preventDefault();
        void run({ kind: 'change-plan', body: { text } });
      }}
    >
      <label className="field">
        <span className="field-label">What should change?</span>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Give Riya the dashboard, and I'll do the home page"
          rows={3}
          autoFocus
        />
      </label>
      <div className="form-buttons">
        <button type="button" className="button button-quiet" onClick={() => setChanging(false)}>
          Back
        </button>
        <button
          type="submit"
          className="button button-primary"
          disabled={text.trim() === '' || running !== null}
        >
          {running?.kind === 'change-plan' ? 'Sending...' : 'Send to my AI'}
        </button>
      </div>
    </form>
  );
}
