// stayonlane init: the team leader sets up the repo once.

import path from 'node:path';
import { parseArgs } from 'node:util';
import { gitValue } from '../../core/git.js';
import { initTeam } from '../../core/ops/init.js';
import { detectMainBranch, requireEmail } from '../../core/ops/shared.js';
import { openRepo } from '../../core/repo.js';
import { DEFAULT_SETTINGS } from '../../core/team.js';
import { slugify } from '../../core/text.js';
import { parseOrExplain, splitList } from '../args.js';
import { reportTeamChange, say, sayDone } from '../output.js';
import { ask, canAsk, confirm } from '../prompt.js';
import { installHooks } from './hooks.js';

export const usage = `Usage: stayonlane init [--project <name>] [--member <id>] [--name <name>]
                       [--github <user>] [--agents antigravity,claude] [--main <branch>] [--yes]
                       [--no-hooks]

Sets up stayonlane in this repo (the team leader runs this once). Creates
.team/ and AGENTS.md, commits them and pushes to main, and installs the lane
check that runs before each commit, and team news for your AI (--no-hooks skips both).
Without --yes it asks for anything you didn't pass as a flag.`;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: {
        project: { type: 'string' },
        member: { type: 'string' },
        name: { type: 'string' },
        github: { type: 'string' },
        agents: { type: 'string' },
        main: { type: 'string' },
        yes: { type: 'boolean', short: 'y' },
        'no-hooks': { type: 'boolean' },
      },
      strict: true,
    }),
  );

  const repo = await openRepo(cwd);
  await requireEmail(repo);
  const gitName = await gitValue(repo.root, ['config', '--get', 'user.name'], {
    allowFailure: true,
  });
  const interactive = canAsk() && values.yes !== true;

  /** A flag's value, else the user's answer (when we can ask), else the default. */
  async function pick(value: string | undefined, question: string, fallback: string) {
    if (value !== undefined) {
      return value;
    }
    return interactive ? ask(question, fallback) : fallback;
  }

  const project = await pick(values.project, 'Project name', path.basename(repo.root));
  const name = await pick(values.name, 'Your name', gitName || 'Team Leader');
  const memberId = await pick(
    values.member,
    'Your member id (short, lowercase)',
    slugify(name, 20, 'leader'),
  );
  const github = await pick(values.github, 'Your GitHub username (optional)', '');
  const agents = splitList(
    await pick(
      values.agents,
      'Which AI tools does your group use? (e.g. antigravity, claude, codex, cursor)',
      'claude',
    ),
  );
  const mainBranch = values.main ?? (await detectMainBranch(repo, DEFAULT_SETTINGS.remote));

  const outcome = await initTeam(repo, {
    project,
    memberId,
    name,
    agents,
    mainBranch,
    ...(github !== '' && { github }),
  });

  sayDone(`Set up stayonlane for "${project}". You are the leader (${memberId}).`);
  reportTeamChange(outcome, DEFAULT_SETTINGS.command);
  if (values['no-hooks'] !== true) {
    await installHooks(repo, DEFAULT_SETTINGS.command);
  }
  say();
  if (interactive && (await confirm('Plan lanes and tasks for your group with your AI now?'))) {
    // Loaded only when wanted, like every command.
    const { askAndWrite } = await import('./plan.js');
    say();
    await askAndWrite(cwd);
    return;
  }
  const command = DEFAULT_SETTINGS.command;
  say('Next steps:');
  say(`  Plan teammates, lanes and tasks with your AI:  ${command} plan`);
  say('  Or set them up by hand:');
  say(`    1. Add each teammate:  ${command} member add <id> --name "Their Name"`);
  say(`    2. Add lanes:          ${command} lane add <id> --paths "src/x/**" --owner <member>`);
  say(`    3. Add tasks:          ${command} task new "<title>" --lane <lane> --owner <member>`);
  say(`  Then send your group the invite (how to get the repo and join):  ${command} invite`);
}
