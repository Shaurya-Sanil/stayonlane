// "Team": who is on it and what they're doing (docs/SPEC.md section 12.2).
// Who owns which part of the code is on the Lanes page.

import { useState } from 'react';
import type { Snapshot } from '../../core/snapshot-types.js';
import { isLeader } from '../lib/actions.js';
import { activeTasks, count, countByState, initials, latestActivity } from '../lib/board-view.js';
import { LaneChip, LastCommit, TaskLink } from '../components/bits.js';
import { AddMemberDialog } from '../components/Forms.js';
import { InviteDialog } from '../components/Setup.js';

interface Props {
  snapshot: Snapshot;
  onOpen(taskId: string): void;
}

export function Team({ snapshot, onOpen }: Props) {
  const [dialog, setDialog] = useState<'add' | 'invite' | null>(null);
  const leader = isLeader(snapshot);
  const close = () => setDialog(null);

  return (
    <div className="team">
      {dialog === 'add' && <AddMemberDialog snapshot={snapshot} onClose={close} />}
      {dialog === 'invite' && <InviteDialog snapshot={snapshot} onClose={close} />}
      <header className="page-header section-head">
        <div>
          <h1>Team</h1>
          <p className="muted">
            {count(snapshot.members.length, 'member')} &middot;{' '}
            {count(snapshot.lanes.length, 'lane')} &middot; {count(snapshot.tasks.length, 'task')}
          </p>
        </div>
        {/* Anyone on the team can send it: it's how a friend gets started. */}
        {snapshot.invite !== null && (
          <button type="button" className="button" onClick={() => setDialog('invite')}>
            Invite your group
          </button>
        )}
      </header>

      <section aria-labelledby="members-title">
        <div className="section-head">
          <h2 id="members-title" className="section-title">
            Members
          </h2>
          {leader && (
            <button type="button" className="button" onClick={() => setDialog('add')}>
              Add member
            </button>
          )}
        </div>
        <ul className="member-grid">
          {snapshot.members.map((member) => {
            const active = activeTasks(snapshot, member.id);
            const counts = countByState(snapshot.tasks.filter((t) => t.owner === member.id));
            const latest = latestActivity(active);
            return (
              <li key={member.id} className="member-card">
                <div className="member-top">
                  <span className="avatar avatar-large" aria-hidden="true">
                    {initials(member.name)}
                  </span>
                  <div>
                    <div className="member-name">
                      {member.name}
                      {snapshot.me?.id === member.id && <span className="muted"> (you)</span>}
                    </div>
                    <div className="muted small">
                      {member.role === 'leader' ? 'Leader' : 'Member'}
                      {!member.joined && <> &middot; hasn't joined yet</>}
                      {member.github && (
                        <>
                          {' '}
                          &middot;{' '}
                          <a
                            href={`https://github.com/${member.github}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            @{member.github}
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="member-lanes">
                  {member.lanes.length > 0 ? (
                    member.lanes.map((lane) => (
                      <LaneChip key={lane} snapshot={snapshot} lane={lane} />
                    ))
                  ) : (
                    <span className="muted small">No lanes</span>
                  )}
                </div>
                <div className="member-now">
                  {active.length > 0 ? (
                    active.map((task) => <TaskLink key={task.id} task={task} onOpen={onOpen} />)
                  ) : (
                    <span className="muted small">Not on a task right now</span>
                  )}
                  {latest && (
                    <LastCommit
                      task={latest}
                      hint={
                        snapshot.me?.id === member.id
                          ? 'commit what you have'
                          : `check in with ${member.name}`
                      }
                    />
                  )}
                </div>
                <div className="muted small">
                  {counts.todo} to do &middot; {counts['in-progress'] + counts['in-review']} open
                  &middot; {counts.done} done
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="muted">
        Which lane each person owns, and the files everyone shares, are on the{' '}
        <a href="#/lanes">Lanes</a> page.
      </p>
    </div>
  );
}
