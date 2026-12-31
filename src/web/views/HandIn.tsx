// The hand-in report (docs/SPEC.md section 12.2 and 14.4): what a group gives
// its teacher at the end. The facts come from handIn() in core, the same as
// `report --hand-in`, so the page and the terminal never disagree.
//
// It's drawn as a plain document, not as part of the map: it has to survive
// being printed to PDF and pasted into Google Docs or Word, where none of the
// page's styles go along.

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  builtNotes,
  builtWithLine,
  connectionWords,
  dateRange,
  directionLine,
  FACTS_NOTE,
  formatDay,
  handIn,
  ideaNote,
  madeByLine,
  numbersLine,
  PROTOTYPES_NOTE,
  prototypeLine,
  renderHandIn,
  shortDay,
  teamChangesLine,
  workLines,
  type HandIn,
  type HandInPerson,
} from '../../core/hand-in.js';
import type { Snapshot } from '../../core/snapshot-types.js';
import { LaneChip, SameAs } from '../components/bits.js';
import { boldParts, reportBlocks } from '../lib/report-text.js';

export function HandInPage({ snapshot }: { snapshot: Snapshot }) {
  const report = useMemo(() => handIn(snapshot), [snapshot]);
  const sheet = useRef<HTMLElement>(null);

  // The browser names the PDF after the page title: "Campus Eats - hand-in report.pdf".
  useEffect(() => {
    const before = document.title;
    document.title = `${snapshot.project} - hand-in report`;
    return () => {
      document.title = before;
    };
  }, [snapshot.project]);

  return (
    <div className="hand-in-page">
      <div className="hand-in-bar">
        <a className="link" href="#/report">
          Back to Report
        </a>
        <div className="hand-in-actions">
          <button type="button" className="button button-primary" onClick={() => window.print()}>
            Save as PDF
          </button>
          <CopyForDocs sheet={sheet} markdown={renderHandIn(report, snapshot.command)} />
        </div>
        <p className="muted small hand-in-help">
          Save as PDF opens the print window: pick &quot;Save as PDF&quot; as the printer. Copy
          keeps the headings and tables when you paste.
        </p>
        {/* For the team; the read-only site is for people without a terminal. */}
        {snapshot.mode === 'local' && (
          <SameAs command={`${snapshot.command} report --hand-in --out hand-in.md`} />
        )}
      </div>
      <article ref={sheet} className="hand-in" aria-label="Hand-in report">
        <Sheet snapshot={snapshot} report={report} />
      </article>
    </div>
  );
}

