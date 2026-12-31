// The team model: team.yml (project, lanes, shared files, settings),
// one file per member in .team/members/, and contract headers.
// Format: docs/SPEC.md section 2.

import { budgetFor, isBudgetKey, type Budgets } from './budgets.js';
import { LanesError } from './errors.js';
import { PROJECT_SIZES, isProjectSize, type ProjectSize } from './size.js';
import { parseFrontmatter } from './frontmatter.js';
import { CONTRACTS_DIR, MEMBERS_DIR, TEAM_FILE, memberFile } from './paths.js';
import type { Role } from './snapshot-types.js';
import {
  asObject,
  checkId,
  optionalBoolean,
  optionalString,
  parseYaml,
  requireString,
  stringList,
  type FieldContext,
} from './yaml-io.js';

export interface Lane {
  id: string;
  owners: string[];
  /** POSIX globs relative to the repo root, e.g. "src/auth/**". */
  paths: string[];
  /** Folder for the lane's AGENTS.md. Undefined means "work it out from paths". */
  home?: string;
  /** RULES.md section headings that apply to this lane. */
  rules: string[];
  notes?: string;
}

export interface Settings {
  mainBranch: string;
  remote: string;
  strict: boolean;
  /** How generated files tell agents to run us, e.g. "npx stayonlane". */
  command: string;
  /** The AI tools the group uses; some get their own files (docs/SPEC.md section 3.3). */
  agents: string[];
  budgets: Budgets;
  /** An in-progress task with no commit for this many hours is "quiet" (section 14.1). */
  quietAfterHours: number;
  /** How big the project is (section 18.1); null for a team from before it was asked. */
  size: ProjectSize | null;
  /**
   * Who merges finished work (section 18.6): "auto", the check merges what
   * passes; "leader", a leader merges each pull request.
   */
  merge: MergeMode;
}

export type MergeMode = 'auto' | 'leader';

export interface TeamConfig {
  version: 1;
  project: string;
  lanes: Lane[];
  shared: string[];
  settings: Settings;
}

// Defined in snapshot-types.ts, so the web UI can use it too.
export type { Role } from './snapshot-types.js';

export interface Member {
  id: string;
  name: string;
  role: Role;
  /** Always lowercase. */
  emails: string[];
  github?: string;
}

export interface Contract {
  name: string;
  provider?: string;
  consumers: string[];
  summary?: string;
}

export interface Team {
  config: TeamConfig;
  members: Member[];
  contracts: Contract[];
}

export const DEFAULT_SETTINGS: Settings = {
  mainBranch: 'main',
  remote: 'origin',
  strict: false,
  command: 'npx stayonlane',
  agents: [],
  budgets: {},
  quietAfterHours: 72,
  size: null,
  // A team from before 0.3 merged pull requests by hand; it keeps doing so.
  merge: 'leader',
};

// ---------------------------------------------------------------------------
// Parsing single files

export function parseTeamConfig(text: string): TeamConfig {
  const context: FieldContext = { file: TEAM_FILE };
  const raw = asObject(parseYaml(text, TEAM_FILE) ?? {}, context);

  if (raw.version !== 1) {
    throw new LanesError(
      `${TEAM_FILE}: "version" should be 1.`,
      `make the first line of ${TEAM_FILE}: version: 1`,
    );
  }

  const project = requireString(raw, 'project', context, 'project: Campus Eats');
  if (project.length > 60) {
    throw new LanesError(
      `${TEAM_FILE}: "project" is longer than 60 characters.`,
      `shorten the project name in ${TEAM_FILE}`,
    );
  }

  const lanesValue = raw.lanes ?? [];
  if (!Array.isArray(lanesValue)) {
    throw new LanesError(
      `${TEAM_FILE}: "lanes" should be a list.`,
      `use "lanes: []" or add lanes with: stayonlane lane add <id> --paths "src/x/**" --owner <member>`,
    );
  }
  const lanes = lanesValue.map((value) => parseLane(value));
  const duplicate = findDuplicate(lanes.map((lane) => lane.id));
  if (duplicate) {
    throw new LanesError(
      `${TEAM_FILE}: there are two lanes called "${duplicate}".`,
      `rename or remove one of them in ${TEAM_FILE}`,
    );
  }

  return {
    version: 1,
    project,
    lanes,
    shared: stringList(raw, 'shared', context, 'shared: [package.json, package-lock.json]'),
    settings: parseSettings(raw.settings),
  };
}

