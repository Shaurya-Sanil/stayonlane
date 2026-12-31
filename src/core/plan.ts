// Planning the work with your AI (docs/SPEC.md section 13). The leader's AI
// fills in .team/plan.yml; this file reads it and checks it against the team.
//
// Unlike the rest of core, it finds every problem at once instead of stopping
// at the first: an AI (or a person) fixes a plan faster from one full list.
// Each problem names its line in plan.yml, so it's easy to find.

import { LineCounter, parseDocument, type Document } from 'yaml';
import { budgetFor } from './budgets.js';
import { LanesError } from './errors.js';
import { notOwnerWarning, overlapWarning, overlappingLanes } from './lanes.js';
import { laneHome } from './generate.js';
import { PLAN_FILE, PLAN_REQUEST_FILE, PROJECT_FILE } from './paths.js';
import { PROJECT_SIZES, isProjectSize, type ProjectSize } from './size.js';
import type { Lane, Team } from './team.js';
import { isTaskId, nextTaskId, serializeTask, type Task } from './tasks.js';
import { fillTemplate } from './templates.js';
import { estimateTokens, normalizeText } from './text.js';
import { ID_PATTERN, type YamlObject } from './yaml-io.js';

export interface PlanMember {
  id: string;
  name: string;
  github?: string;
  /** The kind of work that suits them. Only for the AI: never saved. */
  work?: string;
}

export interface PlanContract {
  name: string;
  provider: string;
  consumers: string[];
  summary: string;
  body: string;
}

/** A checked plan, ready to apply. */
export interface Plan {
  idea: string;
  stack?: string;
  /** How big the project is, for a team that hasn't said yet (section 18.1). */
  size?: ProjectSize;
  /** Everyone the plan names, including people already on the team. */
  members: PlanMember[];
  lanes: Lane[];
  shared: string[];
  contracts: PlanContract[];
  /** With their real ids, in the order the plan lists them; depends_on uses ids too. */
  tasks: Task[];
}

export interface PlanCheck {
  plan: Plan;
  /** Members not on the team yet: plan apply adds them. */
  newMembers: PlanMember[];
  /** Shared globs not in team.yml yet. */
  newShared: string[];
  warnings: string[];
}

/** What a plan is checked against. */
export interface PlanContext {
  team: Team;
  /** Ids of the tasks that exist, open or done: a plan's task may depend on them. */
  taskIds: string[];
  /** Ids seen on task branches: new tasks must not reuse them either. */
  branchTaskIds: string[];
  /** True if PROJECT.md is still the file init wrote, so plan apply may fill it in. */
  projectUntouched: boolean;
  /**
   * Every folder on main, so a lane whose folder isn't there yet can be
   * flagged: the skeleton should come before the invites. Left out, no check.
   */
  folders?: Set<string>;
}

// The fields each part of the plan may have. Anything else is reported, because
// a typo like "depends:" would otherwise be dropped without a word.
const FIELDS = {
  plan: ['version', 'idea', 'size', 'stack', 'members', 'lanes', 'shared', 'contracts', 'tasks'],
  member: ['id', 'name', 'github', 'work'],
  lane: ['id', 'owners', 'paths', 'home', 'notes'],
  contract: ['name', 'provider', 'consumers', 'summary', 'body'],
  task: ['ref', 'title', 'lane', 'owner', 'goal', 'acceptance', 'depends_on', 'contracts'],
};

/** At most this many problems are listed; the rest are counted. */
const MAX_SHOWN = 20;

/**
 * Reads plan.yml and checks it against the team. Returns the plan, ready to
 * apply, or throws one LanesError that lists every problem with its line.
 */
