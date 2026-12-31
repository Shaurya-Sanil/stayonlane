// stayonlane plan: the leader describes the app and the group, and their own
// AI splits the work (docs/SPEC.md section 13). stayonlane asks the questions
// and writes the drafts; it never calls an AI itself.

import { parseArgs } from 'node:util';
import { LanesError, UsageError } from '../../core/errors.js';
import {
  applyPlan,
  checkPlanDraft,
  planCounts,
  startPlan,
  waitForPlanAnswer,
  writePlanDraft,
  type PlanAnswers,
  type PlanDraftCheck,
} from '../../core/ops/plan.js';
import { PLAN_FILE, PLAN_REQUEST_FILE } from '../../core/paths.js';
import type { PlanCheck, PlanMember } from '../../core/plan.js';
import { openRepo, type Repo } from '../../core/repo.js';
import { skeletonSteps } from '../../core/start-stage.js';
import type { Member, Team } from '../../core/team.js';
import { plainStyle, slugify, type TextStyle } from '../../core/text.js';
import { ID_PATTERN } from '../../core/yaml-io.js';
import { parseOrExplain } from '../args.js';
import { openBoard } from '../open-board.js';
import { reportTeamChange, say, sayDone, warn } from '../output.js';
import { ask, canAsk, confirm } from '../prompt.js';
import { terminalStyle } from '../style.js';
import { loadInvites } from '../../core/ops/invite.js';
import { printInvites } from './invite.js';
import { askSize, checkSize } from '../size-question.js';
import type { ProjectSize } from '../../core/size.js';

export const usage = `Usage: stayonlane plan [--size <size>]   ask about your project and group (leaders)
       stayonlane plan --idea "<text>" [--size <size>]   the same, without questions
       stayonlane plan check            check the plan your AI filled in
       stayonlane plan review [--wait <seconds>]   show it to the leader on the board
       stayonlane plan apply [--yes]    apply it as one commit (leaders)

Plan the work with your AI. "plan" asks what you're building and who's in
your group, then writes ${PLAN_FILE} and ${PLAN_REQUEST_FILE}.
Your AI reads the request, fills in lanes and tasks, and runs "plan check"
until it says OK. Then "plan review" opens your board with who builds what:
press "Looks good", or say what to change. Nothing is shared until you say OK.
After that your AI builds the skeleton, and only then is there a message to send.
  --idea  what you're building, in a sentence or two: skips the questions, so
          your AI can run it. The people are the team's members (add them first:
          stayonlane member add <id> --name "Their Name" --github <user>).
  --size  quick, normal or careful, if the team hasn't said yet (init asks it)
  --wait  how long "plan review" waits for the leader's answer (default 90, at most 600)
  --yes   apply without asking (needed when there's no terminal to ask in)`;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values, positionals } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: {
        yes: { type: 'boolean', short: 'y' },
        idea: { type: 'string' },
        size: { type: 'string' },
        wait: { type: 'string' },
      },
      allowPositionals: true,
      strict: true,
    }),
  );
  const [subcommand, extra] = positionals;
  if (
    extra !== undefined ||
    (subcommand !== undefined && !['check', 'review', 'apply'].includes(subcommand))
  ) {
    throw new UsageError(
      `unknown command "plan ${positionals.join(' ')}".`,
      'stayonlane plan --help',
    );
  }
  if (values.wait !== undefined && subcommand !== 'review') {
    throw new UsageError('--wait is only for "plan review".', 'stayonlane plan review --wait 90');
  }
  if (values.yes && subcommand !== 'apply') {
    throw new UsageError('--yes is only for "plan apply".', 'stayonlane plan apply --yes');
  }
  if ((values.idea !== undefined || values.size !== undefined) && subcommand !== undefined) {
    throw new UsageError(
      '--idea and --size are for "plan" itself, before your AI fills the plan in.',
      'stayonlane plan --idea "<what you\'re building>"',
    );
  }
  if (subcommand === 'check') {
    await check(cwd);
  } else if (subcommand === 'review') {
    await review(cwd, parseWait(values.wait));
  } else if (subcommand === 'apply') {
    await apply(cwd, values.yes === true);
  } else {
    const size = values.size === undefined ? undefined : checkSize(values.size);
    await askAndWrite(cwd, { idea: values.idea, size });
  }
}

