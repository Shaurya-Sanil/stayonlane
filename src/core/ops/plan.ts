// `stayonlane plan`, `plan check` and `plan apply` (docs/SPEC.md section 13):
// the leader's answers become two drafts for their AI; the plan the AI fills
// in is checked against main, then applied as one team change.

import { rm, writeFile } from 'node:fs/promises';
import { Document, visit } from 'yaml';
import { LanesError } from '../errors.js';
import { stringifyFrontmatter } from '../frontmatter.js';
import { git } from '../git.js';
import {
  ARCHIVE_DIR,
  CONTRACTS_DIR,
  PLAN_FILE,
  PLAN_REQUEST_FILE,
  PROJECT_FILE,
  TASKS_DIR,
  TEAM_DIR,
  TEAM_FILE,
  toDiskPath,
} from '../paths.js';
import { checkPlan, type PlanCheck, type PlanContext, type PlanMember } from '../plan.js';
import { SIZE_CHECKS, SIZE_PURPOSE, SIZE_TASKS, type ProjectSize } from '../size.js';
import { atCommit, workingTree, type Repo } from '../repo.js';
import { commitTeamChange, type ChangeSet, type TeamChangeOutcome } from '../team-commit.js';
import { checkMemberId, loadTeam, type FileSource, type Member, type Team } from '../team.js';
import { parseTask, taskIdFromName } from '../tasks.js';
import { fillTemplate } from '../templates.js';
import { normalizeText } from '../text.js';
import { editYaml } from '../yaml-io.js';
import { appendLane, taskIdsOnBranches, writeMember, writeTask } from './leader.js';
import { loadFreshTeam, loadTeamAndMe, mainTarget, regenerate, requireLeader } from './shared.js';

// ---------------------------------------------------------------------------
// plan: the leader's answers, written as two drafts

/** What the leader said: the idea, and everyone in the group with the work that suits them. */
export interface PlanAnswers {
  idea: string;
  /** People already on the team first, then the new ones. */
  members: PlanMember[];
  /** How big the project is, when the team hasn't said yet (saved by plan apply). */
  size?: ProjectSize;
}

export interface PlanStart {
  team: Team;
  me: Member;
  /** True if there's a .team/plan.yml already (the leader is asked before it's replaced). */
  draftExists: boolean;
}

/** Everything `plan` needs before it asks a question: leaders only. */
export async function startPlan(repo: Repo): Promise<PlanStart> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'plan the work');
  return { team, me, draftExists: (await workingTree(repo).read(PLAN_FILE)) !== null };
}

/**
 * Writes .team/plan.yml (the idea and the people; the rest empty, for the AI)
 * and .team/plan-request.md (what the AI should do). Neither is committed.
 */
export async function writePlanDraft(repo: Repo, answers: PlanAnswers): Promise<void> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'plan the work');
  checkAnswers(answers);
  const command = team.config.settings.command;
  const size = team.config.settings.size ?? answers.size ?? null;
  await writeFile(toDiskPath(repo.root, PLAN_FILE), draftText(answers, command));
  await writeFile(
    toDiskPath(repo.root, PLAN_REQUEST_FILE),
    fillTemplate('plan-request.md', {
      project: team.config.project,
      idea: answers.idea.trim(),
      people: answers.members.map((member) => personLine(member, team)).join('\n'),
      folders: folderOutline(await trackedFiles(repo)),
      existing: await existingWork(repo, team),
      command,
      size: sizeLine(size),
      tasks: SIZE_TASKS[size ?? 'unknown'],
      checks: size === null ? 'the checks this repo already has, if any.' : SIZE_CHECKS[size],
    }),
  );
}

/** "quick (an afternoon or a hackathon)", or a note when nobody said. */
function sizeLine(size: ProjectSize | null): string {
  if (size === null) {
    return 'not given';
  }
  return `${size} (${SIZE_PURPOSE[size]})`;
}

