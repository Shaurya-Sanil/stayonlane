// "Lanes", the home page (docs/SPEC.md section 12.2). It answers two
// questions before anything else: what needs a person right now, and what
// you do next. Then the team as a transit map: each lane is a line in its
// own color, its tasks are stops along it, and a key says what each shape
// means, so nobody has to guess. Tiles shows the same lanes as one big panel
// each, for a projector. The logic lives in lib/ (lane-view, attention,
// next-step); this file only draws it.

import { useState, type CSSProperties } from 'react';
import type { Snapshot, SnapshotTask } from '../../core/snapshot-types.js';
import { formatAge, formatDuration } from '../../core/staleness.js';
import { isLeader } from '../lib/actions.js';
import { attention, type AttentionItem } from '../lib/attention.js';
import { STATE_LABELS, count, memberName } from '../lib/board-view.js';
import { useLaneView } from '../lib/hooks.js';
import {
  laneStatus,
  lanesView,
  lastCommitWords,
  tileGrid,
  waitsOn,
  type LaneRow,
  type LaneViewName,
  type LanesView,
} from '../lib/lane-view.js';
import { nextStep } from '../lib/next-step.js';
import { inSetup, stepToShow } from '../lib/setup.js';
import { AttentionList, NextStepCard } from '../components/Attention.js';
import { InviteDialog, SetupCard } from '../components/Setup.js';
import { Command, PathCode, Person, TaskLink } from '../components/bits.js';
import { AddLaneDialog, NewTaskDialog } from '../components/Forms.js';
import {
  ContractIcon,
  CrossingIcon,
  LinesIcon,
  PlusIcon,
  QuietIcon,
  RequestIcon,
  TilesIcon,
} from '../components/icons.js';

interface Props {
  snapshot: Snapshot;
  onOpen(taskId: string): void;
}

/** What a lane page can open: a new task (in a lane, or any), or a new lane. */
type Dialog = { kind: 'task'; lane?: string } | { kind: 'lane' } | { kind: 'invite' } | null;

/** How many folders a lane lists before "+N more". */
const PATHS_SHOWN = 2;

