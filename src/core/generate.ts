// Generated files (docs/SPEC.md section 3): the AGENTS.md block every AI
// reads, tiny per-lane AGENTS.md files, pointer files for tools that don't
// read AGENTS.md by themselves, Antigravity's lane rules, the .gitattributes
// block, and GitHub's CODEOWNERS and pull request template.
//
// Everything here is computed only from .team/, so the same team always
// produces the same bytes. That's what keeps teammates from fighting over
// generated files in merges.

import { ANTIGRAVITY_RULES_DIR, isLaneRuleName, laneRule, laneRuleFile } from './antigravity.js';
import { LanesError } from './errors.js';
import { git } from './git.js';
import {
  CODEOWNERS_FILES,
  PR_TEMPLATE_FILES,
  codeownersBody,
  pickExisting,
  pullRequestTemplateBody,
} from './github-files.js';
import {
  MARKER_NAME,
  OLD_MARKER_NAME,
  removeBlock,
  upsertBlock,
  type MarkerStyle,
} from './markers.js';
import type { Repo } from './repo.js';
import type { FileChanges } from './team-commit.js';
import { displayName, type FileSource, type Lane, type Team } from './team.js';
import { fillTemplate } from './templates.js';
import { normalizeText } from './text.js';
import { packageVersion } from './version.js';
import { WORKFLOW_FILE, WORKFLOW_HEADER, wantsWorkflow, workflowText } from './workflow.js';

const ROOT_NOTE = 'generated: edit .team/ instead';
const LANE_NOTE = 'generated: edit .team/team.yml instead';

/** File names we may put a marker block in. Anything else is never touched. */
const MARKED_FILE_NAMES = [
  'AGENTS.md',
  'CLAUDE.md',
  '.gitattributes',
  'CODEOWNERS',
  'pull_request_template.md',
  'PULL_REQUEST_TEMPLATE.md',
];

/** Files where "#" starts a comment, so our markers are "# stayonlane:..." lines. */
function markerStyleFor(file: string): MarkerStyle {
  return file.endsWith('.gitattributes') || file.endsWith('CODEOWNERS') ? 'hash' : 'html';
}

interface Desired {
  style: MarkerStyle;
  note: string;
  body: string;
  position: 'top' | 'bottom';
}

/**
 * Works out every generated file and returns only the ones whose content
 * must change (path -> new content, or null to delete).
 *
 * @param markedFiles files that currently contain one of our blocks, so blocks
 *   that are no longer wanted (e.g. a lane lost its notes) get removed.
 */
export async function generateFiles(
  team: Team,
  source: FileSource,
  markedFiles: string[],
): Promise<FileChanges> {
  const desired = new Map<string, Desired>();
  const { settings } = team.config;
  const usesClaude = settings.agents.includes('claude');

  desired.set('AGENTS.md', {
    style: 'html',
    note: ROOT_NOTE,
    body: fillTemplate('agents-block.md', { command: settings.command }),
    position: 'top',
  });
  if (usesClaude) {
    desired.set('CLAUDE.md', claudePointer());
  }

  for (const lane of team.config.lanes) {
    const home = laneHome(lane);
    if (lane.notes === undefined || home === null) {
      continue;
    }
    desired.set(`${home}/AGENTS.md`, {
      style: 'html',
      note: LANE_NOTE,
      body: laneBlock(team, lane),
      position: 'top',
    });
    if (usesClaude) {
      desired.set(`${home}/CLAUDE.md`, claudePointer());
    }
  }

  desired.set('.gitattributes', {
    style: 'hash',
    note: 'generated',
    body: ['.team/** text eol=lf', 'AGENTS.md text eol=lf', 'CLAUDE.md text eol=lf'].join('\n'),
    position: 'bottom',
  });

  desired.set(await pickExisting(source, PR_TEMPLATE_FILES), {
    style: 'html',
    note: 'generated: add your own text outside this block',
    body: pullRequestTemplateBody(),
    position: 'top',
  });
  const owners = codeownersBody(team);
  if (owners !== null) {
    desired.set(await pickExisting(source, CODEOWNERS_FILES), {
      style: 'hash',
      note: LANE_NOTE,
      body: owners,
      // Later lines win in CODEOWNERS, so ours go after the team's own.
      position: 'bottom',
    });
  }

  const changes: FileChanges = new Map();
  for (const [file, want] of desired) {
    const current = await source.read(file);
    const next = upsertBlock(current, want.style, want.note, want.body, want.position);
    if (current === null || normalizeText(current) !== next) {
      changes.set(file, next);
    }
  }

  // Blocks we wrote earlier that aren't wanted any more.
  for (const file of markedFiles) {
    if (desired.has(file)) {
      continue;
    }
    const current = await source.read(file);
    if (current !== null) {
      changes.set(file, removeBlock(current, markerStyleFor(file)));
    }
  }

  if (settings.agents.includes('gemini')) {
    const geminiFile = '.gemini/settings.json';
    const current = await source.read(geminiFile);
    const next = geminiSettings(current);
    if (current === null || normalizeText(current) !== next) {
      changes.set(geminiFile, next);
    }
  }

  await antigravityRules(team, source, changes);
  await workflow(team, source, changes);
  return changes;
}