/** plan check: the summary and warnings, or every problem. Writes nothing. */
async function check(cwd: string): Promise<void> {
  const repo = await openRepo(cwd);
  const draft = await checkPlanDraft(repo);
  showPlan(draft);
  say(`OK: the plan is ready. Next, show it to your leader: ${draft.command} plan review`);
}

const DEFAULT_WAIT_S = 90;
const MAX_WAIT_S = 600;

function parseWait(text: string | undefined): number {
  const seconds = text === undefined ? DEFAULT_WAIT_S : Number(text);
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > MAX_WAIT_S) {
    throw new UsageError(
      `--wait should be 0 to ${MAX_WAIT_S} seconds.`,
      'stayonlane plan review --wait 90',
    );
  }
  return seconds;
}

/**
 * plan review: opens the board with the plan, and waits for the leader's
 * answer there. The wait is short because AI tools stop a command after about
 * two minutes; no answer isn't a problem, and the last lines say how to go on.
 */
async function review(cwd: string, waitSeconds: number): Promise<void> {
  const repo = await openRepo(cwd);
  const { command } = (await startPlan(repo)).team.config.settings;
  const draft = await checkPlanDraft(repo);
  showPlan(draft);
  say();
  const url = await openBoard(
    repo,
    command,
    'the plan is on it, with who builds what. They press "Looks good", or write what to change.',
  );
  const answer =
    url === null ? { kind: 'none' as const } : await waitForPlanAnswer(repo, waitSeconds * 1000);
  say();
  switch (answer.kind) {
    case 'approved':
      sayDone('They said OK, and the plan is applied.');
      await sayAfterPlan(repo);
      return;
    case 'change':
      say(`They want a change: ${answer.text}`);
      say(
        `Next: change ${PLAN_FILE}, then: ${command} plan check, and ${command} plan review again.`,
      );
      return;
    case 'none':
      say(
        'No answer yet. Ask your person in the chat: does this split look good, or what should change?',
      );
      say(`  They pressed "Looks good" on the board: ${command} brief   (says what's next)`);
      say(`  They say OK in the chat:                ${command} plan apply --yes`);
      say(
        `  They want a change: change ${PLAN_FILE}, then ${command} plan check and plan review again.`,
      );
  }
}

/** After the OK: the skeleton if it isn't there, else the messages to send. */
async function sayAfterPlan(repo: Repo): Promise<void> {
  const invites = await loadInvites(repo);
  if (invites.stage.kind === 'skeleton') {
    say(`Next: ${skeletonSteps(invites.stage.missing, invites.command)}`);
  } else if (invites.blocked !== null) {
    say(`Next: ${invites.blocked.fix}`);
  } else if (invites.people.length > 0) {
    printInvites(invites);
  } else {
    say(`Next: teammates see the new tasks after: ${invites.command} sync`);
  }
}

/** plan apply: the same summary, a y/N question, then one team commit. */
async function apply(cwd: string, yes: boolean): Promise<void> {
  const repo = await openRepo(cwd);
  const result = await applyPlan(repo, {
    async confirm(draft) {
      showPlan(draft);
      if (yes) {
        return true;
      }
      if (!canAsk()) {
        throw new UsageError(
          "plan apply asks before it commits, and there's no terminal to ask in.",
          `${draft.command} plan apply --yes   (after reading the summary above)`,
        );
      }
      return confirm("Apply this plan? It's one commit, pushed to main.");
    },
  });
  if (result.outcome === null) {
    say(`Nothing applied. Your plan is still in ${PLAN_FILE}.`);
    return;
  }
  sayDone(`Applied the plan for ${result.project}.`);
  reportTeamChange(result.outcome, result.command);
  say();
  await sayAfterPlan(repo);
}

