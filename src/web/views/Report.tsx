// "Report" (docs/SPEC.md section 14.7): who built what, and each person's
// part for the demo. In many student groups one person does everything;
// this page makes everyone's work visible. It's evidence, never a ranking:
// members stay in team order, and lines of code are a small stat. The ideas
// inbox has its own page (Ideas.tsx).

import type {
  MemberReport,
  Snapshot,
  SnapshotReport,
  SnapshotTask,
} from '../../core/snapshot-types.js';
import { isLeader, type ActionRequest } from '../lib/actions.js';
import { capitalize, count, leaderNames, memberName } from '../lib/board-view.js';
import { Command, LaneChip, PathCode, Person, StateBadge } from '../components/bits.js';
import { CrossingIcon } from '../components/icons.js';
import { ActionButton } from '../components/TaskActions.js';

interface Props {
  snapshot: Snapshot;
  onOpen(taskId: string): void;
}

export function Report({ snapshot, onOpen }: Props) {
  return (
    <div className="report">
      <header className="page-header">
        <h1>Report</h1>
        <p className="muted">What you built together, for the demo or to hand in.</p>
      </header>
      <ProjectReport snapshot={snapshot} />
      {snapshot.written === null ? null : snapshot.report === null ? (
        <div className="card-section">
          <p>The report couldn't be read from git here. In the terminal, try:</p>
          <Command>{`${snapshot.command} report`}</Command>
        </div>
      ) : (
        <>
          <WhoBuiltWhat snapshot={snapshot} report={snapshot.report} />
          <DemoParts snapshot={snapshot} report={snapshot.report} onOpen={onOpen} />
        </>
      )}
    </div>
  );
}

/**
 * There's no report until the leader asks for one: then their AI writes it
 * (docs/SPEC.md section 19.4). This says where that stands.
 */
