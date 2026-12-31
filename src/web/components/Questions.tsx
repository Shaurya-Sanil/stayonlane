// Ask and answer on the board (docs/SPEC.md section 21). A teammate's request
// pops up above every page with Yes, No and Let's talk, because someone waits
// for it. The answer pops up the same way for whoever asked.

import { useId, useState } from 'react';
import type { Snapshot, SnapshotInboxItem } from '../../core/snapshot-types.js';
import type { ActionRequest } from '../lib/actions.js';
import { isRunning } from '../lib/actions.js';
import { memberName } from '../lib/board-view.js';
import { askedLine, newAnswers, popUps, questionsForMe, yesMeans } from '../lib/questions.js';
import { useActions } from './Actions.js';
import { AcceptDialog } from './InboxForms.js';
import { ActionButton } from './TaskActions.js';

export function Questions({ snapshot }: { snapshot: Snapshot }) {
  const shown = popUps(snapshot);
  const more = questionsForMe(snapshot).length - shown.length;
  return (
    <>
      {shown.map((item) => (
        <Question key={item.id} snapshot={snapshot} item={item} />
      ))}
      {more > 0 && (
        <p className="question-more">
          <a href="#/ideas">
            {more} more {more === 1 ? 'request waits' : 'requests wait'} for you
          </a>
        </p>
      )}
    </>
  );
}

function Question({ snapshot, item }: { snapshot: Snapshot; item: SnapshotInboxItem }) {
  const id = useId();
  return (
    <section className="question" aria-labelledby={id}>
      <p className="question-from">{askedLine(snapshot, item)}</p>
      <h2 id={id}>{item.title}</h2>
      {item.details !== '' && <p className="question-details">{item.details}</p>}
      <AnswerButtons snapshot={snapshot} item={item} />
    </section>
  );
}

/** Yes, No and Let's talk. The last two ask for a few words first. */
export function AnswerButtons({ snapshot, item }: { snapshot: Snapshot; item: SnapshotInboxItem }) {
  const [writing, setWriting] = useState<'decline' | 'talk' | null>(null);
  const [choosing, setChoosing] = useState(false);
  const { running } = useActions();
  if (writing !== null) {
    return (
      <AnswerNote
        name={memberName(snapshot, item.from)}
        itemId={item.id}
        kind={writing}
        onBack={() => setWriting(null)}
      />
    );
  }
  return (
    <div className="answer-buttons">
      {choosing && (
        <AcceptDialog snapshot={snapshot} item={item} onClose={() => setChoosing(false)} />
      )}
      {item.lane === null ? (
        // Nobody said which part it goes in, so Yes has one question left.
        <button
          type="button"
          className="button button-primary"
          disabled={running !== null}
          onClick={() => setChoosing(true)}
        >
          Yes
        </button>
      ) : (
        <ActionButton request={{ kind: 'accept', itemId: item.id, body: {} }} label="Yes" primary />
      )}
      <button
        type="button"
        className="button"
        disabled={running !== null}
        onClick={() => setWriting('decline')}
      >
        No
      </button>
      <button
        type="button"
        className="button"
        disabled={running !== null}
        onClick={() => setWriting('talk')}
      >
        Let&apos;s talk
      </button>
      <span className="muted small">{yesMeans(snapshot, item)}</span>
    </div>
  );
}

interface NoteProps {
  name: string;
  itemId: string;
  kind: 'decline' | 'talk';
  onBack(): void;
}

function AnswerNote({ name, itemId, kind, onBack }: NoteProps) {
  const [text, setText] = useState('');
  const { run, running } = useActions();
  const request: ActionRequest =
    kind === 'decline'
      ? { kind, itemId, body: { ...(text.trim() !== '' && { reason: text }) } }
      : { kind, itemId, body: { ...(text.trim() !== '' && { note: text }) } };
  return (
    <form
      className="answer-note"
      onSubmit={(event) => {
        event.preventDefault();
        void run(request);
      }}
    >
      <label className="field">
        <span className="field-label">
          {kind === 'decline' ? 'Why not?' : 'What do you want to talk about?'}{' '}
          <span className="muted">(optional, {name} sees it)</span>
        </span>
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={
            kind === 'decline' ? "We don't have time for it" : 'Which page would it go on?'
          }
          maxLength={200}
          autoFocus
        />
      </label>
      <div className="form-buttons">
        <button type="button" className="button button-quiet" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="button button-primary" disabled={running !== null}>
          {isRunning(running, request)
            ? 'Sending...'
            : kind === 'decline'
              ? 'Say no'
              : `Tell ${name}`}
        </button>
      </div>
    </form>
  );
}

/** This browser remembers up to which answer you pressed OK. */
const SEEN_KEY = 'stayonlane.answers-seen';

/** What teammates answered to you. It stays until you press OK, for at most a day. */
export function NewAnswers({ snapshot }: { snapshot: Snapshot }) {
  const [seen, setSeen] = useState(readSeen);
  const answers = newAnswers(snapshot, seen);
  const newest = answers[0];
  if (newest === undefined) {
    return null;
  }
  return (
    <section className="question question-answer" aria-label="Answers for you">
      <ul className="plain-list">
        {answers.map(({ at, text }) => (
          <li key={`${at} ${text}`}>{text}</li>
        ))}
      </ul>
      <button
        type="button"
        className="button"
        onClick={() => {
          setSeen(newest.at);
          saveSeen(newest.at);
        }}
      >
        OK
      </button>
    </section>
  );
}

function readSeen(): string | null {
  try {
    return window.localStorage.getItem(SEEN_KEY);
  } catch {
    return null; // Storage can be turned off: then OK lasts until you reload.
  }
}

function saveSeen(at: string): void {
  try {
    window.localStorage.setItem(SEEN_KEY, at);
  } catch {
    // See readSeen.
  }
}
