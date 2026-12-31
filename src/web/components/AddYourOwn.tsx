// "Make it yours" on My work (docs/SPEC.md section 20.1): your part is yours,
// so adding to it takes one sentence and nobody's yes. While you're on a task,
// there's not even that: whatever you add goes in with it.

import { useId, useState } from 'react';
import type { BriefData, Snapshot } from '../../core/snapshot-types.js';
import { useActions } from './Actions.js';

export function AddYourOwn({ snapshot, brief }: { snapshot: Snapshot; brief: BriefData }) {
  const id = useId();
  const [what, setWhat] = useState('');
  const [lane, setLane] = useState(brief.lanes[0] ?? '');
  const { run, running } = useActions();
  const { current } = brief;
  // The public site has no "you", so there's nothing to press there.
  if (snapshot.mode !== 'local') {
    return null;
  }
  if (current !== null && current.onItsBranch && current.state === 'in-progress') {
    return (
      <section className="card-section" aria-labelledby={id}>
        <h2 id={id}>Make it yours</h2>
        <p className="muted">
          Want something extra on your part? Edit it by hand or tell your AI. It goes in with{' '}
          {current.title}, and you don&apos;t need to ask anyone.
        </p>
      </section>
    );
  }
  const body = { what, ...(brief.lanes.length > 1 && { lane }) };
  return (
    <section className="card-section" aria-labelledby={id}>
      <h2 id={id}>Make it yours</h2>
      <form
        className="own-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run({ kind: 'start-own', body });
        }}
      >
        <label className="field own-what">
          <span className="field-label">What do you want to add to your part?</span>
          <input
            value={what}
            onChange={(event) => setWhat(event.target.value)}
            placeholder="Photo gallery"
            maxLength={80}
          />
        </label>
        {brief.lanes.length > 1 && (
          <label className="field">
            <span className="field-label">Where</span>
            <select value={lane} onChange={(event) => setLane(event.target.value)}>
              {brief.lanes.map((own) => (
                <option key={own}>{own}</option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" className="button" disabled={what.trim() === '' || running !== null}>
          {running?.kind === 'start-own' ? 'Starting...' : 'Start it'}
        </button>
      </form>
      <p className="muted small">
        Nobody has to say yes. Your team sees on the board that you&apos;re on it.
      </p>
    </section>
  );
}