/** The summary (docs/SPEC.md section 13.5), then any warnings. */
function showPlan({ project, check: result }: PlanDraftCheck): void {
  planSummary(project, result, terminalStyle()).forEach((line) => say(line));
  result.warnings.forEach((warning) => warn(warning));
}

/** The plan as a few short tables: what the leader reads before saying yes. */
export function planSummary(
  project: string,
  result: PlanCheck,
  style: TextStyle = plainStyle,
): string[] {
  const { plan } = result;
  const lines = [style.heading(`Plan for ${project}: ${planCounts(result)}`)];
  if (result.newMembers.length > 0) {
    lines.push(
      style.heading('New members'),
      ...table(result.newMembers.map((m) => [m.id, m.name])),
    );
  }
  if (plan.lanes.length > 0) {
    lines.push(
      style.heading('Lanes'),
      ...table(plan.lanes.map((lane) => [lane.id, lane.owners.join(', '), lane.paths.join(', ')])),
    );
  }
  if (result.newShared.length > 0) {
    lines.push(`Shared: ${result.newShared.join(', ')}`);
  }
  if (plan.contracts.length > 0) {
    lines.push(
      style.heading('Contracts'),
      ...table(
        plan.contracts.map((c) => [
          c.name,
          `${c.provider} -> ${c.consumers.join(', ')}`,
          c.summary,
        ]),
      ),
    );
  }
  if (plan.tasks.length > 0) {
    lines.push(
      style.heading('Tasks'),
      ...table(
        plan.tasks.map((task) => [
          task.id,
          task.title,
          task.lane,
          task.owner ?? '(open)',
          task.dependsOn.length > 0 ? `after ${task.dependsOn.join(', ')}` : '',
        ]),
      ),
    );
  }
  return lines;
}

/** Rows as aligned columns, indented two spaces, three spaces between columns. */
function table(rows: string[][]): string[] {
  const widths = (rows[0] ?? []).map((_, column) =>
    Math.max(...rows.map((row) => (row[column] ?? '').length)),
  );
  return rows.map((row) =>
    `  ${row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('   ')}`.trimEnd(),
  );
}

/** What `plan` was given as flags. */
export interface PlanFlags {
  idea?: string | undefined;
  size?: ProjectSize | undefined;
}

/** The questions, then the drafts. `init` calls this too, when the leader says yes. */
export async function askAndWrite(cwd: string, flags: PlanFlags = {}): Promise<void> {
  const repo = await openRepo(cwd);
  const { team, me, draftExists, notes } = await startPlan(repo);
  notes.forEach((note) => warn(note));
  const command = team.config.settings.command;
  // A size only goes into the plan when the team hasn't got one yet.
  const needsSize = team.config.settings.size === null;

  let answers: PlanAnswers;
  if (flags.idea !== undefined) {
    // No questions: the leader's AI can run this. Everyone on the team is in
    // the plan, with no kind of work given (the AI asks, or guesses from the idea).
    if (flags.idea.trim() === '') {
      throw new UsageError('--idea is empty.', `${command} plan --idea "<what you're building>"`);
    }
    if (draftExists) {
      // The drafts aren't committed, so writing over a filled-in plan loses it for good.
      throw new LanesError(
        `there's a plan in ${PLAN_FILE} already, and plan --idea won't write over it.`,
        `${command} plan check   (or delete ${PLAN_FILE} to start over)`,
      );
    }
    answers = {
      idea: flags.idea,
      members: team.members.map((member) => ({ id: member.id, name: member.name })),
      ...(needsSize && { size: flags.size ?? 'quick' }),
    };
  } else {
    if (!canAsk()) {
      // An AI tool or a script can't answer questions: give it the idea instead.
      throw new UsageError(
        'plan asks you questions, so it needs a terminal.',
        `${command} plan --idea "<what you're building>"   (no questions; add people first with: ${command} member add)`,
      );
    }
    if (draftExists && !(await confirm(`There's a plan in ${PLAN_FILE} already. Start over?`))) {
      say(`Kept your plan. Check it with: ${command} plan check`);
      return;
    }
    say(
      "Let's plan the work. Your AI will split it into lanes and tasks; you check it before anything is saved.",
    );
    say();
    answers = await askPlanQuestions({ ask, say }, team, me);
    if (needsSize) {
      answers.size = flags.size ?? (await askSize());
    }
  }
  await writePlanDraft(repo, answers);

  if (flags.idea === undefined) {
    say(); // A gap after the questions.
  }
  const people = answers.members.length;
  sayDone(
    `Wrote ${PLAN_FILE} (${people} ${people === 1 ? 'person' : 'people'}) and ${PLAN_REQUEST_FILE}.`,
  );
  say(`Next: tell your AI:  "Read ${PLAN_REQUEST_FILE} and do what it says."`);
  say('  It splits the work and shows you the plan on your board. You say OK, it builds the');
  say('  skeleton, and then you get a message to send each person. Send nothing before that.');
}