/** The CLI asks until the answers are right; this catches any other caller's mistakes. */
function checkAnswers(answers: PlanAnswers): void {
  if (answers.idea.trim() === '') {
    throw new LanesError(
      'the plan needs an idea: what are you building?',
      'answer in a sentence or two',
    );
  }
  const seen = new Set<string>();
  for (const member of answers.members) {
    checkMemberId(member.id);
    if (seen.has(member.id)) {
      throw new LanesError(
        `two people have the id "${member.id}".`,
        'give each person their own id',
      );
    }
    seen.add(member.id);
  }
}

/** The plan.yml draft: one line per person, and empty parts for the AI to fill in. */
function draftText(answers: PlanAnswers, command: string): string {
  const doc = new Document({
    version: 1,
    idea: answers.idea.trim(),
    ...(answers.size !== undefined && { size: answers.size }),
    stack: '',
    members: answers.members.map((member) => ({
      id: member.id,
      name: member.name.trim(),
      github: member.github,
      work: member.work,
    })),
    lanes: [],
    shared: [],
    contracts: [],
    tasks: [],
  });
  visit(doc, {
    Map(_key, map) {
      // Each person on one line: { id: riya, name: Riya Sharma, work: frontend }
      map.flow = map !== doc.contents;
    },
    Seq(_key, seq) {
      // "lanes: []" for the empty parts; one person per line for members.
      seq.flow = seq.items.length === 0;
    },
  });
  const header =
    `# Written by "${command} plan". Your AI fills in the rest, following ${PLAN_REQUEST_FILE}.\n` +
    `# Check it with: ${command} plan check. Nothing is shared until: ${command} plan apply\n`;
  return `${header}\n${doc.toString({ lineWidth: 0 })}`;
}

/** "- riya (Riya Sharma): frontend, design" */
function personLine(member: PlanMember, team: Team): string {
  const leader = team.members.some((m) => m.id === member.id && m.role === 'leader');
  const work = member.work ?? 'no preference given';
  return `- ${member.id} (${member.name}${leader ? ', the leader' : ''}): ${work}`;
}

/** Every file git tracks, as repo paths. */
async function trackedFiles(repo: Repo): Promise<string[]> {
  // -z: one NUL after each path, and no quoting of unusual names.
  const result = await git(repo.root, ['ls-files', '-z']);
  return result.stdout.split('\0').filter((file) => file !== '');
}

/**
 * The repo's folders, two levels deep, then its top-level files, for the AI to
 * fit lanes to. .team/ is left out: it's ours, not the project's code.
 */
export function folderOutline(files: string[], max = 60): string {
  const folders = new Map<string, { subfolders: Set<string>; files: string[] }>();
  const topFiles: string[] = [];
  for (const file of files) {
    const [first = '', second, ...deeper] = file.split('/');
    if (first === TEAM_DIR) {
      continue;
    }
    if (second === undefined) {
      topFiles.push(first);
      continue;
    }
    const folder = folders.get(first) ?? { subfolders: new Set<string>(), files: [] };
    folders.set(first, folder);
    if (deeper.length > 0) {
      folder.subfolders.add(second);
    } else {
      folder.files.push(second);
    }
  }
  const lines: string[] = [];
  for (const name of [...folders.keys()].sort()) {
    const folder = folders.get(name) ?? { subfolders: new Set<string>(), files: [] };
    lines.push(`- ${name}/${filesNote(folder.files)}`);
    for (const subfolder of [...folder.subfolders].sort()) {
      lines.push(`  - ${name}/${subfolder}/`);
    }
  }
  lines.push(...topFiles.sort().map((file) => `- ${file}`));
  if (lines.length === 0) {
    return 'No code yet: choose folders that fit the stack.';
  }
  if (lines.length > max) {
    return [...lines.slice(0, max), `- ...and ${lines.length - max} more`].join('\n');
  }
  return lines.join('\n');
}

/**
 * The files right inside a folder: their names when there are a few (in a
 * young project, "src/ (main.jsx)" says what the folder is for), else a count.
 */
function filesNote(files: string[]): string {
  if (files.length === 0) {
    return '';
  }
  return files.length <= 4 ? ` (${files.sort().join(', ')})` : ` (${files.length} files)`;
}

