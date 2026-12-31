// `check` (docs/SPEC.md section 14.2): the whole team and your branch.
// The lane rules and the commit hook's quick check live in ./commit-check.ts.

import { git } from './git.js';
import { budgetFor, type BudgetKey } from './budgets.js';
import {
  askOwnerFix,
  branchChanges,
  isShared,
  laneViolations,
  sharedWithoutNote,
  violationLines,
  type Finding,
} from './commit-check.js';
import { LanesError } from './errors.js';
import { laneRule, laneRuleFile } from './antigravity.js';
import { findMarkedFiles, generateFiles, laneBlock } from './generate.js';
import { globsMayOverlap, lanesForPath, overlapWarning } from './lanes.js';
import { readHook } from './ops/hooks.js';
import { readInbox } from './inbox.js';
import { loadView } from './ops/view.js';
import { RULES_FILE, TASKS_DIR, TEAM_FILE } from './paths.js';
import { workingTree, type Repo } from './repo.js';
import { displayName, type Team } from './team.js';
import { taskIdFromName } from './tasks.js';
import { fillTemplate } from './templates.js';
import { estimateTokens, splitSections } from './text.js';
import path from 'node:path';

// ---------------------------------------------------------------------------
// `check`: the whole team, and your branch

export interface CheckResult {
  /** What was looked at, for the first line of the output. */
  scope: string;
  errors: Finding[];
  warnings: Finding[];
  notes: string[];
}

export async function checkTeam(repo: Repo): Promise<CheckResult> {
  const result: CheckResult = {
    scope: '.team/ and the generated files',
    errors: [],
    warnings: [],
    notes: [],
  };
  let view;
  try {
    view = await loadView(repo);
  } catch (error) {
    if (error instanceof LanesError) {
      result.errors.push({ message: error.message, fix: error.fix });
      return result;
    }
    throw error;
  }
  const { team, board, me } = view;
  const { settings } = team.config;
  // Problems that `strict: true` turns into errors.
  const strictly = (finding: Finding) =>
    (settings.strict ? result.errors : result.warnings).push(finding);

  // Two tasks with the same id: someone made one at the same moment as you.
  const filesById = new Map<string, string[]>();
  for (const entry of board.tasks) {
    filesById.set(entry.task.id, [...(filesById.get(entry.task.id) ?? []), entry.fileName]);
  }
  for (const [id, files] of filesById) {
    if (files.length > 1) {
      result.errors.push({
        message: `two tasks have the id ${id}: ${files.join(', ')}.`,
        fix: `give one of them a new id: rename the file and its "id:" line to ${id.replace(/\d+$/, (n) => String(Number(n) + 1000))} (any unused number), then commit`,
      });
    }
  }

  const source = workingTree(repo);
  // brief and status skip an inbox file that doesn't parse, so it's reported here.
  try {
    await readInbox(source);
  } catch (error) {
    if (!(error instanceof LanesError)) {
      throw error;
    }
    result.errors.push({ message: error.message, fix: error.fix });
  }

  const changes = await generateFiles(team, source, await findMarkedFiles(repo, null));
  if (changes.size > 0) {
    result.errors.push({
      message: `${changes.size} generated file(s) are out of date: ${[...changes.keys()].sort().join(', ')}.`,
      fix: `${settings.command} generate`,
    });
  }

  for (const finding of await budgetFindings(team, repo)) {
    strictly(finding);
  }

  const lanes = team.config.lanes;
  lanes.forEach((lane, index) => {
    for (const other of lanes.slice(index + 1)) {
      if (lane.paths.some((a) => other.paths.some((b) => globsMayOverlap(a, b)))) {
        result.warnings.push({ message: overlapWarning(lane.id, other, TEAM_FILE), fix: null });
      }
    }
  });

  result.notes.push(...(await unownedNote(repo, team)));

  if (repo.branch !== null && repo.branch !== settings.mainBranch) {
    result.scope = `.team/, the generated files and your branch ${repo.branch}`;
    if (me === null) {
      result.notes.push(
        `Not checking your branch: your git email isn't linked to a team member (run: ${settings.command} join).`,
      );
    } else {
      const changed = await branchChanges(repo, settings);
      const violations = laneViolations(team, me.id, changed.files);
      if (violations.length > 0) {
        const owner = violations[0]?.lane;
        strictly({
          message: [
            "your branch changes files in someone else's lane:",
            ...violationLines(team, violations),
          ].join('\n'),
          fix: `talk to ${owner ? owner.owners.map((id) => displayName(team, id)).join(' or ') : 'the owner'} before you run done, ${askOwnerFix(settings.command, owner)}`,
        });
      }
      const unnoted = sharedWithoutNote(team, changed.files, changed.messages);
      if (unnoted.length > 0) {
        result.warnings.push({
          message: `your branch changes shared files with no "shared: <file>" note in its commits: ${unnoted.join(', ')}.`,
          fix: `mention it in your next commit, e.g.: git commit --allow-empty -m "${taskIdFromName(repo.branch) ?? 'T-000'}: shared: ${unnoted[0] ?? ''}"`,
        });
      }
    }
  }

  const hook = await readHook(repo);
  if (hook.state.kind === 'missing') {
    result.notes.push(
      `The commit hook isn't installed, so commits aren't checked against the lanes: ${settings.command} hooks install`,
    );
  } else if (hook.state.kind === 'foreign') {
    result.notes.push(
      `You have your own commit-msg hook, so stayonlane's lane check isn't in it (see: ${settings.command} hooks install).`,
    );
  }
  return result;
}

