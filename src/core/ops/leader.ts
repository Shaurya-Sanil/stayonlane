// The leader's commands: member add and remove, lane add, task new, assign
// (docs/SPEC.md section 6.1). Each one is a single team change.

import { isMap, isScalar, isSeq } from 'yaml';
import { budgetFor } from '../budgets.js';
import { LanesError } from '../errors.js';
import { readBlobs } from '../git.js';
import { notOwnerWarning, overlapWarning, overlappingLanes } from '../lanes.js';
import { ARCHIVE_DIR, CONTRACTS_DIR, TASKS_DIR, TEAM_FILE, memberFile } from '../paths.js';
import { listRefs, remoteUrl, type Repo } from '../repo.js';
import { commitTeamChange, type ChangeSet, type TeamChangeOutcome } from '../team-commit.js';
import {
  checkMemberId,
  displayName,
  findLane,
  findMember,
  loadTeam,
  type Lane,
  type Team,
} from '../team.js';
import {
  nextTaskId,
  parseTask,
  serializeTask,
  taskBranch,
  taskFileName,
  taskIdFromName,
  type Task,
} from '../tasks.js';
import { fillTemplate } from '../templates.js';
import { estimateTokens, slugify } from '../text.js';
import { checkId, editYaml, inlineListsNode, stringifyYaml } from '../yaml-io.js';
import { fetchEverything, loadTeamAndMe, mainTarget, regenerate, requireLeader } from './shared.js';

/** What a leader command did: where the change went, plus anything worth a warning. */
export interface LeaderResult {
  outcome: TeamChangeOutcome;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// member add

export interface AddMemberOptions {
  id: string;
  name: string;
  email?: string;
  github?: string;
  leader?: boolean;
}

export async function addMember(repo: Repo, options: AddMemberOptions): Promise<LeaderResult> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'add members');
  checkMemberId(options.id);
  const email = options.email?.trim().toLowerCase();

  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), {
    message: `team: add member ${options.id}`,
    slug: `add-member-${options.id}`,
    async apply(files) {
      const current = await loadTeam(files);
      if (findMember(current, options.id)) {
        throw new LanesError(
          `there's already a member called "${options.id}".`,
          `pick another id, or edit ${memberFile(options.id)}`,
        );
      }
      const owner = current.members.find((member) => email && member.emails.includes(email));
      if (owner) {
        throw new LanesError(
          `${email} already belongs to ${owner.id}.`,
          'leave out --email, or use a different one',
        );
      }
      writeMember(files, { ...options, ...(email !== undefined && { email }) });
      await regenerate(repo, files);
    },
  });
  return { outcome, warnings: [] };
}

// ---------------------------------------------------------------------------
// member remove

export interface RemoveMemberResult extends LeaderResult {
  /** Their to-do tasks, which now have no owner. */
  unassigned: string[];
}

/**
 * Takes someone off the team: their member file goes, their to-do tasks stay
 * for others, and git history keeps their commits (the report still counts
 * them). It refuses when work would be lost or a lane would have no owner.
 */