/** How the questions reach the leader. Tests pass a script instead. */
export interface QuestionIo {
  ask(question: string, fallback?: string): Promise<string>;
  say(line?: string): void;
}

const WORK_EXAMPLES = 'e.g. frontend, backend, design, testing';
const MAX_WORK = 80;

/** The questions of docs/SPEC.md section 13.2, asked again until each answer is usable. */
export async function askPlanQuestions(
  io: QuestionIo,
  team: Team,
  me: Member,
): Promise<PlanAnswers> {
  let idea = '';
  while (idea === '') {
    idea = await io.ask('What are you building? (a sentence or two)');
  }

  // People already on the team (at least you, the leader).
  const members: PlanMember[] = [];
  for (const member of team.members) {
    const who = member.id === me.id ? `you, ${member.name}` : member.name;
    const work = await askWork(
      io,
      `What kind of work suits ${who}? (${WORK_EXAMPLES}; Enter to skip)`,
    );
    members.push({ id: member.id, name: member.name, ...(work !== '' && { work }) });
  }

  // New teammates, until the leader presses Enter at "Name".
  for (;;) {
    io.say('Add a teammate (press Enter when everyone is in)');
    const name = await io.ask('  Name');
    if (name === '') {
      return { idea, members };
    }
    const id = await askId(io, name, [
      ...team.members.map((m) => m.id),
      ...members.map((m) => m.id),
    ]);
    const github = await io.ask('  GitHub username (optional)');
    const work = await askWork(io, `  What kind of work suits ${name}? (optional)`);
    members.push({
      id,
      name,
      ...(github !== '' && { github }),
      ...(work !== '' && { work }),
    });
  }
}

async function askWork(io: QuestionIo, question: string): Promise<string> {
  for (;;) {
    const work = await io.ask(question);
    if (work.length <= MAX_WORK) {
      return work;
    }
    io.say(`  Please keep it under ${MAX_WORK} characters (that was ${work.length}).`);
  }
}

async function askId(io: QuestionIo, name: string, taken: string[]): Promise<string> {
  // The first name, e.g. "riya"; the whole name ("riya-sharma") if that's taken.
  const firstName = slugify(name.split(/\s+/)[0] ?? '', 20, '');
  const suggestion =
    [firstName, slugify(name, 20, '')].find((id) => id !== '' && !taken.includes(id)) ?? '';
  for (;;) {
    const id = await io.ask('  Member id', suggestion);
    if (!ID_PATTERN.test(id)) {
      io.say('  An id uses lowercase letters, digits and dashes, e.g. riya or riya-s.');
    } else if (taken.includes(id)) {
      io.say(`  "${id}" is taken; pick another.`);
    } else {
      return id;
    }
  }
}
