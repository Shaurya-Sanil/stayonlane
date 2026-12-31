// stayonlane join [<your id>] [--new --name "Your Name"]

import { parseArgs } from 'node:util';
import { UsageError } from '../../core/errors.js';
import { gitValue } from '../../core/git.js';
import {
  guessMember,
  joinTeam,
  type JoinResult,
  type MemberChoice,
  type Welcome,
} from '../../core/ops/join.js';
import { openRepo } from '../../core/repo.js';
import type { Member } from '../../core/team.js';
import type { BoardTask } from '../../core/board.js';
import { parseOrExplain, requireArg } from '../args.js';
import { openBoard } from '../open-board.js';
import { reportTeamChange, say, sayDone, warn } from '../output.js';
import { ask, canAsk } from '../prompt.js';
import { installHooks } from './hooks.js';

export const usage = `Usage: stayonlane join [<your id>] [--no-hooks]
       stayonlane join --new --name "<your name>" [<your id>] [--github <user>]

Links your git email to your member file, so every command knows who you are.
Without an id it asks which member you are. With --new it adds you to the team
(when the leader hasn't). It also installs the lane check that runs before each
commit, and team news for your AI (--no-hooks skips both; see hooks --help). Safe to run again: it just shows your lanes and tasks.`;

/** How many tasks to list per group before saying "and N more". */
const LIST_LIMIT = 5;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values, positionals } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: {
        new: { type: 'boolean' },
        name: { type: 'string' },
        github: { type: 'string' },
        'no-hooks': { type: 'boolean' },
      },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (positionals.length > 1) {
    throw new UsageError('join takes at most one member id.', 'stayonlane join <your id>');
  }
  if (!values.new && (values.name !== undefined || values.github !== undefined)) {
    throw new UsageError(
      '--name and --github only work together with --new.',
      'stayonlane join --new --name "Your Name"',
    );
  }

  const repo = await openRepo(cwd);
  const gitName = await gitValue(repo.root, ['config', '--get', 'user.name'], {
    allowFailure: true,
  });
  let newMember: { name: string; github?: string } | undefined;
  if (values.new) {
    const name = values.name ?? (canAsk() ? await ask('Your name', gitName) : undefined);
    newMember = {
      name: requireArg(name, '--name "<your name>"', usage),
      ...(values.github !== undefined && { github: values.github }),
    };
  }

  const result = await joinTeam(repo, {
    ...(positionals[0] !== undefined && { memberId: positionals[0] }),
    ...(newMember !== undefined && { newMember }),
    ...(canAsk() && { choose: (members: Member[]) => pickMember(members, gitName) }),
  });

  sayDone(headline(result));
  if (result.outcome !== null) {
    reportTeamChange(result.outcome, result.welcome.command);
  }
  if (values['no-hooks'] !== true) {
    await installHooks(repo, result.welcome.command);
  }
  say();
  printWelcome(result.welcome);
  result.warnings.forEach((warning) => warn(warning));
  say();
  await openBoard(
    repo,
    result.welcome.command,
    'it shows their part, what everyone is building right now, and where to send an idea. It keeps itself up to date.',
  );
}

/** Asks which member you are, from a numbered list, or adds you when you're not on it. */
async function pickMember(members: Member[], gitName: string): Promise<MemberChoice> {
  say('Which team member are you?');
  const width = Math.max(...members.map((member) => member.id.length));
  members.forEach((member, index) => {
    const linked = member.emails.length > 0 ? '  (already linked)' : '';
    say(`  ${index + 1}. ${member.id.padEnd(width)}  ${member.name}${linked}`);
  });
  const notListed = members.length + 1;
  say(`  ${notListed}. I'm not on the list (add me)`);
  // Your git name usually says who you are: then Enter is enough.
  const guess = guessMember(members, gitName);
  const answer = await ask('Number or id', guess ? String(members.indexOf(guess) + 1) : '');
  const number = Number(answer);
  if (number === notListed) {
    return { name: await askName(gitName) };
  }
  // A number picks from the list; anything else is taken as an id (join checks it).
  return Number.isInteger(number) && number >= 1 && number <= members.length
    ? (members[number - 1]?.id ?? answer)
    : answer;
}

/** Your name for a new member file; asks again rather than accept an empty one. */
async function askName(gitName: string): Promise<string> {
  let name = '';
  while (name === '') {
    name = await ask('Your name', gitName);
  }
  return name;
}

function headline(result: JoinResult): string {
  const { member, email } = result;
  switch (result.kind) {
    case 'already-linked':
      return `You're already linked as ${member.id} (${member.name}). Nothing to change.`;
    case 'linked':
      return `Welcome, ${member.name}! Your git email (${email}) is now linked to ${member.id}.`;
    case 'created':
      return `Welcome, ${member.name}! You're on the team as ${member.id}.`;
  }
}

function printWelcome(welcome: Welcome): void {
  const leaderNames = welcome.leaders.map((leader) => leader.name).join(' or ') || 'your leader';

  if (welcome.lanes.length === 0) {
    say(
      welcome.isLeader
        ? 'Your lanes: none yet (leaders can work without one).'
        : `Your lanes: none yet. Ask ${leaderNames} to add you to one.`,
    );
  } else {
    const lanes = welcome.lanes.map((lane) => `${lane.id} (${lane.paths.join(', ')})`);
    say(`Your lanes: ${lanes.join('; ')}`);
    say('Everything in there is yours: change or add what you like, by hand or with your AI.');
  }
  printTasks('Your tasks:', welcome.myTasks);
  printTasks('Free tasks in your lanes:', welcome.unclaimed);

  const next = welcome.myTasks[0] ?? welcome.unclaimed[0];
  say();
  if (next) {
    say(`Next: ${welcome.command} start ${next.task.id}`);
  } else if (welcome.isLeader) {
    say(
      `Next: add a task: ${welcome.command} task new "<title>" --lane <lane>   (or plan the work: ${welcome.command} plan)`,
    );
  } else if (welcome.lanes.length > 0) {
    say(
      `Next: nothing is planned for you yet, so start something of your own: ${welcome.command} start "<what, in a few words>"`,
    );
  } else {
    say(`Next: ask ${leaderNames} for a task. Meanwhile, see the board: ${welcome.command} status`);
  }
}

function printTasks(heading: string, tasks: BoardTask[]): void {
  if (tasks.length === 0) {
    return;
  }
  say(heading);
  for (const { task, state } of tasks.slice(0, LIST_LIMIT)) {
    say(`  ${task.id}  ${task.title}  [${state}]`);
  }
  if (tasks.length > LIST_LIMIT) {
    say(`  ...and ${tasks.length - LIST_LIMIT} more`);
  }
}