export function Lanes({ snapshot, onOpen }: Props) {
  const now = new Date();
  const view = lanesView(snapshot, now);
  const items = attention(snapshot, now);
  const step = stepToShow(snapshot, nextStep(snapshot));
  const [shown, setShown] = useLaneView();
  const [dialog, setDialog] = useState<Dialog>(null);
  const leader = isLeader(snapshot);
  const close = () => setDialog(null);
  const newTask = leader ? (lane?: string) => setDialog({ kind: 'task', lane }) : null;
  const { done, total } = snapshot.progress;
  const hasLanes = view.lanes.length > 0;
  const tiles = shown === 'tiles' && hasLanes;
  const setup = inSetup(snapshot);

  return (
    <div className={`lanes-page${tiles ? ' is-tiles' : ''}`}>
      {dialog?.kind === 'task' && (
        <NewTaskDialog snapshot={snapshot} lane={dialog.lane} onClose={close} />
      )}
      {dialog?.kind === 'invite' && <InviteDialog snapshot={snapshot} onClose={close} />}
      {dialog?.kind === 'lane' && <AddLaneDialog snapshot={snapshot} onClose={close} />}

      <header className="lanes-header">
        <div className="lanes-title">
          <h1>Lanes</h1>
          <p className="lanes-count">
            {count(view.lanes.length, 'lane')} &middot; {done} of {count(total, 'task')} done
          </p>
        </div>
        {hasLanes && <ViewSwitch shown={shown} onChange={setShown} />}
        {leader && (
          <button type="button" className="button" onClick={() => setDialog({ kind: 'lane' })}>
            Add lane
          </button>
        )}
        {/* For anyone seeing this for the first time, a teacher or a friend included. */}
        <p className="lanes-intro">
          Each person owns one part of {snapshot.project} (a lane) and builds it with their own AI.
          This is where every part stands.
        </p>
      </header>

      {/* While the group sets up, where it stands comes first (not on the projector view). */}
      {setup && !tiles && <SetupCard snapshot={snapshot} />}

      {!hasLanes ? (
        !setup && <NoLanes snapshot={snapshot} />
      ) : tiles ? (
        <TilesView snapshot={snapshot} view={view} items={items} now={now} onOpen={onOpen} />
      ) : (
        <>
          <div className={`now-band${step ? ' has-step' : ''}`}>
            <AttentionList
              items={items}
              onOpen={onOpen}
              onNewTask={newTask}
              onInvite={() => setDialog({ kind: 'invite' })}
            />
            {step && (
              <NextStepCard
                snapshot={snapshot}
                step={step}
                first={items.filter((item) => item.mine).length}
                onOpen={onOpen}
                onNewTask={newTask}
              />
            )}
          </div>
          <LinesKey shared={snapshot.shared.length > 0} />
          <ul className="lines" aria-label="Lanes as lines">
            {view.lanes.map((lane) => (
              <LaneLine
                key={lane.id}
                snapshot={snapshot}
                lane={lane}
                now={now}
                onOpen={onOpen}
                onNewTask={newTask}
              />
            ))}
          </ul>
        </>
      )}

      {view.strays.length > 0 && (
        <section className="strays" aria-labelledby="strays-title">
          <h2 id="strays-title">In a lane that isn't on the team</h2>
          <p className="muted">Give these a lane again, or ask your leader about them.</p>
          <ul className="plain-list">
            {view.strays.map((task) => (
              <li key={task.id}>
                <TaskLink task={task} onOpen={onOpen} /> <code>{task.lane}</code>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!tiles && view.shared.length > 0 && (
        <section className="shared-line" aria-labelledby="shared-title">
          <h2 id="shared-title">Shared files</h2>
          <div>
            <ul className="inline-list">
              {view.shared.map((file) => (
                <li key={file}>
                  <PathCode path={file} />
                </li>
              ))}
            </ul>
            <p className="muted">
              Every lane may change these. Keep edits small, and add "shared: &lt;file&gt;" to the
              commit message.
            </p>
          </div>
        </section>
      )}

      {view.withoutLane.length > 0 && (
        <p className="muted without-lane">
          {view.withoutLane
            .map((member) => `${member.name}${member.role === 'leader' ? ' (leader)' : ''}`)
            .join(', ')}{' '}
          {view.withoutLane.length === 1 ? 'owns' : 'own'} no lane.
        </p>
      )}
    </div>
  );
}

/** Lines or Tiles. Your choice is remembered in this browser. */
function ViewSwitch({
  shown,
  onChange,
}: {
  shown: LaneViewName;
  onChange(view: LaneViewName): void;
}) {
  return (
    <div className="segmented" role="group" aria-label="Show lanes as">
      <button type="button" aria-pressed={shown === 'lines'} onClick={() => onChange('lines')}>
        <LinesIcon /> Lines
      </button>
      <button type="button" aria-pressed={shown === 'tiles'} onClick={() => onChange('tiles')}>
        <TilesIcon /> Tiles
      </button>
    </div>
  );
}

/**
 * What the shapes on the lines mean, in words, always on screen: the
 * first-look test found nobody could guess them. The stops here are the
 * same shapes the lines use, drawn by the same CSS.
 */
function LinesKey({ shared }: { shared: boolean }) {
  return (
    <div className="lines-key" role="note" aria-label="How to read the lines">
      <span>Each line is one lane, and its stops are tasks:</span>
      <span className="key-item">
        <span className="stop stop-done" aria-hidden="true" /> Done
      </span>
      <span className="key-item">
        <span className="stop stop-in-review" aria-hidden="true" /> In review
      </span>
      <span className="key-item">
        <span className="stop stop-in-progress" aria-hidden="true" /> In progress
      </span>
      <span className="key-item">
        <span className="stop stop-todo" aria-hidden="true" /> To do
      </span>
      <span className="key-item">
        <span className="key-track" aria-hidden="true" /> Built so far
      </span>
      <span className="key-item">
        <span className="key-track key-planned" aria-hidden="true" /> Still to build
      </span>
      <span className="key-item">
        <ContractIcon /> Contract: what two lanes agreed on, like an API's shape
      </span>
      {shared && (
        <span className="key-item">
          <span className="key-track key-shared" aria-hidden="true" /> Shared files: any lane may
          change them
        </span>
      )}
    </div>
  );
}

/** One lane as a line: who owns it and how it's going on the left, its stops along the line. */
function LaneLine({
  snapshot,
  lane,
  now,
  onOpen,
  onNewTask,
}: {
  snapshot: Snapshot;
  lane: LaneRow;
  now: Date;
  onOpen(taskId: string): void;
  onNewTask: ((lane?: string) => void) | null;
}) {
  const empty = lane.total === 0;
  const status = laneStatus(lane, now);
  return (
    <li className={`line-row lane-${lane.color}${lane.mine ? ' is-mine' : ''}`}>
      <div className="line-label">
        <span className="bullet" aria-hidden="true">
          {lane.bullet}
        </span>
        <div className="line-who">
          <h2 className="line-name">
            {lane.id}
            {lane.mine && <span className="mine-tag">your lane</span>}
          </h2>
          <div className="line-owners">
            {lane.owners.map((owner) => (
              <Person key={owner} snapshot={snapshot} id={owner} />
            ))}
          </div>
          {/* Read down the page, these say who is doing what. */}
          <p className={`line-status status-${status.tone}`}>
            {status.tone === 'quiet' && <QuietIcon />}
            {status.text}
          </p>
          {lane.notes && <p className="line-notes">{lane.notes}</p>}
          <Paths paths={lane.paths} />
        </div>
      </div>

      <div className="line-body">
        <ol className={`line${empty ? ' line-empty' : ''}`}>
          {lane.counts.done > 0 && (
            <li className="station station-terminus">
              <span className="stop stop-done" aria-hidden="true" />
              <span className="station-label">
                <span className="station-title">{count(lane.counts.done, 'task')} done</span>
              </span>
            </li>
          )}
          {[...lane.current, ...lane.next].map((task) => (
            <Station
              key={task.id}
              snapshot={snapshot}
              lane={lane}
              task={task}
              now={now}
              onOpen={onOpen}
            />
          ))}
          {lane.moreToDo > 0 && (
            <li className="station station-more">
              <span className="stop stop-more" aria-hidden="true" />
              <span className="station-label">
                <span className="station-title">+{lane.moreToDo} more to do</span>
              </span>
            </li>
          )}
          {/* No tasks: a stub of track still to build. The status on the left
              already says "No tasks yet". */}
          {empty && <li className="station station-none" aria-hidden="true" />}
          {/* At the end of the line, where the next stop would be. */}
          {onNewTask && (
            <li className="station station-add">
              <button
                type="button"
                className="add-stop"
                aria-label={`Add a task to ${lane.id}`}
                onClick={() => onNewTask(lane.id)}
              >
                <PlusIcon /> Add task
              </button>
            </li>
          )}
        </ol>
        <Signals snapshot={snapshot} lane={lane} />
      </div>
    </li>
  );
}

/** One task on a line. Its shape says its state; the words say it too. */
function Station({
  snapshot,
  lane,
  task,
  now,
  onOpen,
}: {
  snapshot: Snapshot;
  lane: LaneRow;
  task: SnapshotTask;
  now: Date;
  onOpen(taskId: string): void;
}) {
  // The lane's own owner is already named on the left; anyone else is named here.
  const owner =
    task.owner !== null && !(lane.owners.length === 1 && lane.owners[0] === task.owner)
      ? memberName(snapshot, task.owner)
      : null;
  return (
    <li className={`station station-${task.state}${task.quiet ? ' is-quiet' : ''}`}>
      <button
        type="button"
        className="station-button"
        aria-label={`${task.id} ${task.title}, ${STATE_LABELS[task.state].toLowerCase()}`}
        onClick={() => onOpen(task.id)}
      >
        <span className={`stop stop-${task.state}`} aria-hidden="true" />
        <span className="station-label">
          <span className="station-title">
            <span className="task-id">{task.id}</span> {task.title}
          </span>
          <StationDetail snapshot={snapshot} task={task} owner={owner} now={now} />
        </span>
      </button>
    </li>
  );
}

/** The state in words, as in the key, then who and the newest commit. */
function StationDetail({
  snapshot,
  task,
  owner,
  now,
}: {
  snapshot: Snapshot;
  task: SnapshotTask;
  owner: string | null;
  now: Date;
}) {
  if (task.state === 'todo') {
    const waiting = waitsOn(snapshot, task);
    return (
      <span className="station-detail">
        To do &middot;{' '}
        {waiting.length > 0
          ? `waits on ${waiting.join(', ')}`
          : task.owner === null
            ? 'no owner yet'
            : (owner ?? 'next up')}
      </span>
    );
  }
  if (task.state === 'in-review') {
    return <span className="station-detail">In review{owner && <> &middot; {owner}</>}</span>;
  }
  const at = task.lastCommitAt === null ? null : new Date(task.lastCommitAt);
  const commit = lastCommitWords(task);
  const words = [
    STATE_LABELS[task.state],
    owner,
    commit,
    at && !task.quiet ? formatAge(at, now) : null,
  ].filter((part): part is string => part !== null);
  const mine = task.owner !== null && task.owner === snapshot.me?.id;
  return (
    <>
      <span className="station-detail">{words.join(' · ')}</span>
      {task.quiet && (
        <span className="flag flag-quiet">
          <QuietIcon />
          {at === null ? 'No commits yet' : `No commits for ${formatDuration(at, now)}`}:{' '}
          {mine ? 'commit what you have' : `check in with ${memberName(snapshot, task.owner)}`}
        </span>
      )}
    </>
  );
}

/** What else is going on in this lane: someone else's change, waiting ideas, contracts. */
function Signals({ snapshot, lane }: { snapshot: Snapshot; lane: LaneRow }) {
  const crossing = lane.crossings[0];
  const request = lane.requests[0];
  if (
    crossing === undefined &&
    request === undefined &&
    lane.gives.length + lane.uses.length === 0
  ) {
    return null;
  }
  return (
    <ul className="signals">
      {crossing && (
        <li className="flag flag-crossing" title={`Commit ${crossing.sha}`}>
          <CrossingIcon />
          <span>
            {memberName(snapshot, crossing.author)} changed <PathCode path={crossing.file} /> in
            this lane
            {lane.crossings.length > 1 &&
              ` (and ${count(lane.crossings.length - 1, 'more change')})`}
          </span>
        </li>
      )}
      {request && (
        <li>
          <a className="flag flag-request" href="#/ideas">
            <RequestIcon />
            <span>
              {lane.requests.length === 1
                ? `${request.kind === 'idea' ? 'An idea' : 'A request'} waits for a decision: ${request.title}`
                : `${lane.requests.length} ideas and requests wait for a decision`}
            </span>
          </a>
        </li>
      )}
      {lane.gives.map((contract) => (
        <li key={`gives-${contract.name}`} className="flag flag-contract">
          <ContractIcon />
          <span>
            Gives {contract.lanes.length > 0 ? `${contract.lanes.join(', ')} ` : ''}the{' '}
            <strong>{contract.name}</strong> contract
          </span>
        </li>
      ))}
      {lane.uses.map((contract) => (
        <li key={`uses-${contract.name}`} className="flag flag-contract">
          <ContractIcon />
          <span>
            Uses the <strong>{contract.name}</strong> contract
            {contract.lanes.length > 0 && ` from ${contract.lanes.join(', ')}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Tiles: one panel per lane, sized to fill the screen for a projector, and a
 * rail with what a meeting needs: what needs attention first, then the ideas
 * waiting, the contracts between lanes, and the shared files.
 */
function TilesView({
  snapshot,
  view,
  items,
  now,
  onOpen,
}: {
  snapshot: Snapshot;
  view: LanesView;
  items: AttentionItem[];
  now: Date;
  onOpen(taskId: string): void;
}) {
  const grid = tileGrid(view.lanes.length);
  return (
    <div className="tiles-layout">
      <ul
        className="tiles"
        aria-label="Lanes as tiles"
        style={{ '--columns': grid.columns, '--rows': grid.rows } as CSSProperties}
      >
        {view.lanes.map((lane) => (
          <LaneTile key={lane.id} snapshot={snapshot} lane={lane} now={now} onOpen={onOpen} />
        ))}
      </ul>
      <TilesRail snapshot={snapshot} items={items} shared={view.shared} onOpen={onOpen} />
    </div>
  );
}

function TilesRail({
  snapshot,
  items,
  shared,
  onOpen,
}: {
  snapshot: Snapshot;
  items: AttentionItem[];
  shared: string[];
  onOpen(taskId: string): void;
}) {
  const { inbox, contracts } = snapshot;
  return (
    <aside className="tiles-rail" aria-label="For the meeting">
      {/* No adding tasks from here: the projector view is for looking. */}
      <AttentionList items={items} onOpen={onOpen} onNewTask={null} />
      {inbox.length > 0 && (
        <section>
          <h2>Ideas and requests</h2>
          <ul>
            {inbox.slice(0, 4).map((item) => (
              <li key={item.id}>
                <a href="#/ideas">{item.title}</a>
                <span className="rail-meta">
                  {item.kind === 'idea' ? 'Idea' : 'Request'} from {memberName(snapshot, item.from)}
                  {item.lane !== null && ` for ${item.lane}`}
                </span>
              </li>
            ))}
          </ul>
          {inbox.length > 4 && <a href="#/ideas">and {inbox.length - 4} more</a>}
        </section>
      )}
      {contracts.length > 0 && (
        <section>
          <h2>Contracts</h2>
          <p className="rail-note">What two lanes agreed on, like an API's shape.</p>
          <ul>
            {contracts.map((contract) => (
              <li key={contract.name}>
                <span className="rail-name">
                  <ContractIcon /> {contract.name}
                </span>
                <span className="rail-meta">
                  {contract.provider ?? 'No lane'} gives it
                  {contract.consumers.length > 0 && ` to ${contract.consumers.join(', ')}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {shared.length > 0 && (
        <section>
          <h2>Shared files</h2>
          <p className="rail-note">Every lane may change these.</p>
          <ul className="inline-list">
            {shared.map((file) => (
              <li key={file}>
                <PathCode path={file} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

/**
 * One lane as a big panel in its color. A problem comes first, as a band in
 * its warning color with words; then the work now, what's next, how far.
 */
function LaneTile({
  snapshot,
  lane,
  now,
  onOpen,
}: {
  snapshot: Snapshot;
  lane: LaneRow;
  now: Date;
  onOpen(taskId: string): void;
}) {
  const working = lane.current.filter((task) => task.state === 'in-progress');
  const reviewing = lane.current.filter((task) => task.state === 'in-review');
  // What's happening now: who's working, else what waits for review, else what's next.
  const shown =
    working.length > 0
      ? working.slice(0, 2)
      : reviewing.length > 0
        ? reviewing.slice(0, 1)
        : lane.next.slice(0, 1);
  const quiet = working.find((task) => task.quiet);
  const crossing = lane.crossings[0];
  // The tasks after the one shown above: what the lane does next.
  const upNext = lane.next.filter((task) => !shown.includes(task));
  return (
    // A lane with no tasks is outlined, not filled: an empty lane shouldn't be
    // the loudest thing on the projector.
    <li
      className={`tile lane-${lane.color}${lane.mine ? ' is-mine' : ''}${lane.total === 0 ? ' is-empty' : ''}`}
    >
      <div className="tile-top">
        <h2 className="tile-name">{lane.id}</h2>
        <p className="tile-owners">
          {lane.owners.map((owner) => memberName(snapshot, owner)).join(', ')}
          {lane.mine && ' (you)'}
        </p>
      </div>
      {quiet && (
        <p className="tile-alert alert-quiet">
          <QuietIcon />
          {quiet.lastCommitAt === null
            ? `No commits yet on ${quiet.title}`
            : `No commits for ${formatDuration(new Date(quiet.lastCommitAt), now)} on ${quiet.title}`}
        </p>
      )}
      {crossing && (
        <p className="tile-alert alert-crossing">
          <CrossingIcon />
          <span>
            {memberName(snapshot, crossing.author)} changed{' '}
            <code>{crossing.file.split('/').pop()}</code> in {lane.id}
          </span>
        </p>
      )}
      <div className="tile-now">
        {shown.length === 0 && <p className="tile-quiet-text">{laneStatus(lane, now).text}</p>}
        {shown.map((task) => (
          <button key={task.id} type="button" className="tile-task" onClick={() => onOpen(task.id)}>
            <span className="tile-message">{task.title}</span>
            <span className="tile-meta">{tileMeta(snapshot, task, now)}</span>
          </button>
        ))}
      </div>
      {upNext.length > 0 && (
        <div className="tile-next">
          <h3>Next</h3>
          <ul>
            {upNext.map((task) => (
              <li key={task.id}>
                <button type="button" onClick={() => onOpen(task.id)}>
                  <span className="tile-next-id">{task.id}</span> {task.title}
                </button>
              </li>
            ))}
            {lane.moreToDo > 0 && <li className="tile-more">+{lane.moreToDo} more to do</li>}
          </ul>
        </div>
      )}
      <div className="tile-foot">
        {lane.total > 0 && (
          <span className="tile-count">
            {lane.counts.done} of {count(lane.total, 'task')} done
          </span>
        )}
      </div>
    </li>
  );
}

/** "T-003 · In progress · last commit "wip"", the same words as on the lines. */
function tileMeta(snapshot: Snapshot, task: SnapshotTask, now: Date): string {
  if (task.state === 'todo') {
    const waiting = waitsOn(snapshot, task);
    return `${task.id} · To do, ${waiting.length > 0 ? `waits on ${waiting.join(', ')}` : 'next up'}`;
  }
  if (task.state !== 'in-progress') {
    return `${task.id} · ${STATE_LABELS[task.state]}`;
  }
  const at = task.lastCommitAt === null ? null : new Date(task.lastCommitAt);
  const commit = lastCommitWords(task);
  return [task.id, STATE_LABELS[task.state], commit, at && !task.quiet ? formatAge(at, now) : null]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

/** A lane's folders: the first few, then how many more. */
function Paths({ paths }: { paths: string[] }) {
  const more = paths.length - PATHS_SHOWN;
  return (
    <p className="line-paths" title={paths.join('\n')}>
      {paths.slice(0, PATHS_SHOWN).map((path) => (
        <PathCode key={path} path={path} />
      ))}
      {more > 0 && <span className="muted">+{more} more</span>}
    </p>
  );
}

/** Before there are lanes: what a lane is, and how to make the first ones. */
function NoLanes({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="empty-state">
      <h2>No lanes yet</h2>
      <p>
        A lane is one part of the project that one person owns, like the pages or the API. Their AI
        stays inside it. Let your AI split the work into lanes:
      </p>
      <Command>{`${snapshot.command} plan`}</Command>
    </div>
  );
}
