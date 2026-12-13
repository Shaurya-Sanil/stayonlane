// The prototype round's forms (docs/SPEC.md section 16.7): start a round,
// and pick the direction. Like every form, each shows the command it's the
// same as.

import { useState } from 'react';
import type { SnapshotRound } from '../../core/snapshot-types.js';
import { roundMembers, type ActionRequest } from '../lib/actions.js';
import { memberName } from '../lib/board-view.js';
import { ActionForm, Field, type FormProps } from './Forms.js';

export function StartRoundDialog({ snapshot, onClose }: FormProps) {
  const everyone = roundMembers(snapshot);
  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [chosen, setChosen] = useState<string[]>(everyone);
  const toggle = (id: string, on: boolean) =>
    // Kept in team order, so "Same as:" reads the same way every time.
    setChosen(everyone.filter((member) => (member === id ? on : chosen.includes(member))));
  const request: ActionRequest = {
    kind: 'new-round',
    body: {
      title,
      ...(brief.trim() !== '' && { brief }),
      // Everyone is the default, so --for only when someone is left out.
      ...(chosen.length < everyone.length && { members: chosen }),
    },
  };

  return (
    <ActionForm
      title="Start a prototype round"
      submit="Start the round"
      snapshot={snapshot}
      request={request}
      note="Each person gets a task to prototype their own part, in their own style, as a page that opens in a browser. Their AI builds it only in prototypes/<round>/<their id>/."
      onClose={onClose}
    >
      <Field label="Title" hint="What this round is about.">
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
          maxLength={60}
          placeholder="First look"
        />
      </Field>
      <Field
        label="What to try"
        optional
        hint="A sentence or two. Every prototype task carries it."
      >
        <textarea
          className="prose-input"
          rows={3}
          maxLength={300}
          value={brief}
          onChange={(event) => setBrief(event.target.value)}
          placeholder="Your part, your style: how should ordering feel?"
        />
      </Field>
      <fieldset className="field">
        <legend>Who makes one</legend>
        <div className="choice-list">
          {everyone.map((id) => {
            const member = snapshot.members.find((candidate) => candidate.id === id);
            return (
              <label key={id} className="check">
                <input
                  type="checkbox"
                  checked={chosen.includes(id)}
                  onChange={(event) => toggle(id, event.target.checked)}
                />
                {memberName(snapshot, id)}
                <span className="muted"> ({member?.lanes.join(', ')})</span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </ActionForm>
  );
}

interface PickProps extends FormProps {
  round: SnapshotRound;
  member: string;
}

export function PickDialog({ snapshot, round, member, onClose }: PickProps) {
  const [why, setWhy] = useState('');
  const name = memberName(snapshot, member);
  const request: ActionRequest = { kind: 'pick', slug: round.slug, body: { member, why } };

  return (
    <ActionForm
      title={`Pick ${name}'s prototype`}
      submit="Make it the direction"
      snapshot={snapshot}
      request={request}
      note={`Every teammate's brief will say to follow prototypes/${round.slug}/${member}/, with your reason.${
        round.picked !== null && round.picked !== member
          ? ` It replaces ${memberName(snapshot, round.picked)}'s as the direction.`
          : ''
      }`}
      onClose={onClose}
    >
      <Field label="Why this one" hint="What the others should keep from it. Their AIs read this.">
        <input
          value={why}
          onChange={(event) => setWhy(event.target.value)}
          required
          maxLength={200}
          placeholder="Clear, and it works on a phone"
        />
      </Field>
    </ActionForm>
  );
}