export async function removeMember(repo: Repo, memberId: string): Promise<RemoveMemberResult> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'remove members');
  if (me?.id === memberId) {
    throw new LanesError(
      "you can't remove yourself.",
      'ask another leader to run it (or make someone else a leader first)',
    );
  }
  const { settings } = team.config;
  // Download teammates' task branches, so a task started a minute ago counts.
  if ((await remoteUrl(repo, settings.remote)) !== null) {
    await fetchEverything(repo, settings.remote);
  }

  const unassigned: string[] = [];
  const outcome = await commitTeamChange(repo, mainTarget(settings), {
    message: `team: remove member ${memberId}`,
    slug: `remove-member-${memberId}`,
    async apply(files) {
      unassigned.length = 0;
      const current = await loadTeam(files);
      requireMembers(current, [memberId]);
      const name = displayName(current, memberId);

      const alone = current.config.lanes.filter(
        (lane) => lane.owners.length === 1 && lane.owners[0] === memberId,
      );
      if (alone.length > 0) {
        const ids = alone.map((lane) => lane.id).join(', ');
        throw new LanesError(
          `${name} is the only owner of lane ${ids}, which would have nobody.`,
          `give it another owner in ${TEAM_FILE} (its owners: line), or remove the lane, then run this again`,
        );
      }

      // Only task files (the folder also holds a .gitkeep).
      const taskFiles = (await files.list(TASKS_DIR)).filter(
        (name) => name.endsWith('.md') && taskIdFromName(name) !== null,
      );
      for (const fileName of taskFiles) {
        const path = `${TASKS_DIR}/${fileName}`;
        const task = parseTask((await files.read(path)) ?? '', path);
        const startedBy = await startedOnBranch(repo, current, fileName);
        const theirs = task.owner === memberId;
        // Their branch counts unless main has since given the task to someone else.
        const startedByThem = startedBy === memberId && (theirs || task.owner === undefined);
        if (startedByThem || (theirs && task.status !== 'todo')) {
          throw new LanesError(
            `${name} has ${task.id} ${task.title} in progress.`,
            `give it to someone first: ${settings.command} assign ${task.id} <member> --force`,
          );
        }
        if (theirs) {
          // No owner: anyone in the lane can claim it with start.
          const unowned: Task = { ...task };
          delete unowned.owner;
          files.write(path, serializeTask(unowned));
          unassigned.push(task.id);
        }
      }

      const shared = current.config.lanes.filter((lane) => lane.owners.includes(memberId));
      if (shared.length > 0) {
        const text = (await files.read(TEAM_FILE)) ?? '';
        files.write(
          TEAM_FILE,
          editYaml(text, TEAM_FILE, (doc) => dropOwner(doc, memberId)),
        );
      }
      files.remove(memberFile(memberId));
      await regenerate(repo, files);
    },
  });
  return { outcome, warnings: [], unassigned };
}

/** Takes `memberId` out of every lane's owners: list, keeping the rest of team.yml as written. */
function dropOwner(doc: Parameters<Parameters<typeof editYaml>[2]>[0], memberId: string): void {
  const lanes = doc.get('lanes', true);
  if (!isSeq(lanes)) {
    return;
  }
  for (const lane of lanes.items) {
    const owners = isMap(lane) ? lane.get('owners', true) : null;
    if (!isSeq(owners)) {
      continue;
    }
    const index = owners.items.findIndex((item) => isScalar(item) && item.value === memberId);
    if (index >= 0) {
      owners.delete(index);
    }
  }
}

/**
 * Writes a new member's file. `member add` and `plan apply` both use it, so a
 * member file looks the same whichever way it was made. The email, if any,
 * must already be lowercase.
 */
export function writeMember(files: ChangeSet, member: AddMemberOptions): void {
  files.write(
    memberFile(member.id),
    stringifyYaml({
      name: member.name.trim(),
      role: member.leader ? 'leader' : 'member',
      emails: member.email ? [member.email] : [],
      github: member.github,
    }),
  );
}

// ---------------------------------------------------------------------------
// lane add

export interface AddLaneOptions {
  id: string;
  paths: string[];
  owners: string[];
  notes?: string;
  rules?: string[];
  home?: string;
}

export async function addLane(repo: Repo, options: AddLaneOptions): Promise<LeaderResult> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'add lanes');
  checkId(options.id, 'lane id', { file: TEAM_FILE }, 'auth');
  if (options.paths.length === 0) {
    throw new LanesError('a lane needs at least one path.', 'add --paths "src/your-folder/**"');
  }
  if (options.owners.length === 0) {
    throw new LanesError('a lane needs an owner.', 'add --owner <member id>');
  }
  const warnings: string[] = [];

  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), {
    message: `team: add lane ${options.id}`,
    slug: `add-lane-${options.id}`,
    async apply(files) {
      warnings.length = 0;
      const current = await loadTeam(files);
      if (findLane(current, options.id)) {
        throw new LanesError(
          `there's already a lane called "${options.id}".`,
          `pick another id, or edit ${TEAM_FILE}`,
        );
      }
      requireMembers(current, options.owners);
      for (const other of overlappingLanes(current.config.lanes, options.paths)) {
        warnings.push(overlapWarning(options.id, other, TEAM_FILE));
      }
      await appendLane(files, options);
      await regenerate(repo, files);
    },
  });
  return { outcome, warnings };
}