export function checkPlan(text: string, context: PlanContext): PlanCheck {
  const command = context.team.config.settings.command;
  const lines = new LineCounter();
  const doc = parseDocument(normalizeText(text), { lineCounter: lines });
  const syntaxError = doc.errors[0];
  if (syntaxError) {
    // Nothing else can be checked until the YAML itself reads.
    const line = syntaxError.linePos?.[0].line ?? 1;
    const reason = (syntaxError.message.split('\n')[0] ?? '').replace(
      / at line \d+, column \d+:?$/,
      '',
    );
    throw problemsError([`line ${line}: this isn't valid YAML (${reason}).`], command);
  }

  const reader = new PlanReader(doc, lines);
  if (!isObject(reader.root)) {
    // An empty file, or a list: say what it should look like, not every missing field.
    throw problemsError(
      ['line 1: the plan should be "key: value" lines, starting with: version: 1'],
      command,
    );
  }
  const plan = readPlan(reader, reader.root, context);
  if (reader.problems.length > 0) {
    throw problemsError(reader.sortedProblems(), command);
  }
  return {
    plan,
    newMembers: plan.members.filter(
      (member) => !context.team.members.some((existing) => existing.id === member.id),
    ),
    newShared: plan.shared.filter((glob) => !context.team.config.shared.includes(glob)),
    warnings: planWarnings(plan, context),
  };
}

function problemsError(problems: string[], command: string): LanesError {
  const shown = problems.slice(0, MAX_SHOWN).map((problem) => `  ${problem}`);
  if (problems.length > MAX_SHOWN) {
    shown.push(`  ...and ${problems.length - MAX_SHOWN} more.`);
  }
  const count = problems.length === 1 ? 'a problem' : `${problems.length} problems`;
  return new LanesError(
    `${PLAN_FILE} has ${count}:\n${shown.join('\n')}`,
    `correct ${problems.length === 1 ? 'it' : 'them'} in ${PLAN_FILE}, then run: ${command} plan check`,
  );
}

// ---------------------------------------------------------------------------
// Reading the plan, one part at a time

function readPlan(reader: PlanReader, root: YamlObject, context: PlanContext): Plan {
  const { team } = context;
  reader.knownFields(root, [], 'the plan', FIELDS.plan);
  if (root.version !== 1) {
    reader.report(['version'], 'the plan: "version" should be 1.');
  }
  const idea = reader.text(root, [], 'idea', 'the plan', { required: true }) ?? '';
  const stack = reader.text(root, [], 'stack', 'the plan');
  const size = reader.text(root, [], 'size', 'the plan');
  if (size !== undefined && !isProjectSize(size)) {
    reader.report(['size'], `the plan: "size" should be one of ${PROJECT_SIZES.join(', ')}.`);
  }

  const members = readMembers(reader, root);
  const memberIds = unique([
    ...team.members.map((member) => member.id),
    ...members.map((m) => m.id),
  ]);
  const lanes = readLanes(reader, root, team, memberIds);
  const allLanes = [...team.config.lanes, ...lanes];
  const laneIds = allLanes.map((lane) => lane.id);

  const shared = reader.list(root, [], 'shared', 'the plan');
  shared.forEach((glob, index) => {
    const problem = pathProblem(glob);
    if (problem !== null) {
      reader.report(['shared', index], `shared path "${glob}" ${problem}.`);
    }
  });

  const contracts = readContracts(reader, root, team, laneIds);
  const contractNames = [
    ...team.contracts.map((contract) => contract.name),
    ...contracts.map((c) => c.name),
  ];
  const tasks = readTasks(reader, root, context, { allLanes, memberIds, contractNames });

  if (lanes.length === 0 && tasks.length === 0) {
    reader.report(
      ['lanes'],
      `the plan has no lanes and no tasks yet: your AI hasn't filled it in (it follows ${PLAN_REQUEST_FILE}).`,
    );
  }

  return {
    idea,
    ...(stack !== undefined && { stack }),
    ...(size !== undefined && isProjectSize(size) && { size }),
    members,
    lanes,
    shared: unique(shared),
    contracts,
    tasks,
  };
}

function readMembers(reader: PlanReader, root: YamlObject): PlanMember[] {
  const members: PlanMember[] = [];
  for (const { object, path, label } of reader.items(root, 'members', 'member', 'id', true)) {
    reader.knownFields(object, path, label, FIELDS.member);
    const id = reader.id(object, path, 'id', label);
    const name = reader.text(object, path, 'name', label, { required: true });
    const github = reader.text(object, path, 'github', label);
    const work = reader.text(object, path, 'work', label, { max: 80 });
    if (id === undefined || name === undefined) {
      continue;
    }
    if (members.some((member) => member.id === id)) {
      reader.report([...path, 'id'], `${label}: there are two members called "${id}".`);
      continue;
    }
    members.push({
      id,
      name,
      ...(github !== undefined && { github }),
      ...(work !== undefined && { work }),
    });
  }
  return members;
}

