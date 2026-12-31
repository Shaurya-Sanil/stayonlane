// The first 10 minutes of a team (docs/SPEC.md sections 6.4 and 12.2):
// - "Getting your group going": the setup checklist, each step saying who
//   the group waits for (the steps come from lib/setup.ts);
// - the invite, the message to send the group, with a Copy button;
// - "Which one are you?": joining from the page, for someone whose git email
//   isn't linked yet.

import { useId, useState } from 'react';
import type { Snapshot, SnapshotInvite } from '../../core/snapshot-types.js';
import { isLeader, type ActionRequest } from '../lib/actions.js';
import { capitalize, count, initials } from '../lib/board-view.js';
import { setupSteps, type SetupStep } from '../lib/setup.js';
import { CliText, CopyButton, SameAs } from './bits.js';
import { Dialog } from './Dialog.js';
import { CheckIcon } from './icons.js';
import { ActionButton } from './TaskActions.js';

export function SetupCard({ snapshot }: { snapshot: Snapshot }) {
  const id = useId();
  const [inviting, setInviting] = useState(false);
  const steps = setupSteps(snapshot);
  const done = steps.filter((step) => step.done).length;
  // The first step not done is where the group is now: it stands out.
  const current = steps.find((step) => !step.done)?.kind;
  return (
    <section className="setup" aria-labelledby={id}>
      {inviting && <InviteDialog snapshot={snapshot} onClose={() => setInviting(false)} />}
      <h2 id={id} className="now-title">
        Getting your group going
        <span className="setup-count">
          {done} of {count(steps.length, 'step')} done
        </span>
      </h2>
      <ol className="setup-steps">
        {steps.map((step, index) => (
          <li
            key={step.kind}
            className={`setup-step${step.done ? ' is-done' : ''}${step.kind === current ? ' is-current' : ''}`}
          >
            <span className="setup-mark" aria-hidden="true">
              {step.done ? <CheckIcon /> : index + 1}
            </span>
            <div className="setup-words">
              <p className="setup-title">
                {step.title}
                {step.done && <span className="visually-hidden"> (done)</span>}
              </p>
              {step.detail !== null && (
                <p className="setup-detail">
                  <CliText text={step.detail} />
                </p>
              )}
            </div>
            <StepAction step={step} onSeeInvite={() => setInviting(true)} />
          </li>
        ))}
      </ol>
    </section>
  );
}

function StepAction({ step, onSeeInvite }: { step: SetupStep; onSeeInvite(): void }) {
  const { action } = step;
  if (action === null) {
    return null;
  }
  if (action.kind === 'copy') {
    return (
      <div className="setup-action">
        <CopyButton text={action.text} label={action.label} />
      </div>
    );
  }
  return (
    <div className="setup-action">
      <button type="button" className="button button-primary" onClick={onSeeInvite}>
        {action.label}
      </button>
    </div>
  );
}

/** Each person's own message, as `invite` prints it, and (on GitHub) where to give access. */
export function InviteDialog({ snapshot, onClose }: { snapshot: Snapshot; onClose(): void }) {
  const invite = snapshot.invite;
  if (invite === null) {
    return null;
  }
  return (
    <Dialog title="Invite your group" onClose={onClose}>
      <div className="form">
        <InviteBody snapshot={snapshot} invite={invite} />
        <div className="form-buttons">
          <button type="button" className="button button-quiet" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function InviteBody({ snapshot, invite }: { snapshot: Snapshot; invite: SnapshotInvite }) {
  if (invite.blocked !== null) {
    return (
      <>
        <p>{capitalize(invite.blocked.message)}</p>
        {isLeader(snapshot) && (
          <p className="muted">Your AI does the next step: send it &quot;go on&quot;.</p>
        )}
      </>
    );
  }
  if (invite.people.length === 0) {
    return <p>Everyone has joined. To invite someone new, add them on the Team page first.</p>;
  }
  return (
    <>
      {invite.accessUrl !== null && isLeader(snapshot) && (
        <p>
          First give each of them access on GitHub (&quot;Add people&quot;):{' '}
          <a href={invite.accessUrl} target="_blank" rel="noreferrer">
            open GitHub's access page
          </a>
          .
        </p>
      )}
      <p>
        Then send each person their own message. It says what they build and has the prompt for
        their AI.
      </p>
      {invite.people.map((person) => (
        <section key={person.id} className="invite-person">
          <div className="section-head">
            <h3>
              {person.name}
              {person.github !== null && <span className="muted small"> @{person.github}</span>}
            </h3>
            <CopyButton
              text={person.message}
              label={`Copy the message for ${person.name}`}
              className="button button-primary"
            />
          </div>
          <pre className="invite-message">{person.message}</pre>
        </section>
      ))}
      {invite.withoutWork.length > 0 && (
        <p className="muted">Not yet: {invite.withoutWork.join(', ')} (no work for them so far).</p>
      )}
      <SameAs command={`${snapshot.command} invite`} />
    </>
  );
}

/**
 * Joining from the page, for someone whose git email isn't linked to a member
 * yet: the same as `join`. People who haven't joined come first, since one of
 * them is most likely you.
 */
export function JoinPanel({ snapshot }: { snapshot: Snapshot }) {
  const id = useId();
  const [name, setName] = useState('');
  const members = [...snapshot.members].sort((a, b) => Number(a.joined) - Number(b.joined));
  const addMe: ActionRequest = { kind: 'join', body: { name } };
  return (
    <section className="join-panel" aria-labelledby={id}>
      <h2 id={id}>Which one are you?</h2>
      <p>
        Pick yourself once. It links this computer's git email to you, so the board can show what's
        yours and your commits count as yours.
      </p>
      <ul className="join-people">
        {members.map((member) => (
          <li key={member.id}>
            <span className="person">
              <span className="avatar" aria-hidden="true">
                {initials(member.name)}
              </span>
              <span>
                <span className="join-name">{member.name}</span>
                <span className="join-meta">
                  {member.lanes.length > 0 ? `owns ${member.lanes.join(', ')}` : 'no lane yet'}
                  {member.joined && ' · already joined'}
                </span>
              </span>
            </span>
            <ActionButton
              request={{ kind: 'join', body: { member: member.id } }}
              label="This is me"
              primary={!member.joined}
            />
          </li>
        ))}
      </ul>
      <form
        className="join-new"
        onSubmit={(event) => {
          // The button below does the work; Enter in the field shouldn't reload the page.
          event.preventDefault();
        }}
      >
        <label className="field">
          <span className="field-label">Not on the list? Your name</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
          />
        </label>
        <ActionButton request={addMe} label="Add me" disabled={name.trim() === ''} />
      </form>
      <SameAs command={`${snapshot.command} join`} />
    </section>
  );
}
