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
import { newTeamCommand } from '../../core/version.js';
import { askSize, checkSize } from '../size-question.js';
import { installHooks } from './hooks.js';

export const usage = `Usage: stayonlane init [--project <name>] [--member <id>] [--name <name>]
                       [--github <user>] [--agents antigravity,claude] [--main <branch>]
                       [--size quick|normal|careful] [--yes] [--no-hooks]

Sets up stayonlane in this repo (the team leader runs this once). Creates
.team/ and AGENTS.md, commits them and pushes to main, and installs the lane
check that runs before each commit, and team news for your AI (--no-hooks skips both).
Without --yes it asks for anything you didn't pass as a flag.
  --size  how big the project is: quick (an afternoon or a hackathon, the
          default), normal (a week or two) or careful (a month or more). It
          sets how big each task is and how much each one is checked.`;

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
        size: { type: 'string' },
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
  const size =
    values.size !== undefined ? checkSize(values.size) : interactive ? await askSize() : 'quick';
  const mainBranch = values.main ?? (await detectMainBranch(repo, DEFAULT_SETTINGS.remote));

  const outcome = await initTeam(repo, {
    project,
    memberId,
    name,
    agents,
    mainBranch,
    size,
    ...(github !== '' && { github }),
  });

  sayDone(`Set up stayonlane for "${project}". You are the leader (${memberId}).`);
  reportTeamChange(outcome, newTeamCommand());
  if (values['no-hooks'] !== true) {
    await installHooks(repo, newTeamCommand());
  }
  say();
  if (interactive && (await confirm('Plan lanes and tasks for your group with your AI now?'))) {
    // Loaded only when wanted, like every command.
    const { askAndWrite } = await import('./plan.js');
    say();
    await askAndWrite(cwd);
    return;
  }
  const command = newTeamCommand();
  // The whole start is the leader's (and their AI's): the group is invited
  // last, once there's work waiting for each of them.
  say('Next steps: (in this order; you or your AI can do each one)');
  say(
    `  1. Plan the work:  ${command} plan   (it asks what you're building and who's in your group)`,
  );
  say(
    `     Your AI can run it too: ${command} member add <id> --name "Their Name" --github <user> for each person, then ${command} plan --idea "<what you're building>"`,
  );
  say('  2. Your AI follows .team/plan-request.md: it splits the work.');
  say(`  3. You say OK to the plan on your board:  ${command} plan review`);
  say('  4. Your AI builds the skeleton, so everyone can start at once.');
  say(`  5. Send each person their own message:  ${command} invite   (not before: it refuses)`);
}