/** The lanes, contracts and open tasks the team has already, so the plan only adds. */
async function existingWork(repo: Repo, team: Team): Promise<string> {
  const files = workingTree(repo);
  const lines = [
    ...team.config.lanes.map(
      (lane) => `- lane ${lane.id} (${lane.owners.join(', ')}): ${lane.paths.join(', ')}`,
    ),
    ...team.contracts.map(
      (contract) => `- contract ${contract.name}${contract.summary ? `: ${contract.summary}` : ''}`,
    ),
  ];
  for (const name of (await files.list(TASKS_DIR)).filter((file) => file.endsWith('.md'))) {
    const file = `${TASKS_DIR}/${name}`;
    const task = parseTask((await files.read(file)) ?? '', file);
    lines.push(
      `- task ${task.id} ${task.title} (lane ${task.lane}${task.owner ? `, ${task.owner}` : ''})`,
    );
  }
  return lines.length > 0 ? lines.join('\n') : 'Nothing yet: this is a new team.';
}

// ---------------------------------------------------------------------------
// plan check and plan apply

export interface PlanDraftCheck {
  /** The project name, for the summary. */
  project: string;
  /** How to run stayonlane in this repo (settings.command), for messages. */
  command: string;
  check: PlanCheck;
}

/**
 * Checks .team/plan.yml against main, for `plan check`. It downloads nothing,
 * because an AI runs it again after every fix: it reads the newer of your main
 * and the last fetched one, which is what `plan apply` will build on.
 */
export async function checkPlanDraft(repo: Repo): Promise<PlanDraftCheck> {
  const fresh = await loadFreshTeam(repo, 'none');
  const text = await readDraft(repo, fresh.team);
  const branchTaskIds = await taskIdsOnBranches(repo, fresh.team);
  const context = await planContext(atCommit(repo, fresh.base), fresh.team, branchTaskIds);
  context.folders = await foldersAt(repo, fresh.base);
  return {
    project: fresh.team.config.project,
    command: fresh.team.config.settings.command,
    check: checkPlan(text, context),
  };
}

export interface ApplyPlanResult extends PlanDraftCheck {
  /** Where the commit went, or null if the leader said no at `confirm`. */
  outcome: TeamChangeOutcome | null;
}

export interface ApplyPlanOptions {
  /**
   * Called with the checked plan just before anything is saved, so the leader
   * can read the summary first. Returning false stops: nothing is applied.
   */
  confirm?: (draft: PlanDraftCheck) => Promise<boolean>;
}

/**
 * Turns the plan into members, lanes, contracts and tasks in one team change,
 * then deletes the two drafts. Leaders only.
 */
export async function applyPlan(
  repo: Repo,
  options: ApplyPlanOptions = {},
): Promise<ApplyPlanResult> {
  const { team: local, me } = await loadTeamAndMe(repo);
  requireLeader(local, me, 'apply a plan');

  // Check first against the latest main, with every teammate's task branch
  // downloaded, so a new task id can't clash with a claim made a minute ago.
  const fresh = await loadFreshTeam(repo, 'all');
  const project = fresh.team.config.project;
  const command = fresh.team.config.settings.command;
  const text = await readDraft(repo, fresh.team);
  const branchTaskIds = await taskIdsOnBranches(repo, fresh.team);
  const context = await planContext(atCommit(repo, fresh.base), fresh.team, branchTaskIds);
  context.folders = await foldersAt(repo, fresh.base);
  let check = checkPlan(text, context);
  if (options.confirm && !(await options.confirm({ project, command, check }))) {
    return { outcome: null, project, command, check };
  }

  const outcome = await commitTeamChange(repo, mainTarget(fresh.team.config.settings), {
    message: `team: apply plan (${planCounts(check)})`,
    slug: 'apply-plan',
    async apply(files) {
      // Check again on the exact main this commit builds on: if someone added a
      // lane or a task meanwhile, a clash is caught here, before anything is saved.
      const team = await loadTeam(files);
      const current = await planContext(files, team, branchTaskIds);
      check = checkPlan(text, current);
      await writePlan(files, team, check, current.projectUntouched);
      await regenerate(repo, files);
    },
  });

  // The plan is in git now (on main, or on a pull-request branch): the drafts are done.
  for (const draft of [PLAN_FILE, PLAN_REQUEST_FILE]) {
    await rm(toDiskPath(repo.root, draft), { force: true });
  }
  return { outcome, project, command, check };
}

