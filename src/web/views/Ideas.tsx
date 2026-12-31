// "Ideas" (docs/SPEC.md sections 14.7 and 21): everything people asked for that
// isn't answered yet. New ones also pop up for whoever decides, above every
// page (components/Questions.tsx); the ones you're still talking about wait here.

import { useState } from 'react';
import type { Snapshot, SnapshotInboxItem } from '../../core/snapshot-types.js';
import { canPropose } from '../lib/actions.js';
import { decidersOf } from '../lib/attention.js';
import { memberName, nameList } from '../lib/board-view.js';
import { useActions } from '../components/Actions.js';
import { Command, LaneChip, Person } from '../components/bits.js';
import { AcceptDialog, ProposeDialog, WithdrawDialog } from '../components/InboxForms.js';
import { AnswerButtons } from '../components/Questions.js';
import { popUps, talkLine } from '../lib/questions.js';

export function Ideas({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="report">
      <Inbox snapshot={snapshot} />
    </div>
  );
}

type Open =
  { dialog: 'propose' } | { dialog: 'accept' | 'withdraw'; item: SnapshotInboxItem } | null;

function Inbox({ snapshot }: { snapshot: Snapshot }) {
  const [open, setOpen] = useState<Open>(null);
  const { running } = useActions();
  const close = () => setOpen(null);
  // The ones that pop up for you are above this page already.
  const popUp = popUps(snapshot);
  const items = snapshot.inbox.filter((item) => !popUp.includes(item));

  return (
    <section aria-labelledby="inbox-title">
      {open?.dialog === 'propose' && <ProposeDialog snapshot={snapshot} onClose={close} />}
      {open?.dialog === 'accept' && (
        <AcceptDialog snapshot={snapshot} item={open.item} onClose={close} />
      )}
      {open?.dialog === 'withdraw' && (
        <WithdrawDialog snapshot={snapshot} item={open.item} onClose={close} />
      )}
      <header className="page-header section-head">
        <div>
          <h1 id="inbox-title">
            Ideas and requests
            {items.length > 0 && <span className="title-count">{items.length}</span>}
          </h1>
          <p className="muted">
            Want something new, or a change in someone else's part? Ask here, or tell your AI. The
            person who decides says yes, no or let's talk, and you hear it here and from your AI.
          </p>
        </div>
        {canPropose(snapshot) && (
          <button
            type="button"
            className="button"
            disabled={running !== null}
            onClick={() => setOpen({ dialog: 'propose' })}
          >
            Ask for something
          </button>
        )}
      </header>
      {items.length === 0 ? (
        <div className="card-section">
          <p className="muted">
            {popUp.length > 0
              ? 'Nothing else waits for an answer.'
              : 'Nothing waits for an answer.'}
          </p>
          {!canPropose(snapshot) && <Command>{`${snapshot.command} request "<idea>"`}</Command>}
        </div>
      ) : (
        <ul className="inbox-list">
          {items.map((item) => (
            <li key={item.id} className="inbox-item">
              <p className="inbox-title">{item.title}</p>
              <div className="inbox-meta">
                <span className={`kind-badge kind-${item.kind}`}>
                  {item.kind === 'idea' ? 'Idea' : 'Request'}
                </span>
                {item.lane !== null && <LaneChip snapshot={snapshot} lane={item.lane} />}
                <span className="muted small">from</span>
                <Person snapshot={snapshot} id={item.from} />
              </div>
              {item.details !== '' && <p className="inbox-details">{item.details}</p>}
              {talkLine(snapshot, item) !== null && (
                <p className="inbox-talk">{talkLine(snapshot, item)}</p>
              )}
              {item.canAccept && <AnswerButtons snapshot={snapshot} item={item} />}
              <div className="inbox-actions">
                {item.canAccept && item.lane !== null && (
                  <button
                    type="button"
                    className="button button-quiet"
                    disabled={running !== null}
                    onClick={() => setOpen({ dialog: 'accept', item })}
                  >
                    Yes, but someone else builds it
                  </button>
                )}
                {item.from === snapshot.me?.id && !item.canAccept && (
                  <button
                    type="button"
                    className="button button-quiet"
                    disabled={running !== null}
                    onClick={() => setOpen({ dialog: 'withdraw', item })}
                  >
                    Take it back
                  </button>
                )}
                {!item.canAccept && (
                  <span className="muted small">{deciders(snapshot, item)} decides</span>
                )}
                <code className="inbox-id" title="Its id, for the terminal">
                  {item.id}
                </code>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Shaurya or Riya": who may turn this item into a task. */
function deciders(snapshot: Snapshot, item: SnapshotInboxItem): string {
  const names = decidersOf(snapshot, item).map((id) => memberName(snapshot, id));
  return names.length > 0 ? nameList(names) : 'A leader';
}
