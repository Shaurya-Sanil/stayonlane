// The plan as the leader reads it on the board before saying OK (docs/SPEC.md
// section 19.2): who builds what and how the parts meet, in plain words. The
// terminal's tables (cli/commands/plan.ts) show the same plan for an AI.

import { readTaskBody } from './brief.js';
import { fitLines } from './invite.js';
import type { PlanCheck } from './plan.js';
import type { SnapshotPlan } from './snapshot-types.js';
import type { Team } from './team.js';

/** The team as it would be once this plan is applied. */
function teamWith({ plan, newMembers }: PlanCheck, team: Team): Team {
  return {
    config: { ...team.config, lanes: [...team.config.lanes, ...plan.lanes] },
    members: [
      ...team.members,
      ...newMembers.map((member) => ({
        id: member.id,
        name: member.name,
        role: 'member' as const,
        emails: [],
      })),
    ],
    contracts: [...team.contracts, ...plan.contracts],
  };
}

export function planPeople(check: PlanCheck, before: Team): SnapshotPlan['people'] {
  const team = teamWith(check, before);
  return team.members
    .map((member) => {
      const lanes = check.plan.lanes.filter((lane) => lane.owners.includes(member.id));
      return {
        id: member.id,
        name: member.name,
        parts: lanes.map((lane) => ({
          lane: lane.id,
          paths: lane.paths,
          notes: lane.notes ?? null,
        })),
        tasks: check.plan.tasks
          .filter((task) => task.owner === member.id)
          .map((task) => ({ title: task.title, goal: readTaskBody(task.body).goal })),
        fits: fitLines(team, lanes, false).map((line) => line.replace(/^- /, '')),
      };
    })
    .filter((person) => person.parts.length > 0 || person.tasks.length > 0);
}