function readLanes(reader: PlanReader, root: YamlObject, team: Team, memberIds: string[]): Lane[] {
  const lanes: Lane[] = [];
  for (const { object, path, label } of reader.items(root, 'lanes', 'lane', 'id')) {
    reader.knownFields(object, path, label, FIELDS.lane);
    const id = reader.id(object, path, 'id', label);
    const owners = reader.list(object, path, 'owners', label, { required: true });
    const paths = reader.list(object, path, 'paths', label, { required: true });
    const home = reader.text(object, path, 'home', label);
    const notes = reader.text(object, path, 'notes', label);

    reader.mustExist(
      owners,
      memberIds,
      [...path, 'owners'],
      label,
      'owner',
      "isn't a member",
      'members',
    );
    paths.forEach((glob, index) => {
      const problem = pathProblem(glob);
      if (problem !== null) {
        reader.report([...path, 'paths', index], `${label}: path "${glob}" ${problem}.`);
      }
    });
    const homeProblem = home === undefined ? null : pathProblem(home);
    if (homeProblem !== null) {
      reader.report([...path, 'home'], `${label}: home "${home}" ${homeProblem}.`);
    }
    if (id === undefined) {
      continue;
    }
    if (team.config.lanes.some((lane) => lane.id === id)) {
      reader.report(
        [...path, 'id'],
        `${label}: the team already has a lane called "${id}"; pick another id.`,
      );
      continue;
    }
    if (lanes.some((lane) => lane.id === id)) {
      reader.report([...path, 'id'], `${label}: there are two lanes called "${id}".`);
      continue;
    }
    lanes.push({
      id,
      owners,
      paths,
      rules: [],
      ...(home !== undefined && { home: home.replace(/\/+$/, '') }),
      ...(notes !== undefined && { notes }),
    });
  }
  return lanes;
}

function readContracts(
  reader: PlanReader,
  root: YamlObject,
  team: Team,
  laneIds: string[],
): PlanContract[] {
  const contracts: PlanContract[] = [];
  for (const { object, path, label } of reader.items(root, 'contracts', 'contract', 'name')) {
    reader.knownFields(object, path, label, FIELDS.contract);
    const name = reader.id(object, path, 'name', label);
    const provider = reader.text(object, path, 'provider', label, { required: true });
    const consumers = reader.list(object, path, 'consumers', label, { required: true });
    const summary = reader.text(object, path, 'summary', label, { required: true, max: 80 });
    const body = reader.text(object, path, 'body', label, { required: true });

    if (provider !== undefined) {
      reader.mustExist(
        [provider],
        laneIds,
        [...path, 'provider'],
        label,
        'provider',
        "isn't a lane",
        'lanes',
      );
    }
    reader.mustExist(
      consumers,
      laneIds,
      [...path, 'consumers'],
      label,
      'consumer',
      "isn't a lane",
      'lanes',
    );
    if (
      name === undefined ||
      provider === undefined ||
      summary === undefined ||
      body === undefined
    ) {
      continue;
    }
    if (team.contracts.some((contract) => contract.name === name)) {
      reader.report(
        [...path, 'name'],
        `${label}: the team already has a contract called "${name}"; pick another name.`,
      );
      continue;
    }
    if (contracts.some((contract) => contract.name === name)) {
      reader.report([...path, 'name'], `${label}: there are two contracts called "${name}".`);
      continue;
    }
    contracts.push({ name, provider, consumers, summary, body });
  }
  return contracts;
}

interface Known {
  allLanes: Lane[];
  memberIds: string[];
  contractNames: string[];
}