function Sheet({ snapshot, report }: { snapshot: Snapshot; report: HandIn }) {
  return (
    <>
      <h1>{report.project}</h1>
      <dl className="hand-in-facts">
        <dt>Team</dt>
        <dd>
          {report.team.map((m) => `${m.name}${m.leader ? ' (leader)' : ''}`).join(', ') ||
            'nobody yet'}
        </dd>
        {report.dates && (
          <>
            <dt>Dates</dt>
            <dd>{dateRange(report.dates)}</dd>
          </>
        )}
        <dt>Progress</dt>
        <dd>
          {report.progress.done} of {report.progress.total} tasks done
        </dd>
        {report.repoUrl && (
          <>
            <dt>Code</dt>
            <dd>
              {/* The address itself, so it still works on paper. */}
              <a href={report.repoUrl}>{report.repoUrl}</a>
            </dd>
          </>
        )}
      </dl>
      {report.written !== null && (
        <>
          <Written markdown={report.written} />
          <h2>The facts</h2>
        </>
      )}
      <p className="hand-in-note">{FACTS_NOTE}</p>

      {report.written === null && <h2>What we built</h2>}
      {report.written !== null ? null : report.about ? (
        report.about.split(/\n\s*\n/).map((paragraph) => <p key={paragraph}>{paragraph}</p>)
      ) : (
        <p className="hand-in-missing">
          No description yet.
          {snapshot.mode === 'local' &&
            ' Write 2-3 sentences under the title in .team/PROJECT.md, then reload this page.'}
        </p>
      )}
      {report.stack.length > 0 && <p>{builtWithLine(report.stack)}</p>}

      <h2>Who owned what</h2>
      {report.parts.length === 0 ? (
        <p>No parts (lanes) yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Part</th>
              <th scope="col">Owner</th>
              <th scope="col">Folders</th>
              <th scope="col">Tasks done</th>
            </tr>
          </thead>
          <tbody>
            {report.parts.map((part) => (
              <tr key={part.lane}>
                <td>
                  <LaneChip snapshot={snapshot} lane={part.lane} />
                </td>
                <td>{part.owners.join(', ') || 'nobody yet'}</td>
                <td className="hand-in-paths">{part.paths.join(', ')}</td>
                <td className="hand-in-count">
                  {part.done} of {part.total}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>How the parts fit together</h2>
      {report.connections.length === 0 ? (
        <p>The parts don&apos;t share any contracts yet.</p>
      ) : (
        <ul>
          {report.connections.map((connection) => {
            const words = connectionWords(connection);
            return (
              <li key={connection.contract}>
                <strong>{connection.contract}</strong>
                {words && `: ${words}`}
              </li>
            );
          })}
        </ul>
      )}

      <h2>Each person&apos;s part</h2>
      {report.people.map((person) => (
        <PersonPart key={person.id} person={person} />
      ))}

      {report.prototypes.length > 0 && (
        <>
          <h2>Prototypes</h2>
          <p>{PROTOTYPES_NOTE}</p>
          {report.prototypes.map((round) => (
            <section key={round.title} className="hand-in-week">
              <h3>{round.title}</h3>
              {round.brief !== '' && <p>{round.brief}</p>}
              <ul>
                {round.made.map((made) => (
                  <li key={made.name}>
                    <strong>{made.name}:</strong> {prototypeLine(made)}
                  </li>
                ))}
                <li>
                  <strong>Direction:</strong> {directionLine(round)}
                </li>
              </ul>
            </section>
          ))}
        </>
      )}

      <h2>Timeline</h2>
      {report.timeline.length === 0 && <p>No tasks finished yet.</p>}
      {report.timeline.map((week) => (
        <section key={week.weekOf} className="hand-in-week">
          <h3>Week of {formatDay(week.weekOf)}</h3>
          <ul>
            {week.finished.map((task) => (
              <li key={task.id}>
                {shortDay(task.on)}: <TaskId id={task.id} /> {task.title}
                {task.by && ` (${task.by})`}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {report.work && (
        <>
          <h2>How we worked</h2>
          <ul>
            {workLines(report.work).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}

      <footer className="hand-in-made">
        <p>{madeByLine(report)}</p>
      </footer>
    </>
  );
}

/** The report their AI wrote. Built from plain text, never as HTML. */
function Written({ markdown }: { markdown: string }) {
  return (
    <>
      {reportBlocks(markdown).map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return block.level === 2 ? (
              <h2 key={index}>{block.text}</h2>
            ) : (
              <h3 key={index}>{block.text}</h3>
            );
          case 'paragraph':
            return (
              <p key={index}>
                <Bold text={block.text} />
              </p>
            );
          case 'list':
            return (
              <ul key={index}>
                {block.items.map((item, at) => (
                  <li key={at}>
                    <Bold text={item} />
                  </li>
                ))}
              </ul>
            );
        }
      })}
    </>
  );
}

function Bold({ text }: { text: string }) {
  return boldParts(text).map((part, index) =>
    part.bold ? <strong key={index}>{part.text}</strong> : <span key={index}>{part.text}</span>,
  );
}

function PersonPart({ person }: { person: HandInPerson }) {
  return (
    <section className="hand-in-person">
      <h3>
        {person.name}
        {person.leader && ' (leader)'}
      </h3>
      <p>Part: {person.lanes.length > 0 ? person.lanes.join(', ') : 'none'}</p>
      <p className="hand-in-label">What they built</p>
      <ul>
        {person.built.length === 0 && <li>nothing finished yet</li>}
        {person.built.map((task) => {
          const notes = builtNotes(task);
          return (
            <li key={task.id}>
              <TaskId id={task.id} /> <strong>{task.title}</strong>
              {notes && ` (${notes})`}
              {task.goal && `: ${task.goal}`}
            </li>
          );
        })}
      </ul>
      {person.inProgress.length > 0 && (
        <>
          <p className="hand-in-label">In progress</p>
          <ul>
            {person.inProgress.map((task) => (
              <li key={task.id}>
                <TaskId id={task.id} /> {task.title}
              </li>
            ))}
          </ul>
        </>
      )}
      {person.ideas.length > 0 && (
        <>
          <p className="hand-in-label">Their ideas that became tasks</p>
          <ul>
            {person.ideas.map((idea) => (
              <li key={idea.id}>
                <TaskId id={idea.id} /> {idea.title} ({ideaNote(idea)})
              </li>
            ))}
          </ul>
        </>
      )}
      {person.teamChanges > 0 && <p>Team changes: {teamChangesLine(person.teamChanges)}</p>}
      {person.numbers && <p>In numbers: {numbersLine(person.numbers)}</p>}
    </section>
  );
}

function TaskId({ id }: { id: string }) {
  return <span className="task-id">{id}</span>;
}

/**
 * Copies the report as formatted text (headings, lists, tables) for Google
 * Docs or Word, with the markdown as the plain-text version for anywhere else.
 */
function CopyForDocs({
  sheet,
  markdown,
}: {
  sheet: RefObject<HTMLElement | null>;
  markdown: string;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') {
      return;
    }
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    if (sheet.current === null) {
      return;
    }
    const ok = await copyRich(pasteableHtml(sheet.current), markdown);
    setState(ok ? 'copied' : 'failed');
  };

  return (
    <button type="button" className="button" onClick={() => void copy()}>
      <span aria-live="polite">
        {state === 'copied'
          ? 'Copied: paste it into your document'
          : state === 'failed'
            ? "Couldn't copy: select the report and copy it by hand"
            : 'Copy for Google Docs or Word'}
      </span>
    </button>
  );
}

/**
 * The report as HTML a word processor understands. Class names mean nothing
 * there, so the clone loses them, the lane bullets (they'd paste as stray
 * letters) go, and tables get their borders written inline.
 */
function pasteableHtml(sheet: HTMLElement): string {
  const copy = sheet.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
  copy.querySelectorAll('[class]').forEach((node) => node.removeAttribute('class'));
  // Word processors split a <dl> into loose lines: "Team: ..." paragraphs paste better.
  copy.querySelectorAll('dl').forEach((list) => {
    const lines = [...list.querySelectorAll('dt')].map((term) => {
      const line = document.createElement('p');
      const label = document.createElement('strong');
      label.textContent = `${term.textContent ?? ''}:`;
      line.append(label, ` ${term.nextElementSibling?.textContent ?? ''}`);
      return line;
    });
    list.replaceWith(...lines);
  });
  copy.querySelectorAll('table').forEach((table) => {
    table.setAttribute('style', 'border-collapse: collapse;');
  });
  copy.querySelectorAll('th, td').forEach((cell) => {
    cell.setAttribute('style', 'border: 1px solid #999; padding: 4px 8px; text-align: left;');
  });
  return copy.innerHTML;
}

/** Puts both versions on the clipboard. Returns false if the browser refused. */
async function copyRich(html: string, text: string): Promise<boolean> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ]);
      return true;
    } catch {
      // Some browsers only allow it on a secure page: try the older way below.
    }
  }
  // The older way: answer the browser's own copy event with both versions.
  const onCopy = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/html', html);
    event.clipboardData?.setData('text/plain', text);
    event.preventDefault();
  };
  document.addEventListener('copy', onCopy);
  try {
    return document.execCommand('copy');
  } finally {
    document.removeEventListener('copy', onCopy);
  }
}