/** Everything an AI loads, against its token budget (docs/SPEC.md section 8). */
async function budgetFindings(team: Team, repo: Repo): Promise<Finding[]> {
  const { settings } = team.config;
  const source = workingTree(repo);
  const findings: Finding[] = [];
  const over = (file: string, key: BudgetKey, text: string, fix: string) => {
    const tokens = estimateTokens(text);
    const budget = budgetFor(settings.budgets, key);
    if (tokens > budget) {
      findings.push({
        message: `${file} is about ${tokens} tokens, over its budget of ${budget} (${key}). Every AI that reads it pays for that.`,
        fix,
      });
    }
  };

  over(
    'The AGENTS.md block',
    'agentsBlock',
    fillTemplate('agents-block.md', { command: settings.command }),
    `shorten settings.command in ${TEAM_FILE}`,
  );
  for (const lane of team.config.lanes) {
    if (lane.notes !== undefined) {
      over(
        `Lane ${lane.id}'s notes`,
        'laneAgents',
        laneBlock(team, lane),
        `shorten "notes" of lane ${lane.id} in ${TEAM_FILE}`,
      );
    }
    if (settings.agents.includes('antigravity')) {
      over(
        laneRuleFile(lane.id),
        'laneAgents',
        laneRule(team, lane),
        `shorten "notes" or "paths" of lane ${lane.id} in ${TEAM_FILE}`,
      );
    }
  }
  for (const name of await source.list(TASKS_DIR)) {
    const file = `${TASKS_DIR}/${name}`;
    const text = await source.read(file);
    if (text !== null) {
      over(file, 'task', text, `shorten the task in ${file}, or split it into two tasks`);
    }
  }
  const rules = await source.read(RULES_FILE);
  for (const section of rules === null ? [] : splitSections(rules)) {
    over(
      `${RULES_FILE} section "${section.heading}"`,
      'rulesSection',
      section.content,
      `shorten that section, or split it under two headings`,
    );
  }
  return findings;
}

/** Tracked files that no lane owns (anyone may edit them), so the leader can assign them. */
async function unownedNote(repo: Repo, team: Team): Promise<string[]> {
  if (team.config.lanes.length === 0) {
    return [
      `No lanes yet, so every file is open to everyone. Add lanes with: ${team.config.settings.command} plan`,
    ];
  }
  const { stdout } = await git(repo.root, ['ls-files', '-z']);
  const unowned = stdout
    .split('\0')
    .filter((file) => file !== '' && !isOurs(file))
    .filter((file) => !isShared(team, file) && lanesForPath(team, file).length === 0);
  if (unowned.length === 0) {
    return [];
  }
  const shown =
    unowned.slice(0, 5).join(', ') + (unowned.length > 5 ? ` (+${unowned.length - 5} more)` : '');
  return [
    `${unowned.length} file${unowned.length === 1 ? '' : 's'} belong to no lane, so anyone may edit them: ${shown}. To give them an owner, add their folder to a lane's paths in ${TEAM_FILE}.`,
  ];
}

/** Files stayonlane itself writes: they belong to the team, not to a lane. */
function isOurs(file: string): boolean {
  const name = path.posix.basename(file);
  return (
    file.startsWith('.team/') ||
    name === 'AGENTS.md' ||
    name === 'CLAUDE.md' ||
    file === '.gitattributes' ||
    file === '.gemini/settings.json' ||
    file.startsWith('.agents/rules/stayonlane-') ||
    name === 'CODEOWNERS' ||
    name.toLowerCase() === 'pull_request_template.md'
  );
}