function parseLane(value: unknown): Lane {
  const object = asObject(value, { file: TEAM_FILE, where: 'a lane' });
  const id = requireString(object, 'id', { file: TEAM_FILE, where: 'a lane' }, 'id: auth');
  const context: FieldContext = { file: TEAM_FILE, where: `lane "${id}"` };
  checkId(id, 'lane id', context, 'id: auth');

  const lane: Lane = {
    id,
    owners: stringList(object, 'owners', context, 'owners: [riya]', true),
    paths: stringList(object, 'paths', context, 'paths: [src/auth/**]', true),
    rules: stringList(object, 'rules', context, 'rules: [Frontend, Naming]'),
  };
  const home = optionalString(object, 'home', context, 'home: src/auth');
  if (home !== undefined) {
    lane.home = home.replace(/\/+$/, '');
  }
  const notes = optionalString(object, 'notes', context, 'notes: Use the useAuth() hook.');
  if (notes !== undefined) {
    lane.notes = notes;
  }
  return lane;
}

function parseSettings(value: unknown): Settings {
  if (value === undefined || value === null) {
    return { ...DEFAULT_SETTINGS };
  }
  const context: FieldContext = { file: TEAM_FILE, where: 'settings' };
  const object = asObject(value, context);
  const defaults = DEFAULT_SETTINGS;

  return {
    mainBranch:
      optionalString(object, 'mainBranch', context, 'mainBranch: main') ?? defaults.mainBranch,
    remote: optionalString(object, 'remote', context, 'remote: origin') ?? defaults.remote,
    strict: optionalBoolean(object, 'strict', context, 'strict: false') ?? defaults.strict,
    command:
      optionalString(object, 'command', context, 'command: npx stayonlane') ?? defaults.command,
    agents: stringList(object, 'agents', context, 'agents: [claude]'),
    budgets: parseBudgets(object.budgets, context),
    quietAfterHours: parseQuietAfter(object.quietAfter) ?? defaults.quietAfterHours,
    size: parseSize(optionalString(object, 'size', context, 'size: quick')),
    merge: parseMerge(optionalString(object, 'merge', context, 'merge: auto')),
  };
}

function parseSize(value: string | undefined): ProjectSize | null {
  if (value === undefined || value === '') {
    return null;
  }
  if (!isProjectSize(value)) {
    throw new LanesError(
      `${TEAM_FILE}: settings.size should be one of ${PROJECT_SIZES.join(', ')}.`,
      `set it in ${TEAM_FILE}, e.g.: size: quick`,
    );
  }
  return value;
}

function parseMerge(value: string | undefined): MergeMode {
  if (value === undefined || value === '') {
    return DEFAULT_SETTINGS.merge;
  }
  if (value !== 'auto' && value !== 'leader') {
    throw new LanesError(
      `${TEAM_FILE}: settings.merge should be auto or leader.`,
      `set it in ${TEAM_FILE}: merge: auto   (the check merges what passes) or merge: leader`,
    );
  }
  return value;
}

/**
 * "3d" or "6h": how long an in-progress task may go without a commit before
 * status calls it quiet. Hours matter in a 24-hour hackathon; days in a term project.
 */
function parseQuietAfter(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const match = /^(\d+)\s*([hd])$/i.exec(String(value).trim());
  const amount = match ? Number(match[1]) : 0;
  if (!match || amount <= 0) {
    throw new LanesError(
      `${TEAM_FILE}: settings.quietAfter should be a number of hours or days, like 6h or 3d.`,
      `set it in ${TEAM_FILE}, e.g.: quietAfter: 3d`,
    );
  }
  return match[2]?.toLowerCase() === 'd' ? amount * 24 : amount;
}

function parseBudgets(value: unknown, context: FieldContext): Budgets {
  if (value === undefined || value === null) {
    return {};
  }
  const object = asObject(value, { ...context, where: 'settings.budgets' });
  const budgets: Budgets = {};
  for (const [key, limit] of Object.entries(object)) {
    if (!isBudgetKey(key)) {
      throw new LanesError(
        `${TEAM_FILE}: "${key}" isn't a known budget.`,
        'use one of: agentsBlock, brief, task, laneAgents, rulesSection, pointer',
      );
    }
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0) {
      throw new LanesError(
        `${TEAM_FILE}: budget "${key}" should be a whole number above 0.`,
        `set it like: ${key}: ${budgetFor({}, key)}`,
      );
    }
    budgets[key] = limit;
  }
  return budgets;
}

export function parseMember(text: string, id: string): Member {
  const file = memberFile(id);
  const context: FieldContext = { file };
  checkId(id, 'member file name', context, '.team/members/riya.yml');
  const raw = asObject(parseYaml(text, file) ?? {}, context);

  const role = optionalString(raw, 'role', context, 'role: member') ?? 'member';
  if (role !== 'leader' && role !== 'member') {
    throw new LanesError(
      `${file}: "role" should be leader or member.`,
      `set it like: role: member`,
    );
  }

  const member: Member = {
    id,
    name: requireString(raw, 'name', context, 'name: Riya Sharma'),
    role,
    emails: stringList(raw, 'emails', context, 'emails: [riya@example.com]').map((email) =>
      email.toLowerCase(),
    ),
  };
  const github = optionalString(raw, 'github', context, 'github: riya-s');
  if (github !== undefined) {
    member.github = github;
  }
  return member;
}

