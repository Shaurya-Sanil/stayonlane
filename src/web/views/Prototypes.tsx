// "Prototypes" (docs/SPEC.md section 16.7): each round's prototypes side by
// side, live. Each person's AI made their own part in their own style; the
// leader looks at them together and picks the direction every AI follows.
//
// A prototype is a teammate's own code, so it runs in a sandboxed frame:
// its scripts work, but it can't reach this page or its buttons. `ui` also
// sends it with a sandbox header, so that holds when it's opened on its own.

import { useState } from 'react';
import type { Snapshot, SnapshotPrototype, SnapshotRound } from '../../core/snapshot-types.js';
import { canPick, canStartRound } from '../lib/actions.js';
import { emptyPreview, frameTitle, pickHint, taskStateOf } from '../lib/prototypes.js';
import { useActions } from '../components/Actions.js';
import { Command, LaneChip, PathCode, Person, SameAs, StateBadge } from '../components/bits.js';
import { PickDialog, StartRoundDialog } from '../components/PrototypeForms.js';

type Open = { dialog: 'start' } | { dialog: 'pick'; round: SnapshotRound; member: string } | null;

export function Prototypes({ snapshot }: { snapshot: Snapshot }) {
  const [open, setOpen] = useState<Open>(null);
  const { running } = useActions();
  const close = () => setOpen(null);
  const rounds = snapshot.prototypes;
  const startCommand = `${snapshot.command} prototype new "<title>" --brief "<what to try>"`;

  return (
    <div className="prototypes-page">
      {open?.dialog === 'start' && <StartRoundDialog snapshot={snapshot} onClose={close} />}
      {open?.dialog === 'pick' && (
        <PickDialog snapshot={snapshot} round={open.round} member={open.member} onClose={close} />
      )}
      <header className="page-header section-head">
        <div>
          <h1>
            Prototypes
            {rounds.length > 0 && <span className="title-count">{rounds.length}</span>}
          </h1>
          <p className="muted">
            Each person&apos;s AI prototypes their own part, in their own style. Look at them side
            by side, then pick the direction every AI follows.
          </p>
        </div>
        {/* With no rounds yet, the button sits in the explanation below instead. */}
        {canStartRound(snapshot) && rounds.length > 0 && (
          <button
            type="button"
            className="button"
            disabled={running !== null}
            onClick={() => setOpen({ dialog: 'start' })}
          >
            Start a round
          </button>
        )}
      </header>

      {rounds.length === 0 ? (
        <div className="card-section prototypes-empty">
          <h2>Try directions before you build</h2>
          <p>
            In a prototype round, everyone gets a task to make a quick page of their part: a menu,
            an order screen, what an API returns. Each one is built only in its owner&apos;s folder,
            with made-up data, so nothing real breaks.
          </p>
          <p>
            Once they&apos;re merged, they show here, live. A leader picks one, and from then on
            every teammate&apos;s brief says to follow it.
          </p>
          {canStartRound(snapshot) ? (
            <div className="next-action">
              <button
                type="button"
                className="button button-primary"
                disabled={running !== null}
                onClick={() => setOpen({ dialog: 'start' })}
              >
                Start a round
              </button>
              <SameAs command={startCommand} />
            </div>
          ) : (
            <>
              <p className="muted">A leader starts a round:</p>
              <Command>{startCommand}</Command>
            </>
          )}
        </div>
      ) : (
        rounds.map((round) => (
          <Round
            key={round.slug}
            snapshot={snapshot}
            round={round}
            onPick={(member) => setOpen({ dialog: 'pick', round, member })}
          />
        ))
      )}
    </div>
  );
}

function Round({
  snapshot,
  round,
  onPick,
}: {
  snapshot: Snapshot;
  round: SnapshotRound;
  onPick(member: string): void;
}) {
  const hint = pickHint(snapshot, round);
  return (
    <section className="round" aria-labelledby={`round-${round.slug}`}>
      <header className="round-head">
        <h2 id={`round-${round.slug}`}>{round.title}</h2>
        {round.brief !== '' && <p className="round-brief">{round.brief}</p>}
        {hint !== null && <p className="muted small">{hint}</p>}
      </header>
      <ul className="prototype-grid">
        {round.prototypes.map((prototype) => (
          <PrototypeCard
            key={prototype.member}
            snapshot={snapshot}
            round={round}
            prototype={prototype}
            onPick={() => onPick(prototype.member)}
          />
        ))}
      </ul>
    </section>
  );
}

function PrototypeCard({
  snapshot,
  round,
  prototype,
  onPick,
}: {
  snapshot: Snapshot;
  round: SnapshotRound;
  prototype: SnapshotPrototype;
  onPick(): void;
}) {
  const { running } = useActions();
  const picked = round.picked === prototype.member;
  const state = taskStateOf(prototype.state);
  const lanes = snapshot.members.find((member) => member.id === prototype.member)?.lanes ?? [];

  return (
    <li className={picked ? 'prototype-card prototype-picked' : 'prototype-card'}>
      <div className="prototype-frame">
        {prototype.page === null ? (
          <p className="prototype-none">{emptyPreview(snapshot, prototype)}</p>
        ) : (
          // allow-scripts only, no allow-same-origin: the prototype runs, but
          // as if it came from nowhere, so it can't read this page.
          <iframe
            src={prototype.page}
            title={frameTitle(snapshot, round, prototype.member)}
            sandbox="allow-scripts"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        )}
      </div>
      <div className="prototype-body">
        {picked && (
          <p className="direction-label">
            <span className="direction-badge">The team&apos;s direction</span>
            {round.why !== null && <span className="direction-why">Why: {round.why}</span>}
          </p>
        )}
        <div className="prototype-who">
          <Person snapshot={snapshot} id={prototype.member} />
          {lanes.map((lane) => (
            <LaneChip key={lane} snapshot={snapshot} lane={lane} />
          ))}
        </div>
        <p className="prototype-state">
          {state === null ? (
            <span className="muted small">No task</span>
          ) : (
            <StateBadge state={state} />
          )}
          {prototype.taskId !== null && <code className="inbox-id">{prototype.taskId}</code>}
        </p>
        {prototype.shownFrom === 'branch' && (
          <p className="muted small">
            Shown from its branch: it isn&apos;t merged yet, so it can&apos;t be picked yet.
          </p>
        )}
        {prototype.note !== null && <p className="prototype-note">{prototype.note}</p>}
        <div className="prototype-actions">
          {prototype.page !== null && (
            <a href={prototype.page} target="_blank" rel="noopener noreferrer">
              Open full size
            </a>
          )}
          {canPick(snapshot, round, prototype) && (
            <button type="button" className="button" disabled={running !== null} onClick={onPick}>
              {round.picked === null ? 'Pick this direction' : 'Pick this one instead'}
            </button>
          )}
        </div>
        {picked && (
          <p className="muted small">
            Every teammate&apos;s brief says to follow <PathCode path={`${prototype.folder}/`} />.
          </p>
        )}
      </div>
    </li>
  );
}
