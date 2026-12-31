// stayonlane done [<task>] [--no-pr]

import { parseArgs } from 'node:util';
import { UsageError } from '../../core/errors.js';
import { describeMainCheck } from '../../core/git-help.js';
import { finishTask, type DoneResult, type DoneWaiting } from '../../core/ops/done.js';
import { openRepo } from '../../core/repo.js';
import { parseOrExplain } from '../args.js';
import { say, sayDone, warn } from '../output.js';

export const usage = `Usage: stayonlane done [<task>] [--no-pr]

Finishes the task of the branch you're on: marks it done (the file moves to
.team/archive/), commits that, pushes the branch, and opens a pull request
(with GitHub's "gh" tool if you have it, otherwise it prints the link).
Everything must be committed first. When the PR is merged, the task is done
for everyone. Safe to run again.`;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values, positionals } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: { 'no-pr': { type: 'boolean' } },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (positionals.length > 1) {
    throw new UsageError('done takes at most one task id.', 'stayonlane done T-012');
  }

  const result = await finishTask(await openRepo(cwd), {
    ...(positionals[0] !== undefined && { taskId: positionals[0] }),
    openPr: values['no-pr'] !== true,
  });
  const { task, branch, settings } = result;

  if (result.committed) {
    sayDone(`Marked ${task.id} ${task.title} as done (moved to .team/archive/).`);
  } else {
    say(`${task.id} ${task.title} was already marked done on this branch.`);
  }
  if (result.push.ok) {
    sayDone(`Pushed ${branch}.`);
  } else {
    warn(
      `couldn't push ${branch}: ${result.push.reason}.`,
      `git push -u ${settings.remote} ${branch}, then run: ${settings.command} done`,
    );
  }
  if (result.checksUrl !== null && result.push.ok) {
    say(
      `GitHub checks ${task.id} and merges it into main by itself, in a minute or two: ${result.checksUrl}`,
    );
  } else {
    reportPullRequest(result);
  }
  result.waiting.forEach((waiting) => say(waitingLine(waiting)));
  say(`Share your update: ${settings.command} update   (paste it into your group chat)`);
  result.warnings.forEach((warning) => warn(warning));
  // Only a conflict is worth a line here; main moving on is normal.
  const conflict =
    result.main && describeMainCheck(result.main, `run: ${settings.command} done`).warning;
  if (conflict) {
    warn(conflict.message, conflict.fix);
  }
}

/** "Riya Sharma's T-006 Order page was waiting on this: it can go ahead once this is merged." */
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
  return `${whose} was waiting on this: it can go ahead once this is merged.`;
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
