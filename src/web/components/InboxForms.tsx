// The forms for asking (docs/SPEC.md sections 14.5 and 21): something new, or
// a change in someone else's part; and the longer ways to answer. Like the
// leader's forms, each shows the command it's the same as.

import { useState } from 'react';
import type { Snapshot, SnapshotInboxItem } from '../../core/snapshot-types.js';
import type { ActionRequest } from '../lib/actions.js';
import { memberName } from '../lib/board-view.js';
import { ActionForm, Field, type FormProps } from './Forms.js';

/** The lanes you own: an idea is for one of them by default. */
function myLanes(snapshot: Snapshot): string[] {
  const me = snapshot.me;
  return me === null ? [] : snapshot.lanes.filter((l) => l.owners.includes(me.id)).map((l) => l.id);
}

export function ProposeDialog({ snapshot, onClose }: FormProps) {
  const mine = myLanes(snapshot);
  const [kind, setKind] = useState<'idea' | 'request'>('idea');
  const [title, setTitle] = useState('');
  // Like the CLI: your lane, if you have exactly one.
  const [lane, setLane] = useState(mine.length === 1 ? (mine[0] ?? '') : '');
  // A request goes to someone else's lane, so it starts on the first of those.
  const otherLanes = snapshot.lanes.filter((option) => !mine.includes(option.id));
  const [askLane, setAskLane] = useState(otherLanes[0]?.id ?? snapshot.lanes[0]?.id ?? '');
  const [details, setDetails] = useState('');

  const request: ActionRequest = {
    kind: 'inbox-add',
    body: {
      kind,
      title,
      ...(kind === 'idea' && lane !== '' && { lane }),
      ...(kind === 'request' && { lane: askLane }),
      ...(details.trim() !== '' && { details }),
    },
  };

  return (
    <ActionForm
      title={kind === 'idea' ? 'Ask for something new' : "Ask for a change in someone's part"}
      submit="Send it"
      snapshot={snapshot}
      request={request}
      note={
        kind === 'idea'
          ? 'It pops up for the leader. If they say yes, you get the task to build it.'
          : 'It pops up for whoever owns that part. Meanwhile, go on with your own.'
      }
      onClose={onClose}
    >
      <fieldset className="field">
        <legend>What is it?</legend>
        <div className="choice-list">
          <label className="check">
            <input
              type="radio"
              name="kind"
              checked={kind === 'idea'}
              onChange={() => setKind('idea')}
            />
            Something new for the project
          </label>
          <label className="check">
            <input
              type="radio"
              name="kind"
              checked={kind === 'request'}
              onChange={() => setKind('request')}
            />
            A change in someone else's part
          </label>
        </div>
      </fieldset>
      {kind === 'request' && (
        <Field label="Whose part" hint="They own these files, so they change them.">
          <select value={askLane} onChange={(event) => setAskLane(event.target.value)} required>
            {snapshot.lanes.map((option) => (
              <option key={option.id} value={option.id}>
                {option.id} ({option.owners.map((id) => memberName(snapshot, id)).join(', ')})
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field
        label={kind === 'idea' ? 'Your idea' : 'What you need'}
        hint="Short, like a task title. The rest goes in the details."
      >
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
          maxLength={80}
          placeholder={kind === 'idea' ? 'Dark mode toggle' : 'Add avatar_url to the user API'}
        />
      </Field>
      {kind === 'idea' && (
        <Field label="Lane" optional hint="Which part of the code it would change.">
          <select value={lane} onChange={(event) => setLane(event.target.value)}>
            <option value="">Not sure yet</option>
            {snapshot.lanes.map((option) => (
              <option key={option.id} value={option.id}>
                {option.id}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Details" optional hint="Why it helps, or what exactly you need.">
        <textarea
          className="prose-input"
          rows={3}
          value={details}
          onChange={(event) => setDetails(event.target.value)}
        />
      </Field>
    </ActionForm>
  );
}

interface ItemProps extends FormProps {
  item: SnapshotInboxItem;
}

export function AcceptDialog({ snapshot, item, onClose }: ItemProps) {
  // Like the CLI: an idea goes to whoever had it; a request stays open.
  const [owner, setOwner] = useState(item.kind === 'idea' ? item.from : '');
  const [lane, setLane] = useState(item.lane ?? snapshot.lanes[0]?.id ?? '');
  const ownerChanged = owner !== (item.kind === 'idea' ? item.from : '');
  const request: ActionRequest = {
    kind: 'accept',
    itemId: item.id,
    body: {
      // Only what differs from the default, so "Same as:" stays short.
      ...(ownerChanged && owner !== '' && { owner }),
      ...(item.lane === null && { lane }),
      ...(item.lane !== null && lane !== item.lane && { lane }),
    },
  };

  return (
    <ActionForm
      title="Yes, make it a task"
      submit="Yes"
      snapshot={snapshot}
      request={request}
      note={`The task says it was ${memberName(snapshot, item.from)}'s idea, and the report counts it.`}
      onClose={onClose}
    >
      <p className="dialog-lead">{item.title}</p>
      <Field label="Lane">
        <select value={lane} onChange={(event) => setLane(event.target.value)} required>
          {snapshot.lanes.map((option) => (
            <option key={option.id} value={option.id}>
              {option.id}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Who builds it">
        <select value={owner} onChange={(event) => setOwner(event.target.value)}>
          <option value="">Nobody yet: anyone in the lane can start it</option>
          {snapshot.members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
              {member.id === item.from ? ' (their idea)' : ''}
            </option>
          ))}
        </select>
      </Field>
    </ActionForm>
  );
}

/** Your own item: you changed your mind. Someone else's gets a No (Questions.tsx). */
export function WithdrawDialog({ snapshot, item, onClose }: ItemProps) {
  return (
    <ActionForm
      title="Take it back"
      submit="Take it back"
      snapshot={snapshot}
      request={{ kind: 'decline', itemId: item.id, body: {} }}
      onClose={onClose}
    >
      <p className="dialog-lead">{item.title}</p>
    </ActionForm>
  );
}