function readTasks(
  reader: PlanReader,
  root: YamlObject,
  context: PlanContext,
  known: Known,
): Task[] {
  const items = reader.items(root, 'tasks', 'task', 'title');
  // Every ref in the plan, so a task that depends on one listed below it gets a clear message.
  const allRefs = items.map(({ object }) => object.ref).filter((ref) => typeof ref === 'string');
  const taken = [...context.taskIds, ...context.branchTaskIds];
  const idOfRef = new Map<string, string>();
  // Who owns each task above, by ref, and whose first task we've seen: a
  // person's first task must not wait on anyone else's (section 18.2).
  const above = new Map<string, TaskAbove>();
  const hasFirstTask = new Set<string>();
  const tasks: Task[] = [];

  for (const { object, path, label } of items) {
    reader.knownFields(object, path, label, FIELDS.task);
    const ref = reader.id(object, path, 'ref', label);
    const title = reader.text(object, path, 'title', label, { required: true, max: 80 });
    const lane = reader.text(object, path, 'lane', label, { required: true });
    const owner = reader.text(object, path, 'owner', label);
    const goal = reader.text(object, path, 'goal', label, { required: true });
    const acceptance = reader.list(object, path, 'acceptance', label, { required: true });
    const dependsOn = reader.list(object, path, 'depends_on', label);
    const contracts = reader.list(object, path, 'contracts', label);

    const laneIds = known.allLanes.map((candidate) => candidate.id);
    if (lane !== undefined) {
      reader.mustExist([lane], laneIds, [...path, 'lane'], label, 'lane', "doesn't exist", 'lanes');
    }
    if (owner !== undefined) {
      reader.mustExist(
        [owner],
        known.memberIds,
        [...path, 'owner'],
        label,
        'owner',
        "isn't a member",
        'members',
      );
    }
    reader.mustExist(
      contracts,
      known.contractNames,
      [...path, 'contracts'],
      label,
      'contract',
      "doesn't exist",
      'contracts',
    );

    const dependencyIds: string[] = [];
    dependsOn.forEach((dependency, index) => {
      const where = [...path, 'depends_on', index];
      if (isTaskId(dependency)) {
        if (context.taskIds.includes(dependency)) {
          dependencyIds.push(dependency);
        } else {
          reader.report(where, `${label}: depends on ${dependency}, which doesn't exist.`);
        }
      } else if (idOfRef.has(dependency)) {
        dependencyIds.push(idOfRef.get(dependency) ?? dependency);
      } else if (allRefs.includes(dependency)) {
        // Only tasks listed above can be depended on, so dependencies never go round in a circle.
        reader.report(
          where,
          `${label}: depends on "${dependency}", which is listed below it; move "${dependency}" above this task.`,
        );
      } else {
        reader.report(
          where,
          `${label}: depends on "${dependency}", which isn't a task in the plan.`,
        );
      }
    });

    if (owner !== undefined && !hasFirstTask.has(owner)) {
      hasFirstTask.add(owner);
      waitsOnSomeoneElse(reader, path, label, owner, dependsOn, above);
    }

    if (ref === undefined || title === undefined || lane === undefined || goal === undefined) {
      continue;
    }
    if (idOfRef.has(ref)) {
      reader.report([...path, 'ref'], `${label}: there are two tasks with the ref "${ref}".`);
      continue;
    }
    const id = nextTaskId([...taken, ...idOfRef.values()]);
    idOfRef.set(ref, id);
    above.set(ref, { title, owner });
    tasks.push({
      id,
      title,
      lane,
      status: 'todo',
      dependsOn: unique(dependencyIds),
      contracts: unique(contracts),
      body: fillTemplate('task-body.md', { goal, acceptance: acceptance.join('\n- ') }),
      ...(owner !== undefined && { owner }),
    });
  }
  return tasks;
}

/**
 * In Shaurya's trial the teammate waited 23 minutes for the leader's scaffold
 * task, then again for the design task. So a person's first task may not
 * wait on a task someone else owns: a contract lets both start at once, and
 * the leader's AI builds the skeleton before anyone joins.
 */
/** A task listed above the one being read, as the first-task rule needs it. */
interface TaskAbove {
  title: string;
  owner: string | undefined;
}

