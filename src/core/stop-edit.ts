// The stop before someone else's part (docs/SPEC.md section 20.2). An AI
// tool asks us before it edits a file (cli/edit-hook.ts). On your own part
// everything is fine. On a teammate's part the AI hears "no", whose part it
// is, and what to offer its person instead. The commit hook says it too, but
// by then the work is done, and in a trial it ended up in the wrong place.
//
// This runs before every edit an AI makes: keep its imports small.

import { stat } from 'node:fs/promises';
import path from 'node:path';
import { branchMember } from './branches.js';
import { laneViolations, type LaneViolation } from './commit-check.js';
import { gitEmail } from './identity.js';
import { TASKS_DIR, TEAM_FILE } from './paths.js';
import { workingTree, type Repo } from './repo.js';
import { readState } from './state.js';
import { parseTask } from './tasks.js';
import { displayName, findMember, loadTeam, type Lane, type Member, type Team } from './team.js';

/** Lanes you may edit although they aren't yours. */
export interface Exceptions {
  /** The lanes of the tasks you're on: a leader gave you work there. */
  taskLanes: string[];
  /** Lanes whose owner agreed (`hooks allow`), as far as that still counts. */
  allowed: string[];
}

/** The first of these files that `me` shouldn't touch, or null when all are fine. */
export function firstStop(
  team: Team,
  me: Member,
  files: string[],
  { taskLanes, allowed }: Exceptions,
): LaneViolation | null {
  const hasJoined = (id: string) => (findMember(team, id)?.emails.length ?? 0) > 0;
  return (
    laneViolations(team, me.id, files).find(
      ({ lane }) =>
        !taskLanes.includes(lane.id) &&
        !allowed.includes(lane.id) &&
        // Nobody to run into yet: a leader's AI builds the skeleton in every part.
        lane.owners.some(hasJoined),
    ) ?? null
  );
}

/** What the AI reads instead of making its edit, or null when it may go on. */
export async function stopEdit(repo: Repo, absoluteFiles: string[]): Promise<string | null> {
  const files = absoluteFiles
    .map((file) => insideRepo(repo.root, file))
    .filter((file) => file !== null);
  const source = workingTree(repo);
  if (files.length === 0 || (await source.read(TEAM_FILE)) === null || (await isMerging(repo))) {
    return null; // Merging brings in everyone's work: solving a conflict isn't taking over.
  }
  const [team, email, state] = await Promise.all([
    loadTeam(source),
    gitEmail(repo),
    readState(repo),
  ]);
  const me = team.members.find((member) => email !== null && member.emails.includes(email));
  if (me === undefined) {
    return null; // Not on the team yet: join comes first, and it says so itself.
  }
  const now = Date.now();
  const stop = firstStop(team, me, files, {
    taskLanes: await lanesOfCurrentTasks(repo, me),
    allowed: Object.entries(state.allowed)
      .filter(([, until]) => Date.parse(until) > now)
      .map(([lane]) => lane),
  });
  return stop === null ? null : stopText(team, stop);
}

/** Written for the AI: what happened, and what to say to its person. */
export function stopText(team: Team, { file, lane }: LaneViolation): string {
  const { command } = team.config.settings;
  const owners = ownerNames(team, lane);
  return [
    `Stopped before the edit: ${file} is ${owners}'s part (${lane.id}), and nothing was changed.`,
    "Don't make this edit another way, such as with a shell command.",
    `Tell your person it's ${owners}'s part, and offer both ways on:`,
    `- ask ${owners} for it: ${command} request ${lane.id} "<what, so that ${owners} understands it>"`,
    '- or get what they want inside their own part.',
    `Only if your person says ${owners} already agreed: ${command} hooks allow ${lane.id}   (then edit again)`,
  ].join('\n');
}

export function ownerNames(team: Team, lane: Lane): string {
  return lane.owners.map((id) => displayName(team, id)).join(' and ');
}

/** The lanes of the tasks you're working on: a leader may have given you one elsewhere. */
async function lanesOfCurrentTasks(repo: Repo, me: Member): Promise<string[]> {
  if (branchMember(repo.branch) !== me.id) {
    return [];
  }
  const source = workingTree(repo);
  const files = (await source.list(TASKS_DIR)).filter((name) => name.endsWith('.md'));
  const texts = await Promise.all(files.map((name) => source.read(`${TASKS_DIR}/${name}`)));
  return texts
    .map((text, i) => parseTask(text ?? '', files[i] ?? ''))
    .filter((task) => task.owner === me.id && task.status === 'in-progress')
    .map((task) => task.lane);
}

/** "E:\\app\\src\\Menu.tsx" -> "src/Menu.tsx", or null for a file outside the project. */
function insideRepo(root: string, file: string): string | null {
  const relative = path.relative(root, path.resolve(root, file));
  return relative === '' || relative.startsWith('..') || path.isAbsolute(relative)
    ? null
    : relative.split(path.sep).join('/');
}

async function isMerging(repo: Repo): Promise<boolean> {
  return stat(path.join(repo.commonDir, 'MERGE_HEAD')).then(
    () => true,
    () => false,
  );
}