/** Adds a lane at the end of team.yml's lanes. `lane add` and `plan apply` both use it. */
export async function appendLane(files: ChangeSet, options: AddLaneOptions): Promise<void> {
  // Keys in a fixed order, and only the optional ones that are set.
  const lane: Record<string, unknown> = {
    id: options.id,
    owners: options.owners,
    paths: options.paths,
  };
  if (options.home) {
    lane.home = options.home;
  }
  if (options.rules && options.rules.length > 0) {
    lane.rules = options.rules;
  }
  if (options.notes) {
    lane.notes = options.notes;
  }

  const text = (await files.read(TEAM_FILE)) ?? '';
  files.write(
    TEAM_FILE,
    editYaml(text, TEAM_FILE, (doc) => {
      const lanes = doc.get('lanes', true);
      // `lanes: []` is written inline; switch to one-lane-per-block style
      // when the first lane is added, so the file stays easy to read.
      if (isSeq(lanes)) {
        lanes.flow = false;
      }
      doc.addIn(['lanes'], inlineListsNode(doc, lane));
    }),
  );
}

// ---------------------------------------------------------------------------
// task new

export interface NewTaskOptions {
  title: string;
  lane: string;
  owner?: string;
  goal?: string;
  dependsOn?: string[];
  contracts?: string[];
  /** Whose idea it was (set by `inbox accept`). */
  from?: string;
  /** The whole body, instead of the Goal/Acceptance template (for tasks that bring their own). */
  body?: string;
}

export interface NewTaskResult extends LeaderResult {
  id: string;
  file: string;
}

export async function newTask(repo: Repo, options: NewTaskOptions): Promise<NewTaskResult> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'add tasks');
  const title = options.title.trim();
  if (title === '' || title.length > 80) {
    throw new LanesError(
      'a task title should be 1-80 characters.',
      'use a short title, e.g. "Login page"',
    );
  }
  const warnings: string[] = [];
  const branchIds = await taskIdsOnBranches(repo, team);
  let created = { id: '', file: '' };

  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), {
    message: `team: add task ${title}`,
    slug: `add-task-${slugify(title, 30)}`,
    async apply(files) {
      warnings.length = 0;
      created = await addTask(files, branchIds, { ...options, title }, warnings);
    },
  });
  return { outcome, warnings, ...created };
}

/**
 * Adds one task inside a team change: checks the lane, owner, dependencies and
 * contracts, picks the next free id, and writes the file. `task new` and
 * `inbox accept` both use it, so their tasks look the same.
 */
export async function addTask(
  files: ChangeSet,
  branchIds: string[],
  options: NewTaskOptions,
  warnings: string[],
): Promise<{ id: string; file: string }> {
  const current = await loadTeam(files);
  const lane = requireLane(current, options.lane);
  if (options.owner !== undefined) {
    requireMembers(current, [options.owner]);
    warnIfNotOwner(lane, options.owner, warnings);
  }
  const taskNames = await files.list(TASKS_DIR);
  const archiveNames = await files.list(ARCHIVE_DIR);
  const knownIds = [...taskNames, ...archiveNames].map(taskIdFromName).filter((id) => id !== null);
  for (const dependency of options.dependsOn ?? []) {
    if (!knownIds.includes(dependency)) {
      throw new LanesError(
        `task ${dependency} (in --depends) doesn't exist.`,
        'npx stayonlane status   (to see task ids)',
      );
    }
  }
  const contractNames = (await files.list(CONTRACTS_DIR)).map((name) => name.replace(/.md$/, ''));
  for (const contract of options.contracts ?? []) {
    if (!contractNames.includes(contract)) {
      throw new LanesError(
        `contract "${contract}" doesn't exist in ${CONTRACTS_DIR}/.`,
        `create ${CONTRACTS_DIR}/${contract}.md first, or leave out --contracts`,
      );
    }
  }

  const id = nextTaskId([...knownIds, ...branchIds]);
  const task: Task = {
    id,
    title: options.title,
    lane: lane.id,
    status: 'todo',
    dependsOn: options.dependsOn ?? [],
    contracts: options.contracts ?? [],
    body:
      options.body ??
      fillTemplate('task-body.md', {
        goal: options.goal?.trim() || 'TODO: one sentence on what this task delivers.',
        acceptance: 'TODO: how we know it works',
      }),
    ...(options.owner !== undefined && { owner: options.owner }),
    ...(options.from !== undefined && { from: options.from }),
  };
  const budget = budgetFor(current.config.settings.budgets, 'task');
  if (estimateTokens(serializeTask(task)) > budget) {
    warnings.push(`the task file is over its ${budget}-token budget; shorten the goal.`);
  }
  return { id, file: writeTask(files, task) };
}

/** Writes a new task file and returns its path. `task new` and `plan apply` both use it. */
export function writeTask(files: ChangeSet, task: Task): string {
  const file = `${TASKS_DIR}/${taskFileName(task.id, task.title)}`;
  files.write(file, serializeTask(task));
  return file;
}

