// stayonlane start <task>

import { parseArgs } from 'node:util';
import { UsageError } from '../../core/errors.js';
import { describeCatchUp } from '../../core/ops/catch-up.js';
import { startOwn, startTask, type StartResult } from '../../core/ops/start.js';
import { openRepo } from '../../core/repo.js';
import { parseOrExplain, requireArg } from '../args.js';
import { say, sayDone, warn } from '../output.js';

export const usage = `Usage: stayonlane start <task>      e.g. stayonlane start T-012
       stayonlane start "<what>" [--lane <lane>]

Claims a task on your own branch (lanes/<your id>), with everyone's latest work
in it. The claim is pushed so your teammates see it. If the task is already
yours, it just switches.

Want to add something of your own to your part? Say what, in a few words:
stayonlane start "Photo gallery". Nobody has to add a task or say yes first.
  --lane  which of your parts it goes in, if you have more than one`;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values, positionals } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: { lane: { type: 'string' } },
      allowPositionals: true,
      strict: true,
    }),
  );
  if (positionals.length > 1) {
    throw new UsageError(
      'start takes one task id, or what you want to add in quotes.',
      `stayonlane start "${positionals.join(' ')}"`,
    );
  }
  const what = requireArg(positionals[0], 'the task id, or what you want to add', usage);

  const repo = await openRepo(cwd);
  const result = looksLikeTaskId(what)
    ? await startTask(repo, what)
    : await startOwn(repo, what, values.lane);
  sayDone(headline(result));
  if (result.carriedChanges) {
    say(`Your uncommitted changes came along to ${result.branch}.`);
  }
  const { note, warning } = describeCatchUp(result.caughtUp, result.settings);
  if (note !== null) {
    say(note);
  }
  if (warning !== null) {
    warn(warning.message, warning.fix);
  }
  reportPush(result);

  const { command } = result.settings;
  const files = result.lanePaths.length > 0 ? ` (your files: ${result.lanePaths.join(', ')})` : '';
  say();
  say(`Next: build it${files}. Commit as "${result.task.id}: <what you did>".`);
  say(`Your AI gets the details from AGENTS.md and: ${command} brief`);
  say(`Then: ${command} done   (when it's finished)`);
  result.warnings.forEach((warning) => warn(warning));
}

/** "T-12", "12", and also a mistyped "T-1x": that shouldn't become a new task. */
function looksLikeTaskId(text: string): boolean {
  return /^(t-?)?\d\S*$/i.test(text.trim());
}

function headline({ kind, task, branch }: StartResult): string {
  const name = `${task.id} ${task.title}`;
  switch (kind) {
    case 'started':
      return `Started ${name} on branch ${branch}.`;
    case 'taken-over':
      return `Took over ${name} (your leader assigned it to you) on branch ${branch}.`;
    case 'switched':
      return `${name} is already yours. Switched to ${branch}.`;
    case 'already-on-it':
      return `You're already on ${branch} (${name}).`;
  }
}

function reportPush({ push, branch, settings }: StartResult): void {
  if (push === null) {
    return;
  }
  if (push.ok) {
    say(`Your teammates can see your claim (pushed ${branch}).`);
    return;
  }
  warn(
    `your claim is saved on this computer only: ${push.reason}.`,
    push.reason === 'no remote'
      ? `git remote add origin <your GitHub repo URL>, then: git push -u origin ${branch}`
      : `git push -u ${settings.remote} ${branch}   (once you're online)`,
  );
}
