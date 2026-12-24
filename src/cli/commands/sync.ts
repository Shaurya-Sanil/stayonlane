// stayonlane sync

import { parseArgs } from 'node:util';
import { LanesError } from '../../core/errors.js';
import { describeMainCheck } from '../../core/git-help.js';
import { repointAiHooks } from '../../core/ops/ai-hooks.js';
import { repointHook } from '../../core/ops/hooks.js';
import { syncRepo, type SyncResult } from '../../core/ops/sync.js';
import { openRepo } from '../../core/repo.js';
import { parseOrExplain } from '../args.js';
import { say, sayDone, warn } from '../output.js';
import { thisCli } from './hooks.js';

export const usage = `Usage: stayonlane sync

Catches up with your team: downloads everyone's branches, moves your main
forward (fast-forward only; nothing is ever rebased or overwritten), shares
team changes you made offline, and lists what changed in at most 10 lines.`;

export async function run(args: string[], cwd: string): Promise<void> {
  parseOrExplain(usage, () => parseArgs({ args, options: {}, strict: true }));
  const repo = await openRepo(cwd);
  const result = await syncRepo(repo);
  const { settings } = result;
  // If the stayonlane that the hooks run has gone (reinstalled, npx cache
  // cleared), point them at this one. Quietly: it's housekeeping.
  await repointHook(repo, thisCli(), settings.command).catch(() => false);
  await repointAiHooks(repo, thisCli()).catch(() => undefined);

  if (result.offlineReason !== null) {
    // Nothing was synced, so this is an error (exit code 1), not a warning.
    throw new LanesError(
      `couldn't sync: ${result.offlineReason}.`,
      result.offlineReason === 'no remote'
        ? 'git remote add origin <your GitHub repo URL>, then run sync again'
        : 'check your internet connection, then run sync again',
    );
  }

  reportMain(result);
  if (result.changes.length === 0) {
    say('Nothing new from your team.');
  } else {
    say('What changed:');
    result.changes.forEach((line) => say(`  ${line}`));
  }
  if (result.taskHints.length > 0) {
    warn(
      result.taskHints.join(' '),
      `git merge ${settings.remote}/${settings.mainBranch}   (brings main into your branch; a merge, nothing rewritten)`,
    );
  }
  if (result.yourBranch !== null) {
    const { note, warning } = describeMainCheck(result.yourBranch);
    if (note !== null) {
      say(note);
    }
    if (warning !== null) {
      warn(warning.message, warning.fix);
    }
  }
}

function reportMain({ main, settings }: SyncResult): void {
  const branch = settings.mainBranch;
  const commits = (count: number) => `${count} commit${count === 1 ? '' : 's'}`;
  switch (main.kind) {
    case 'up-to-date':
      say(`Your ${branch} is up to date.`);
      break;
    case 'fast-forwarded':
      sayDone(`Updated your ${branch} (${commits(main.commits)} from your team).`);
      break;
    case 'pushed':
      sayDone(`Shared your saved team changes (${commits(main.commits)} pushed to ${branch}).`);
      break;
    case 'pull-request':
      say(`${branch} is protected, so your saved team changes are on branch ${main.branch}.`);
      say(
        main.url
          ? `Next: open a pull request to share them: ${main.url}`
          : `Next: open a pull request from ${main.branch} into ${branch} to share them.`,
      );
      break;
    case 'stuck':
      warn(`${main.reason}.`, main.fix);
      break;
  }
}