/** "1 new member, 2 lanes, 1 contract, 5 tasks": only the parts there are some of. */
export function planCounts(check: PlanCheck): string {
  const counts: [number, string][] = [
    [check.newMembers.length, 'new member'],
    [check.plan.lanes.length, 'lane'],
    [check.plan.contracts.length, 'contract'],
    [check.plan.tasks.length, 'task'],
  ];
  return counts
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count} ${word}${count === 1 ? '' : 's'}`)
    .join(', ');
}

async function readDraft(repo: Repo, team: Team): Promise<string> {
  const text = await workingTree(repo).read(PLAN_FILE);
  if (text === null) {
    throw new LanesError(
      `there's no plan yet (${PLAN_FILE}).`,
      `${team.config.settings.command} plan   (it asks about your project and group, then writes the plan for your AI)`,
    );
  }
  return text;
}

/** Every folder in a commit (none when there's no commit yet). */
async function foldersAt(repo: Repo, rev: string | null): Promise<Set<string>> {
  if (rev === null) {
    return new Set();
  }
  const result = await git(repo.root, ['ls-tree', '-r', '-d', '--name-only', '-z', rev]);
  return new Set(result.stdout.split('\0').filter((folder) => folder !== ''));
}

/** What the plan is checked against: the team, the task ids in use, and PROJECT.md. */
async function planContext(
  files: FileSource,
  team: Team,
  branchTaskIds: string[],
): Promise<PlanContext> {
  const names = [...(await files.list(TASKS_DIR)), ...(await files.list(ARCHIVE_DIR))];
  const project = await files.read(PROJECT_FILE);
  return {
    team,
    taskIds: names.map(taskIdFromName).filter((id) => id !== null),
    branchTaskIds,
    // Still exactly what init wrote: the leader hasn't written anything of their own yet.
    projectUntouched:
      project === null ||
      normalizeText(project) === fillTemplate('PROJECT.md', { project: team.config.project }),
  };
}

/** Writes everything the plan adds, the same way the leader commands write each part. */
async function writePlan(
  files: ChangeSet,
  team: Team,
  check: PlanCheck,
  projectUntouched: boolean,
): Promise<void> {
  const { plan } = check;
  for (const member of check.newMembers) {
    writeMember(files, {
      id: member.id,
      name: member.name,
      ...(member.github !== undefined && { github: member.github }),
    });
  }
  for (const lane of plan.lanes) {
    await appendLane(files, lane);
  }
  if (check.newShared.length > 0 || plan.size !== undefined) {
    const text = (await files.read(TEAM_FILE)) ?? '';
    files.write(
      TEAM_FILE,
      editYaml(text, TEAM_FILE, (doc) => {
        for (const glob of check.newShared) {
          doc.addIn(['shared'], glob);
        }
        if (plan.size !== undefined) {
          doc.setIn(['settings', 'size'], plan.size);
        }
      }),
    );
  }
  for (const contract of plan.contracts) {
    files.write(
      `${CONTRACTS_DIR}/${contract.name}.md`,
      stringifyFrontmatter(
        {
          name: contract.name,
          provider: contract.provider,
          consumers: contract.consumers,
          summary: contract.summary,
        },
        contract.body,
      ),
    );
  }
  for (const task of plan.tasks) {
    writeTask(files, task);
  }
  if (projectUntouched) {
    files.write(
      PROJECT_FILE,
      fillTemplate('project-from-plan.md', {
        project: team.config.project,
        idea: plan.idea,
        stack: plan.stack ?? '',
      }),
    );
  }
}
