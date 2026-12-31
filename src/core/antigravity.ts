// Antigravity lane rules (docs/SPEC.md section 3.6). Antigravity reads the root
// AGENTS.md (so `brief` works), but not the AGENTS.md files in subfolders, so
// it would never see a lane's notes. Its own rule files can be scoped to file
// patterns instead: `.agents/rules/<name>.md` with `trigger: glob`. It loads
// such a rule only while its agent works on matching files.
//
// Checked against Antigravity's docs (SPEC section 11): a rule with a missing
// or wrong frontmatter is ignored without any message, so the format below is
// pinned by tests.

import { expandBraces } from './lanes.js';
import { OLD_NAME } from './legacy.js';
import { displayName, type Lane, type Team } from './team.js';

export const ANTIGRAVITY_RULES_DIR = '.agents/rules';
const PREFIX = 'stayonlane-lane-';
/** Rule files from before the rename: generate removes them. */
const OLD_PREFIX = `${OLD_NAME}-lane-`;

/** ".agents/rules/stayonlane-lane-web.md" */
export function laneRuleFile(laneId: string): string {
  return `${ANTIGRAVITY_RULES_DIR}/${PREFIX}${laneId}.md`;
}

/** Whether a file name in .agents/rules/ is one of ours (and so ours to remove). */
export function isLaneRuleName(name: string): boolean {
  return (name.startsWith(PREFIX) || name.startsWith(OLD_PREFIX)) && name.endsWith('.md');
}

/** The whole rule file for one lane. */
export function laneRule(team: Team, lane: Lane): string {
  const { command } = team.config.settings;
  const owners = lane.owners.map((id) => displayName(team, id)).join(', ');
  const label = lane.owners.length === 1 ? 'owner' : 'owners';
  // JSON strings are valid YAML double-quoted strings, quotes escaped and all.
  const globs = JSON.stringify(lane.paths.flatMap(expandBraces).join(', '));
  const description = JSON.stringify(`Lane ${lane.id}, owned by ${owners}`);
  return [
    '---',
    'trigger: glob',
    `globs: ${globs}`,
    `description: ${description}`,
    '---',
    '<!-- stayonlane: generated from .team/team.yml; edit that instead -->',
    `These files are lane ${lane.id} (${label}: ${owners}). Edit them only if ${lane.id} is your lane (\`${command} brief\` says).`,
    `Otherwise stop before editing: tell your person whose part it is, and offer to ask with \`${command} request ${lane.id} "<what>"\`.`,
    ...(lane.notes ? [lane.notes] : []),
    '',
  ].join('\n');
}