function waitsOnSomeoneElse(
  reader: PlanReader,
  path: YamlPath,
  label: string,
  owner: string,
  dependsOn: string[],
  above: Map<string, TaskAbove>,
): void {
  for (const dependency of dependsOn) {
    const other = above.get(dependency);
    // An unowned task doesn't count: nobody's waiting on a particular person.
    if (other?.owner !== undefined && other.owner !== owner) {
      reader.report(
        [...path, 'depends_on'],
        `${label}: it's ${owner}'s first task and waits on "${other.title}" (${other.owner}'s): nobody's first task may wait on someone else. Let both build against a contract, or give ${owner} another task first.`,
      );
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Warnings: the plan can be applied, but the leader should know.

function planWarnings(plan: Plan, context: PlanContext): string[] {
  const { team } = context;
  const warnings: string[] = [];
  const settings = team.config.settings;
  const allLanes = [...team.config.lanes, ...plan.lanes];

  const earlier: Lane[] = [...team.config.lanes];
  for (const lane of plan.lanes) {
    for (const other of overlappingLanes(earlier, lane.paths)) {
      warnings.push(overlapWarning(lane.id, other, PLAN_FILE));
    }
    earlier.push(lane);
    const notesBudget = budgetFor(settings.budgets, 'laneAgents');
    if (lane.notes !== undefined && estimateTokens(lane.notes) > notesBudget) {
      warnings.push(
        `lane ${lane.id}: its notes are over the ${notesBudget}-token budget; shorten them.`,
      );
    }
  }

  for (const member of plan.members) {
    const ownsLane = allLanes.some((lane) => lane.owners.includes(member.id));
    const hasTask = plan.tasks.some((task) => task.owner === member.id);
    if (!ownsLane && !hasTask) {
      warnings.push(`${member.id} owns no lane and has no tasks in this plan.`);
    } else if (!ownsLane) {
      warnings.push(`${member.id} owns no lane.`);
    } else if (!hasTask) {
      warnings.push(`${member.id} has no tasks in this plan.`);
    }
  }

  const taskBudget = budgetFor(settings.budgets, 'task');
  for (const task of plan.tasks) {
    const lane = allLanes.find((candidate) => candidate.id === task.lane);
    const warning =
      lane && task.owner !== undefined ? notOwnerWarning(lane, task.owner, PLAN_FILE) : null;
    if (warning !== null) {
      warnings.push(warning);
    }
    if (estimateTokens(serializeTask(task)) > taskBudget) {
      warnings.push(
        `task ${task.id} (${task.title}): its file is over the ${taskBudget}-token budget; shorten the goal or acceptance.`,
      );
    }
  }

  if (context.folders !== undefined) {
    for (const lane of plan.lanes) {
      const home = laneHome(lane);
      if (home !== null && !context.folders.has(home)) {
        warnings.push(
          `lane ${lane.id}: ${home} isn't on main yet. Have your AI build the skeleton (see ${PLAN_REQUEST_FILE}) before you invite anyone.`,
        );
      }
    }
  }

  if (!context.projectUntouched) {
    warnings.push(
      `${PROJECT_FILE} already has your own text, so plan apply leaves it alone (the idea and stack aren't copied in).`,
    );
  }
  return warnings;
}

// ---------------------------------------------------------------------------
// Small helpers

/** What's wrong with a path in the plan, or null if it's a relative POSIX path or glob. */
export function pathProblem(glob: string): string | null {
  if (glob.includes('\\')) {
    return 'uses "\\"; write paths with "/"';
  }
  if (glob.startsWith('/') || /^[a-zA-Z]:/.test(glob)) {
    return 'should be relative to the repo root (no leading "/" or drive letter)';
  }
  if (glob.split('/').includes('..')) {
    return 'goes outside the repo ("..")';
  }
  return null;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function isObject(value: unknown): value is YamlObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

type YamlPath = (string | number)[];

/**
 * Walks the plan's values and collects problems. Values come from the parsed
 * YAML as plain data; the document is kept only to find each value's line.
 */
class PlanReader {
  readonly root: unknown;
  private readonly found: { line: number; text: string }[] = [];

  constructor(
    private readonly doc: Document,
    private readonly lines: LineCounter,
  ) {
    this.root = doc.toJS();
  }

  get problems(): string[] {
    return this.found.map((problem) => problem.text);
  }

  /** Problems in the order of their lines, as someone reading the file meets them. */
  sortedProblems(): string[] {
    return [...this.found].sort((a, b) => a.line - b.line).map((problem) => problem.text);
  }

  report(path: YamlPath, message: string): void {
    const line = this.lineOf(path);
    this.found.push({ line, text: `line ${line}: ${message}` });
  }

  /** The line of the value at `path`, or of the closest thing around it that exists. */
  private lineOf(path: YamlPath): number {
    for (let end = path.length; end >= 0; end -= 1) {
      const node = end === 0 ? this.doc.contents : this.doc.getIn(path.slice(0, end), true);
      const range = (node as { range?: [number, number, number] } | null | undefined)?.range;
      if (range) {
        return this.lines.linePos(range[0]).line;
      }
    }
    return 1;
  }

  object(value: unknown, path: YamlPath, label: string): YamlObject | undefined {
    if (isObject(value)) {
      return value;
    }
    this.report(path, `${label} should be "key: value" lines.`);
    return undefined;
  }

  /**
   * The entries of a list such as `tasks`, each with its path and a label for
   * messages, e.g. 'task "Menu page"' (or "task 3" if it has no title yet).
   */
  items(root: YamlObject, key: string, kind: string, nameKey: string, required = false) {
    const value = root[key];
    if (value === undefined || value === null) {
      if (required) {
        this.report([key], `the plan: "${key}" is missing.`);
      }
      return [];
    }
    if (!Array.isArray(value)) {
      this.report([key], `the plan: "${key}" should be a list (each item starts with "- ").`);
      return [];
    }
    const items: { object: YamlObject; path: YamlPath; label: string }[] = [];
    value.forEach((item: unknown, index) => {
      const path = [key, index];
      const name = (item as YamlObject | null)?.[nameKey];
      const label =
        typeof name === 'string' || typeof name === 'number'
          ? `${kind} "${String(name)}"`
          : `${kind} ${index + 1}`;
      const object = this.object(item, path, label);
      if (object !== undefined) {
        items.push({ object, path, label });
      }
    });
    return items;
  }

  knownFields(object: YamlObject, path: YamlPath, label: string, allowed: string[]): void {
    for (const key of Object.keys(object)) {
      if (!allowed.includes(key)) {
        this.report(
          [...path, key],
          `${label}: unknown field "${key}" (fields: ${allowed.join(', ')}).`,
        );
      }
    }
  }

  text(
    object: YamlObject,
    path: YamlPath,
    key: string,
    label: string,
    options: { required?: boolean; max?: number } = {},
  ): string | undefined {
    const value = object[key];
    if (value === undefined || value === null || value === '') {
      if (options.required) {
        this.report([...path, key], `${label}: "${key}" is missing.`);
      }
      return undefined;
    }
    if (typeof value !== 'string' && typeof value !== 'number') {
      this.report([...path, key], `${label}: "${key}" should be plain text.`);
      return undefined;
    }
    const text = String(value).trim();
    if (options.max !== undefined && text.length > options.max) {
      this.report(
        [...path, key],
        `${label}: "${key}" is longer than ${options.max} characters (it has ${text.length}).`,
      );
    }
    return text;
  }

  /** An id field: required, lowercase letters, digits and dashes. */
  id(object: YamlObject, path: YamlPath, key: string, label: string): string | undefined {
    const id = this.text(object, path, key, label, { required: true });
    if (id !== undefined && !ID_PATTERN.test(id)) {
      this.report(
        [...path, key],
        `${label}: ${key} "${id}" can only use lowercase letters, digits and dashes.`,
      );
      return undefined;
    }
    return id;
  }

  /** A list of plain values. One value on its own counts as a one-item list. */
  list(
    object: YamlObject,
    path: YamlPath,
    key: string,
    label: string,
    options: { required?: boolean } = {},
  ): string[] {
    const value = object[key];
    if (value === undefined || value === null) {
      if (options.required) {
        this.report([...path, key], `${label}: "${key}" is missing.`);
      }
      return [];
    }
    const items: unknown[] = Array.isArray(value) ? value : [value];
    if (items.some((item) => typeof item !== 'string' && typeof item !== 'number')) {
      this.report(
        [...path, key],
        `${label}: "${key}" should be a list of plain values, like [a, b].`,
      );
      return [];
    }
    const result = items.map((item) => String(item).trim()).filter((item) => item !== '');
    if (options.required && result.length === 0) {
      this.report([...path, key], `${label}: "${key}" needs at least one value.`);
    }
    return result;
  }

  /** Reports each value that isn't one of `known`, e.g. 'owner "arjun" isn't a member (members: riya).' */
  mustExist(
    values: string[],
    known: string[],
    path: YamlPath,
    label: string,
    what: string,
    problem: string,
    knownName: string,
  ): void {
    const choices = known.length > 0 ? [...known].sort().join(', ') : 'none yet';
    for (const value of values) {
      if (!known.includes(value)) {
        this.report(path, `${label}: ${what} "${value}" ${problem} (${knownName}: ${choices}).`);
      }
    }
  }
}