/** The checks-on-push workflow: there when the team wants it, gone (if it's ours) when not. */
async function workflow(team: Team, source: FileSource, changes: FileChanges): Promise<void> {
  const current = await source.read(WORKFLOW_FILE);
  if (wantsWorkflow(team.config.settings)) {
    const next = workflowText(team.config.settings, packageVersion());
    if (current === null || normalizeText(current) !== next) {
      changes.set(WORKFLOW_FILE, next);
    }
  } else if (current?.startsWith(WORKFLOW_HEADER)) {
    changes.set(WORKFLOW_FILE, null);
  }
}

/**
 * One rule file per lane when the team uses Antigravity, and none of ours
 * otherwise: a removed lane's file (or every one, if antigravity left
 * settings.agents) is deleted. Rule files the team wrote are never touched.
 */
async function antigravityRules(
  team: Team,
  source: FileSource,
  changes: FileChanges,
): Promise<void> {
  const wanted = new Map<string, string>();
  if (team.config.settings.agents.includes('antigravity')) {
    for (const lane of team.config.lanes) {
      wanted.set(laneRuleFile(lane.id), laneRule(team, lane));
    }
  }
  for (const [file, content] of wanted) {
    const current = await source.read(file);
    if (current === null || normalizeText(current) !== content) {
      changes.set(file, content);
    }
  }
  for (const name of await source.list(ANTIGRAVITY_RULES_DIR)) {
    const file = `${ANTIGRAVITY_RULES_DIR}/${name}`;
    if (isLaneRuleName(name) && !wanted.has(file)) {
      changes.set(file, null);
    }
  }
}

/**
 * The folder a lane's AGENTS.md goes in: `home` if set, otherwise the fixed
 * part of its first path ("src/auth/**" -> "src/auth"). Null for the repo root.
 */
export function laneHome(lane: Lane): string | null {
  if (lane.home !== undefined) {
    return lane.home === '' || lane.home === '.' ? null : lane.home;
  }
  const first = lane.paths[0] ?? '';
  const segments = first.split('/');
  const fixed: string[] = [];
  for (const segment of segments) {
    if (/[*?[{]/.test(segment)) {
      break;
    }
    fixed.push(segment);
  }
  // No wildcard at all means the path is a single file: use its folder.
  if (fixed.length === segments.length) {
    fixed.pop();
  }
  const folder = fixed.join('/');
  return folder === '' ? null : folder;
}

/** The text of a lane's AGENTS.md block. */
export function laneBlock(team: Team, lane: Lane): string {
  const owners = lane.owners.map((id) => displayName(team, id)).join(', ');
  const label = lane.owners.length === 1 ? 'owner' : 'owners';
  return `Lane: ${lane.id} (${label}: ${owners}). ${lane.notes ?? ''}`.trim();
}

/** Claude Code reads CLAUDE.md, which imports AGENTS.md (never loaded twice; see SPEC section 11). */
function claudePointer(): Desired {
  return { style: 'html', note: ROOT_NOTE, body: '@AGENTS.md', position: 'top' };
}

/** Gemini CLI reads GEMINI.md by default; this tells it to read AGENTS.md too. */
function geminiSettings(current: string | null): string {
  let settings: Record<string, unknown> = {};
  if (current !== null && current.trim() !== '') {
    try {
      settings = JSON.parse(current) as Record<string, unknown>;
    } catch {
      throw new LanesError(
        ".gemini/settings.json isn't valid JSON, so we can't add AGENTS.md to it.",
        'fix the JSON in .gemini/settings.json, then run: stayonlane generate',
      );
    }
  }
  const context = (settings.context ?? {}) as Record<string, unknown>;
  const names = Array.isArray(context.fileName) ? (context.fileName as string[]) : ['GEMINI.md'];
  context.fileName = names.includes('AGENTS.md') ? names : ['AGENTS.md', ...names];
  settings.context = context;
  return `${JSON.stringify(settings, null, 2)}\n`;
}

/**
 * Files that contain one of our blocks: in the working copy (rev = null) or
 * in a commit. Only AGENTS.md, CLAUDE.md and .gitattributes count, so docs
 * that merely *mention* our markers are never edited.
 */
export async function findMarkedFiles(repo: Repo, rev: string | null): Promise<string[]> {
  const pathspecs = MARKED_FILE_NAMES.flatMap((name) => [name, `*/${name}`]);
  // Blocks from before the rename count too, so generate can replace them.
  const args = ['grep', '-l', '-F', '-e', MARKER_NAME, '-e', OLD_MARKER_NAME];
  if (rev !== null) {
    args.push(rev);
  }
  const result = await git(repo.root, [...args, '--', ...pathspecs], { allowFailure: true });
  // git grep exits with 1 when nothing matches.
  return result.stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => (rev !== null && line.startsWith(`${rev}:`) ? line.slice(rev.length + 1) : line))
    .sort();
}