function ProjectReport({ snapshot }: { snapshot: Snapshot }) {
  const { written, reportAsked } = snapshot;
  const leader = isLeader(snapshot);
  const ask: ActionRequest = { kind: 'ask-report' };
  return (
    <section className="hand-in-offer" aria-labelledby="hand-in-offer-title">
      <div>
        <h2 id="hand-in-offer-title" className="section-title">
          {reportAsked
            ? 'Your AI makes the report next'
            : written !== null
              ? 'Your project report is ready'
              : leader
                ? 'Create a report of your project'
                : 'No report yet'}
        </h2>
        <p className="muted">
          {reportAsked
            ? 'It shows you the text first. If it isn\'t working right now, send it any message, like "go on".'
            : written !== null
              ? 'Save it as a PDF, or paste it into Google Docs or Word.'
              : leader
                ? 'Your AI writes it from what really happened: what you built, how it works, and who built what. You read it before anyone else does.'
                : `${capitalize(leaderNames(snapshot))} can create it when the project is done.`}
        </p>
      </div>
      <div className="report-buttons">
        {written !== null && (
          <a className="button button-primary" href="#/hand-in">
            Open the report
          </a>
        )}
        {leader && !reportAsked && (
          <ActionButton
            request={ask}
            label={written === null ? 'Create the report' : 'Create it again'}
            primary={written === null}
          />
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Who built what

function WhoBuiltWhat({ snapshot, report }: { snapshot: Snapshot; report: SnapshotReport }) {
  return (
    <section aria-labelledby="built-title">
      <h2 id="built-title" className="section-title">
        Who built what
      </h2>
      <div className="table-card">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">Member</th>
              <th scope="col">Lanes</th>
              <th scope="col">Tasks</th>
              <th scope="col">Commits</th>
              <th scope="col">Ideas</th>
            </tr>
          </thead>
          <tbody>
            {report.members.map((member) => (
              <tr key={member.id}>
                <th scope="row">
                  <Person snapshot={snapshot} id={member.id} />
                  <span className="muted small row-note">
                    {member.leader ? 'Leader' : 'Member'}
                    {member.teamChanges > 0 && ` · ${count(member.teamChanges, 'team change')}`}
                  </span>
                </th>
                <td data-label="Lanes">
                  {member.lanes.length > 0 ? (
                    <span className="chip-row">
                      {member.lanes.map((lane) => (
                        <LaneChip key={lane} snapshot={snapshot} lane={lane} />
                      ))}
                    </span>
                  ) : (
                    <span className="muted">None</span>
                  )}
                </td>
                <td data-label="Tasks">{taskLine(member)}</td>
                <td data-label="Commits">
                  <CommitCell member={member} />
                </td>
                <td data-label="Ideas">{ideasLine(member)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {report.outOfLane.length > 0 && (
        <div className="card-section out-of-lane">
          <h3>
            <CrossingIcon /> Commits in someone else's lane
          </h3>
          <p className="muted small">
            Not wrong in itself, but the lane's owner should look at them.
          </p>
          <ul>
            {report.outOfLane.slice(0, 10).map((entry) => (
              <li key={`${entry.sha}-${entry.lane}`}>
                <code>{entry.sha}</code> <Person snapshot={snapshot} id={entry.author} />{' '}
                <PathCode path={entry.file} />{' '}
                <span className="muted small">
                  lane <LaneChip snapshot={snapshot} lane={entry.lane} />, owner{' '}
                  {entry.owners.map((id) => memberName(snapshot, id)).join(', ')}
                </span>
              </li>
            ))}
          </ul>
          {report.outOfLane.length > 10 && (
            <p className="muted small">...and {report.outOfLane.length - 10} more.</p>
          )}
        </div>
      )}

      {report.unknownAuthors.length > 0 && (
        <div className="notice notice-warning">
          <p>
            Some commits are from emails no member has, so they count for nobody:{' '}
            {report.unknownAuthors.map((a) => `${a.email} (${a.commits})`).join(', ')}.
          </p>
          <p>
            Ask that person to run <Command>{`${snapshot.command} join`}</Command> (already joined?
            press Sync).
          </p>
        </div>
      )}
    </section>
  );
}

function CommitCell({ member }: { member: MemberReport }) {
  const { commits } = member;
  if (commits.total === 0) {
    return <span className="muted">None yet</span>;
  }
  const where = [
    commits.ownLanes > 0 ? `${commits.ownLanes} in own lanes` : '',
    commits.shared > 0 ? `${commits.shared} in shared files` : '',
    commits.otherLanes > 0 ? `${commits.otherLanes} in other lanes` : '',
  ].filter((part) => part !== '');
  // One element: on a phone the cell is a grid of its label and this. The
  // brackets match the terminal's report, and keep "4" from running into "3 in own lanes".
  return (
    <div>
      <span className="stat">{commits.total}</span>{' '}
      <span className="muted small">({where.join(', ')})</span>
      <span className="muted small row-note">
        +{commits.added} / -{commits.deleted} lines
      </span>
    </div>
  );
}

/** "3 done, 1 in review" (only the non-zero parts), like the CLI. */
function taskLine({ tasks }: MemberReport): string {
  const parts = [
    tasks.done > 0 ? `${tasks.done} done` : '',
    tasks.inReview > 0 ? `${tasks.inReview} in review` : '',
    tasks.inProgress > 0 ? `${tasks.inProgress} in progress` : '',
    tasks.todo > 0 ? `${tasks.todo} to do` : '',
  ].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(', ') : 'None yet';
}

function ideasLine({ ideas }: MemberReport): string {
  const parts = [
    ideas.accepted > 0
      ? `${ideas.accepted} became ${ideas.accepted === 1 ? 'a task' : 'tasks'}`
      : '',
    ideas.waiting > 0 ? `${ideas.waiting} waiting` : '',
  ].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(', ') : 'None yet';
}

// ---------------------------------------------------------------------------
// Each person's part, for the demo

function DemoParts({
  snapshot,
  report,
  onOpen,
}: {
  snapshot: Snapshot;
  report: SnapshotReport;
  onOpen(taskId: string): void;
}) {
  // Yours first: it's the one you'll present.
  const members = [...report.members].sort(
    (a, b) => Number(b.id === snapshot.me?.id) - Number(a.id === snapshot.me?.id),
  );
  return (
    <section aria-labelledby="parts-title">
      <h2 id="parts-title" className="section-title">
        Each person's part, for the demo
      </h2>
      <p className="muted section-lead">
        What each person can show and talk about. For slides, the terminal prints yours as markdown:{' '}
        <Command>{`${snapshot.command} report --me --md`}</Command>
      </p>
      <ul className="part-grid">
        {members.map((member) => (
          <li key={member.id} className="part-card">
            <DemoPart snapshot={snapshot} member={member} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DemoPart({
  snapshot,
  member,
  onOpen,
}: {
  snapshot: Snapshot;
  member: MemberReport;
  onOpen(taskId: string): void;
}) {
  const own = (states: SnapshotTask['state'][]) =>
    snapshot.tasks.filter((task) => task.owner === member.id && states.includes(task.state));
  const built = own(['done', 'in-review']);
  const working = own(['in-progress']);
  const ideas = snapshot.tasks.filter((task) => task.from === member.id);
  const contracts = snapshot.contracts.filter(
    (contract) => contract.provider !== null && member.lanes.includes(contract.provider),
  );
  const lanes = snapshot.lanes.filter((lane) => member.lanes.includes(lane.id));
  const { commits } = member;

  return (
    <>
      <div className="part-head">
        <Person snapshot={snapshot} id={member.id} />
        <span className="chip-row">
          {member.lanes.map((lane) => (
            <LaneChip key={lane} snapshot={snapshot} lane={lane} />
          ))}
        </span>
      </div>
      {lanes.length > 0 && (
        <p className="muted small part-paths">
          Owns{' '}
          {lanes
            .flatMap((lane) => lane.paths)
            .map((path, index) => (
              <span key={path}>
                {index > 0 && ', '}
                <PathCode path={path} />
              </span>
            ))}
        </p>
      )}
      <PartList
        title="Built"
        tasks={built}
        onOpen={onOpen}
        withGoal
        empty="Nothing finished yet."
      />
      {working.length > 0 && <PartList title="Working on" tasks={working} onOpen={onOpen} />}
      {ideas.length > 0 && (
        <PartList title="Their ideas that became tasks" tasks={ideas} onOpen={onOpen} />
      )}
      {contracts.length > 0 && (
        <div className="part-block">
          <h3>Contracts other lanes use</h3>
          <ul>
            {contracts.map((contract) => (
              <li key={contract.name}>
                <code>{contract.name}</code>
                {contract.summary && <span className="muted"> {contract.summary}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="part-numbers muted small">
        {commits.total === 0
          ? 'No code commits yet'
          : `${count(commits.total, 'commit')} · ${count(commits.files, 'file')} · +${commits.added} / -${commits.deleted} lines`}
      </p>
    </>
  );
}

function PartList({
  title,
  tasks,
  onOpen,
  withGoal = false,
  empty,
}: {
  title: string;
  tasks: SnapshotTask[];
  onOpen(taskId: string): void;
  withGoal?: boolean;
  empty?: string;
}) {
  return (
    <div className="part-block">
      <h3>{title}</h3>
      {tasks.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <ul>
          {tasks.map((task) => (
            <li key={task.id}>
              <button type="button" className="link" onClick={() => onOpen(task.id)}>
                <span className="task-id">{task.id}</span> {task.title}
              </button>
              {task.state !== 'done' && <StateBadge state={task.state} />}
              {withGoal && task.goal !== null && (
                <span className="part-goal muted small">{task.goal}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
