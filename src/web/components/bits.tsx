// Small pieces used all over the UI.

import { Fragment, useEffect, useState } from 'react';
import type { Snapshot, TaskState } from '../../core/snapshot-types.js';
import { formatAge, formatDuration } from '../../core/staleness.js';
import {
  STATE_LABELS,
  count,
  initials,
  laneColor,
  looksLikeCommand,
  memberName,
  splitCode,
} from '../lib/board-view.js';
import { bulletLabels } from '../lib/lane-view.js';
import { QuietIcon } from './icons.js';

/**
 * A lane anywhere on the site: its round bullet in the line's color, then its
 * name, as on a transit sign and on the Lanes page.
 */
export function LaneChip({ snapshot, lane }: { snapshot: Snapshot; lane: string }) {
  const bullet =
    bulletLabels(snapshot.lanes.map((each) => each.id)).get(lane) ?? lane.slice(0, 1).toUpperCase();
  return (
    <span className={`lane-chip lane-${laneColor(snapshot, lane)}`}>
      <span className="chip-bullet" aria-hidden="true">
        {bullet}
      </span>
      {lane}
    </span>
  );
}

/** A dot and a word for a task's state. */
export function StateBadge({ state }: { state: TaskState }) {
  return <span className={`state-badge state-${state}`}>{STATE_LABELS[state]}</span>;
}

/** A member's initials in a circle, plus their name; "(you)" for you. */
export function Person({ snapshot, id }: { snapshot: Snapshot; id: string | null }) {
  if (id === null) {
    return <span className="person person-none">No owner yet</span>;
  }
  const name = memberName(snapshot, id);
  return (
    <span className="person">
      <span className="avatar" aria-hidden="true">
        {initials(name)}
      </span>
      {name}
      {snapshot.me?.id === id && <span className="muted"> (you)</span>}
    </span>
  );
}

/** A command to type in the terminal. */
export function Command({ children }: { children: string }) {
  return (
    <code className="command">
      <CodeWords text={children} />
    </code>
  );
}

/**
 * Command text that wraps only between words, or after a "/" in a long path.
 * A browser would also break after a "-", so "--lane" could come out as "-"
 * on one line and "-lane" on the next, which reads like a different command.
 */
export function CodeWords({ text }: { text: string }) {
  return (
    <>
      {text.split(' ').map((word, index) => (
        <Fragment key={index}>
          {index > 0 && ' '}
          {/* Split after each "/", keeping the "/" on the piece before it. */}
          {word.split(/(?<=\/)/).map((piece, at) => (
            <Fragment key={at}>
              {at > 0 && <wbr />}
              <span className="code-word">{piece}</span>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </>
  );
}

/**
 * A file path or branch name that may wrap after a "/" when it doesn't fit
 * (<wbr> marks those spots), instead of in the middle of a word.
 */
export function PathCode({ path }: { path: string }) {
  const parts = path.split('/');
  return (
    <code>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 && (
            <>
              /<wbr />
            </>
          )}
        </Fragment>
      ))}
    </code>
  );
}

/** CLI text such as 'run `stayonlane done`', with the commands in a code font. */
export function CliText({ text }: { text: string }) {
  return (
    <>
      {splitCode(text).map((part, index) =>
        part.code ? (
          <code key={index}>
            <CodeWords text={part.text} />
          </code>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** A task as a link that opens its details, with its state. */
export function TaskLink({
  task,
  onOpen,
}: {
  task: { id: string; title: string; state: TaskState };
  onOpen(taskId: string): void;
}) {
  return (
    <span className="task-link">
      <button type="button" className="link" onClick={() => onOpen(task.id)}>
        <span className="task-id">{task.id}</span> {task.title}
      </button>
      <StateBadge state={task.state} />
    </span>
  );
}

/**
 * How to sort out a problem, after the CLI's "Fix:". A command shows in a
 * code font; advice shows as text (with any `commands` in it in code).
 */
export function Fix({ fix }: { fix: string }) {
  return (
    <p className="fix">
      <span className="fix-label">To fix it:</span>{' '}
      {looksLikeCommand(fix) ? <Command>{fix}</Command> : <CliText text={fix} />}
    </p>
  );
}

/**
 * Copies text (a command, the invite) for pasting elsewhere. The page runs on
 * 127.0.0.1, which browsers trust with the clipboard. Says "Copied" for a
 * moment, and says so out loud for screen readers too.
 */
export function CopyButton({
  text,
  label,
  className = 'button',
}: {
  text: string;
  label: string;
  className?: string;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') {
      return;
    }
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => setState('copied'),
          () => setState('failed'),
        );
      }}
    >
      <span aria-live="polite">
        {state === 'copied' ? 'Copied' : state === 'failed' ? "Couldn't copy" : label}
      </span>
    </button>
  );
}

/** The terminal command that does what a button does, so the page teaches the CLI. */
export function SameAs({ command }: { command: string }) {
  return (
    <p className="same-as">
      <span className="muted">Same as:</span>{' '}
      <code>
        <CodeWords text={command} />
      </code>
    </p>
  );
}

/**
 * "4 of 11 tasks done", a bar, and each lane's count (docs/SPEC.md section
 * 14.1): groups lose track of how far along they are.
 */
export function ProgressBar({ snapshot }: { snapshot: Snapshot }) {
  const { done, total, lanes } = snapshot.progress;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="progress">
      <div className="progress-label">
        <strong>
          {done} of {count(total, 'task')} done
        </strong>
        {lanes.length > 1 && (
          <span className="muted small">
            {lanes.map((lane) => `${lane.lane} ${lane.done} of ${lane.total}`).join(' · ')}
          </span>
        )}
      </div>
      <div
        className="progress-track"
        role="progressbar"
        aria-label="Tasks done"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/**
 * When a task in progress last got a commit. With no commit for the team's
 * quietAfter, it's a badge: a nudge to check in, not blame.
 */
export function LastCommit({
  task,
  hint = null,
}: {
  task: { lastCommitAt: string | null; quiet: boolean };
  /** What to do about a quiet task, after a colon: "check in with Arjun". */
  hint?: string | null;
}) {
  if (task.lastCommitAt === null) {
    return null;
  }
  const now = new Date();
  const at = new Date(task.lastCommitAt);
  if (task.quiet) {
    return (
      <span className="quiet-badge">
        <QuietIcon />
        No commits for {formatDuration(at, now)}
        {hint !== null && `: ${hint}`}
      </span>
    );
  }
  return <span className="muted small">Last commit {formatAge(at, now)}</span>;
}
