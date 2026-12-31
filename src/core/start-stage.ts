// The order of a team's start (docs/SPEC.md section 19): the plan, the
// leader's OK, the skeleton, and only then a message to send. In a trial the
// invite went out first, so the teammate would have joined to nothing. This
// file says where a team is in that order; ops/start-stage.ts reads the repo.

import { laneHome } from './generate.js';
import type { MainTasks } from './todo.js';
import type { Team } from './team.js';

export type StartStage =
  /** Nobody has work yet. */
  | { kind: 'plan' }
  /** The work is split, but these parts' folders aren't there to build in. */
  | { kind: 'skeleton'; missing: string[] }
  /** All of it is only on the leader's computer. */
  | { kind: 'push' }
  | { kind: 'ready' };

/** Where one version of main is in that order (never 'push': that takes two versions). */
export function stageOf(team: Team, tasks: MainTasks, folders: Set<string>): StartStage {
  if (tasks.done.length > 0) {
    // Work has been finished, so there's something to join, whatever its folders are called.
    return { kind: 'ready' };
  }
  if (team.config.lanes.length === 0 || tasks.open.length === 0) {
    return { kind: 'plan' };
  }
  const homes = team.config.lanes.map(laneHome).filter((home) => home !== null);
  const missing = [...new Set(homes)].filter((home) => !folders.has(home));
  return missing.length > 0 ? { kind: 'skeleton', missing } : { kind: 'ready' };
}

/** What the leader's AI does once the plan has its OK, in one paragraph. */
export function skeletonSteps(missing: string[], command: string): string {
  return (
    'build the skeleton now, on main: starter files that install and build, the shared files ' +
    `every part needs, and a placeholder file in each part's folder (missing: ${missing.join(', ')}). ` +
    `No real features. Commit it as "setup: skeleton", run git push, then: ${command} invite`
  );
}