/** Task ids mentioned in task branch names (local and fetched), so a new id never clashes. */
export async function taskIdsOnBranches(repo: Repo, team: Team): Promise<string[]> {
  const refs = await listRefs(repo, [
    'refs/heads/lanes/',
    `refs/remotes/${team.config.settings.remote}/lanes/`,
  ]);
  return refs.map((ref) => taskIdFromName(ref.name)).filter((id) => id !== null);
}

// ---------------------------------------------------------------------------
// assign

export interface AssignOptions {
  taskId: string;
  memberId: string;
  /** Reassign even if someone else has already started it. */
  force?: boolean;
}

export async function assignTask(repo: Repo, options: AssignOptions): Promise<LeaderResult> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'assign tasks');
  const warnings: string[] = [];
  // Download teammates' task branches, so a claim made a minute ago counts.
  // Offline, we go with what we have.
  if ((await remoteUrl(repo, team.config.settings.remote)) !== null) {
    await fetchEverything(repo, team.config.settings.remote);
  }

  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), {
    message: `team: assign ${options.taskId} to ${options.memberId}`,
    slug: `assign-${options.taskId.toLowerCase()}`,
    async apply(files) {
      warnings.length = 0;
      const current = await loadTeam(files);
      requireMembers(current, [options.memberId]);
      const fileName = await findTaskFile(files, options.taskId);
      const path = `${TASKS_DIR}/${fileName}`;
      const task = parseTask((await files.read(path)) ?? '', path);

      const startedBy = await startedOnBranch(repo, current, fileName);
      if (startedBy !== null && startedBy !== options.memberId && !options.force) {
        throw new LanesError(
          `${task.id} is already in progress by ${startedBy}.`,
          `talk to them first; to reassign anyway: npx stayonlane assign ${task.id} ${options.memberId} --force`,
        );
      }
      const lane = findLane(current, task.lane);
      if (lane) {
        warnIfNotOwner(lane, options.memberId, warnings);
      }
      files.write(path, serializeTask({ ...task, owner: options.memberId }));
    },
  });
  return { outcome, warnings };
}

/** The file name of an open task, or a helpful error (done tasks can't be changed). */
export async function findTaskFile(files: ChangeSet, taskId: string): Promise<string> {
  const matches = (names: string[]) => names.find((name) => taskIdFromName(name) === taskId);
  const open = matches(await files.list(TASKS_DIR));
  if (open !== undefined) {
    return open;
  }
  if (matches(await files.list(ARCHIVE_DIR)) !== undefined) {
    throw new LanesError(`${taskId} is already done.`, 'create a new task for follow-up work');
  }
  throw new LanesError(`there's no task ${taskId}.`, 'npx stayonlane status   (to see task ids)');
}

/** Who owns the task on its task branch (if anyone has started it). */
async function startedOnBranch(repo: Repo, team: Team, fileName: string): Promise<string | null> {
  const branch = taskBranch(fileName);
  const refs = await listRefs(repo, [
    `refs/heads/${branch}`,
    `refs/remotes/${team.config.settings.remote}/${branch}`,
  ]);
  if (refs.length === 0) {
    return null;
  }
  const specs = refs.map((ref) => `${ref.oid}:${TASKS_DIR}/${fileName}`);
  for (const text of (await readBlobs(repo.root, specs)).values()) {
    if (text !== null) {
      return parseTask(text, fileName).owner ?? null;
    }
  }
  return null;
}

function requireLane(team: Team, laneId: string): Lane {
  const lane = findLane(team, laneId);
  if (!lane) {
    const ids = team.config.lanes.map((candidate) => candidate.id);
    throw new LanesError(
      `there's no lane called "${laneId}".`,
      ids.length > 0
        ? `use one of: ${ids.join(', ')}`
        : 'add one first: npx stayonlane lane add <id> --paths "src/x/**" --owner <member>',
    );
  }
  return lane;
}

function requireMembers(team: Team, ids: string[]): void {
  for (const id of ids) {
    if (!findMember(team, id)) {
      throw new LanesError(
        `"${id}" isn't a team member.`,
        `npx stayonlane member add ${id} --name "<their name>"`,
      );
    }
  }
}

function warnIfNotOwner(lane: Lane, memberId: string, warnings: string[]): void {
  const warning = notOwnerWarning(lane, memberId, TEAM_FILE);
  if (warning !== null) {
    warnings.push(warning);
  }
}
