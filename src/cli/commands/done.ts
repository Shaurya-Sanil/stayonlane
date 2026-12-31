// stayonlane done [<task>] [--met "1: ..."] [--missing "2: ..."] [--no-wait] [--no-pr]

import { parseArgs } from 'node:util';
import { UsageError } from '../../core/errors.js';
import { describeMainCheck } from '../../core/git-help.js';
import { describeCatchUp } from '../../core/ops/catch-up.js';
import { finishTask, type DoneResult, type DoneWaiting } from '../../core/ops/done.js';
import { openRepo } from '../../core/repo.js';
import type { Answers } from '../../core/requirements.js';
import { parseOrExplain } from '../args.js';
import { say, sayDone, warn } from '../output.js';

export const usage = `Usage: stayonlane done [<task>] [--met "1: <how>"] [--missing "2: <why>"]
                       [--no-wait] [--no-pr]

Shares your finished task with the team. Everything must be committed first.
It asks how each requirement was met; one that isn't can be shared too, and the
board shows it. Then it pushes your branch. GitHub checks it and puts it on main
as one commit, done waits for that, and your copy gets everyone's latest work.
If a leader merges by hand, it opens the pull request instead. Safe to run again.
  --met      requirement 1 is met, and how (one for each)
  --missing  requirement 2 isn't, and why
  --no-wait  don't wait for GitHub
  --no-pr    don't open a pull request`;

/** AI tools stop a command after two minutes, so give up a little before that. */
const WAIT_MS = 100_000;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values, positionals } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: {
        'no-pr': { type: 'boolean' },
        'no-wait': { type: 'boolean' },
        met: { type: 'string', multiple: true },
        missing: { type: 'string', multiple: true },
      },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (positionals.length > 1) {
    throw new UsageError('done takes at most one task id.', 'stayonlane done T-012');
  }

  const result = await finishTask(await openRepo(cwd), {
    ...(positionals[0] !== undefined && { taskId: positionals[0] }),
    answers: readAnswers(values.met ?? [], values.missing ?? []),
    openPr: values['no-pr'] !== true,
    waitMs: values['no-wait'] === true ? 0 : WAIT_MS,
  });
  const { task, branch, settings } = result;

  if (result.committed) {
    sayDone(`Marked ${task.id} ${task.title} as done.`);
  } else {
    say(`${task.id} ${task.title} was already marked done.`);
  }
  for (const { text, answer } of result.missing) {
    say(`Missing, and the board says so: ${text} (${answer?.text ?? ''})`);
  }
  if (result.push.ok) {
    sayDone(`Pushed ${branch}.`);
  } else {
    warn(
      `couldn't push ${branch}: ${result.push.reason}.`,
      `git push -u ${settings.remote} ${branch}, then run: ${settings.command} done ${task.id}`,
    );
  }
  if (result.checksUrl !== null && result.push.ok) {
    reportMerge(result, result.checksUrl);
  } else {
    reportPullRequest(result);
  }
  result.waiting.forEach((waiting) => say(waitingLine(waiting)));
  result.warnings.forEach((warning) => warn(warning));
  // Only a conflict is worth a line here; main moving on is normal.
  const conflict =
    result.main &&
    describeMainCheck(result.main, `run: ${settings.command} done ${task.id}`).warning;
  if (conflict && result.merged !== true) {
    warn(conflict.message, conflict.fix);
  }
}

/** "1: the form shows it" -> requirement 1, met, "the form shows it". */
function readAnswers(met: string[], missing: string[]): Answers {
  const answers: Answers = new Map();
  const read = (given: string, isMet: boolean) => {
    const [, number, text] = /^\s*(\d+)\s*[:.)-]?\s+(\S[\s\S]*)$/.exec(given) ?? [];
    if (number === undefined || text === undefined) {
      const flag = isMet ? '--met' : '--missing';
      throw new UsageError(
        `${flag} "${given}" should be the requirement's number, then ${isMet ? 'how' : 'why'}.`,
        `${flag} "1: ${isMet ? 'the form shows the error under the field' : 'only tried on a laptop'}"`,
      );
    }
    answers.set(Number(number), { met: isMet, text: text.trim().replace(/\s+/g, ' ') });
  };
  met.forEach((given) => read(given, true));
  missing.forEach((given) => read(given, false));
  return answers;
}

/** GitHub's check puts it on main by itself: did it, while we waited? */
function reportMerge({ merged, caughtUp, task, settings }: DoneResult, checksUrl: string): void {
  if (merged !== true) {
    say(
      merged === null
        ? `GitHub checks ${task.id} and puts it on main by itself, in a minute or two: ${checksUrl}`
        : `GitHub is still checking ${task.id}, or it found a problem. See: ${checksUrl}`,
    );
    say(
      `Next: ${settings.command} sync   (in a minute: brings it into your copy once it's on main)`,
    );
    return;
  }
  sayDone(`${task.id} is on main: everyone gets it with their next sync.`);
  const { note, warning } =
    caughtUp === null ? { note: null, warning: null } : describeCatchUp(caughtUp, settings);
  if (warning !== null) {
    warn(warning.message, warning.fix);
  } else {
    say(note ?? "Your copy has the team's latest work.");
  }
  say(`Next: ${settings.command} brief   (to see what's next for you)`);
}

/** "Riya Sharma's T-006 Order page was waiting on this: it can go ahead once this is on main." */
function waitingLine(waiting: DoneWaiting): string {
  const name = `${waiting.id} ${waiting.title}`;
  const whose = waiting.mine
    ? `Your ${name}`
    : waiting.owner === null
      ? `${name} (no owner yet)`
      : `${waiting.owner}'s ${name}`;
  if (waiting.stillWaitsOn.length > 0) {
    return `${whose} waits on this and on ${waiting.stillWaitsOn.join(', ')}.`;
  }
  return `${whose} was waiting on this: it can go ahead once this is on main.`;
}

function reportPullRequest({ pr, task, branch, settings }: DoneResult): void {
  // When opening the pull request is left to you, that's your next step.
  let youOpenIt = false;
  switch (pr.kind) {
    case 'skipped':
      return;
    case 'created':
      sayDone(`Opened the pull request: ${pr.url}`);
      break;
    case 'already-open':
      say(`The pull request is already open${pr.url ? `: ${pr.url}` : '.'}`);
      break;
    case 'compare':
      say(`Next: open the pull request: ${pr.url}`);
      youOpenIt = true;
      break;
    case 'manual':
      say(`Next: open a pull request from ${branch} into ${settings.mainBranch}.`);
      youOpenIt = true;
      break;
  }
  say(`When it's merged, ${task.id} counts as done for everyone.`);
  say(`${youOpenIt ? 'Then' : 'Next'}: ${settings.command} brief   (to see what's next for you)`);
}