export function parseContract(text: string, fileName: string): Contract {
  const file = `${CONTRACTS_DIR}/${fileName}`;
  const { data } = parseFrontmatter(text, file);
  const context: FieldContext = { file };
  const contract: Contract = {
    name: optionalString(data, 'name', context, 'name: api-auth') ?? fileName.replace(/\.md$/, ''),
    consumers: stringList(data, 'consumers', context, 'consumers: [frontend]'),
  };
  const provider = optionalString(data, 'provider', context, 'provider: backend');
  if (provider !== undefined) {
    contract.provider = provider;
  }
  const summary = optionalString(data, 'summary', context, 'summary: POST /api/login -> { token }');
  if (summary !== undefined) {
    contract.summary = summary;
  }
  return contract;
}

// ---------------------------------------------------------------------------
// Loading the whole team from any source (the disk, or a git commit)

/** Something we can read team files from. Paths are repo-relative POSIX paths. */
export interface FileSource {
  /** File contents, or null if the file doesn't exist. */
  read(repoPath: string): Promise<string | null>;
  /** File names (not paths) directly inside a folder; empty if the folder doesn't exist. */
  list(repoDir: string): Promise<string[]>;
}

export async function loadTeam(source: FileSource): Promise<Team> {
  const configText = await source.read(TEAM_FILE);
  if (configText === null) {
    throw new LanesError(
      "this repo doesn't use stayonlane yet (there's no .team/team.yml).",
      'stayonlane init   (your team leader runs this once)',
    );
  }
  const config = parseTeamConfig(configText);

  const members: Member[] = [];
  for (const fileName of (await source.list(MEMBERS_DIR)).sort()) {
    if (!fileName.endsWith('.yml')) {
      continue;
    }
    const id = fileName.slice(0, -'.yml'.length);
    const text = (await source.read(`${MEMBERS_DIR}/${fileName}`)) ?? '';
    members.push(parseMember(text, id));
  }

  const contracts: Contract[] = [];
  for (const fileName of (await source.list(CONTRACTS_DIR)).sort()) {
    if (!fileName.endsWith('.md')) {
      continue;
    }
    const text = (await source.read(`${CONTRACTS_DIR}/${fileName}`)) ?? '';
    contracts.push(parseContract(text, fileName));
  }

  const team: Team = { config, members, contracts };
  validateTeam(team);
  return team;
}

/** Checks that the files agree with each other (e.g. every lane owner is a real member). */
export function validateTeam(team: Team): void {
  const memberIds = new Set(team.members.map((member) => member.id));

  for (const lane of team.config.lanes) {
    for (const owner of lane.owners) {
      if (!memberIds.has(owner)) {
        throw new LanesError(
          `${TEAM_FILE} (lane "${lane.id}"): owner "${owner}" isn't a team member.`,
          `stayonlane member add ${owner} --name "<their name>"   (or fix the owner in ${TEAM_FILE})`,
        );
      }
    }
  }

  // One email can only belong to one person, or we couldn't tell who's who.
  const emailOwner = new Map<string, string>();
  for (const member of team.members) {
    for (const email of member.emails) {
      const other = emailOwner.get(email);
      if (other !== undefined && other !== member.id) {
        throw new LanesError(
          `${email} is listed for both ${other} and ${member.id}.`,
          `remove it from one of ${memberFile(other)} or ${memberFile(member.id)}`,
        );
      }
      emailOwner.set(email, member.id);
    }
  }
}

// ---------------------------------------------------------------------------
// Lookups

export function findMember(team: Team, id: string): Member | undefined {
  return team.members.find((member) => member.id === id);
}

export function findLane(team: Team, id: string): Lane | undefined {
  return team.config.lanes.find((lane) => lane.id === id);
}

export function leaders(team: Team): Member[] {
  return team.members.filter((member) => member.role === 'leader');
}

/** The lanes a member owns. */
export function lanesOf(team: Team, memberId: string): Lane[] {
  return team.config.lanes.filter((lane) => lane.owners.includes(memberId));
}

/** Display name for a member id, falling back to the id if they aren't in the team (any more). */
export function displayName(team: Team, memberId: string): string {
  return findMember(team, memberId)?.name ?? memberId;
}

/** Makes sure a member file name is safe before we create it. */
export function checkMemberId(id: string): string {
  return checkId(id, 'member id', { file: MEMBERS_DIR }, 'riya');
}

function findDuplicate(values: string[]): string | undefined {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      return value;
    }
    seen.add(value);
  }
  return undefined;
}
