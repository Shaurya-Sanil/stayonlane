// stayonlane hooks install | uninstall

import path from 'node:path';
import { LanesError, UsageError } from '../../core/errors.js';
import {
  AI_HOOKS_APPROVE,
  describeAiHooks,
  installAiHooks,
  uninstallAiHooks,
} from '../../core/ops/ai-hooks.js';
import { hookLine, installHook, uninstallHook, type InstallResult } from '../../core/ops/hooks.js';
import { loadTeamAndMe } from '../../core/ops/shared.js';
import { readState, writeState } from '../../core/state.js';
import { ownerNames } from '../../core/stop-edit.js';
import { openRepo, workingTree, type Repo } from '../../core/repo.js';
import { DEFAULT_SETTINGS, loadTeam } from '../../core/team.js';
import { parseOrExplain } from '../args.js';
import { say, sayDone, warn } from '../output.js';
import { parseArgs } from 'node:util';

/** Long enough for one change, short enough that nobody forgets it's on. */
const ALLOW_HOURS = 2;

export const usage = `Usage: stayonlane hooks install
       stayonlane hooks uninstall
       stayonlane hooks allow <lane>

Sets up (or removes) two things in this clone. join does it for you.

The lane check, a commit-msg hook. Before each commit it checks the files
against the lanes: a commit that changes someone else's lane gets a warning,
and with strict: true it's refused. It also reminds you about the task id and
"shared:" notes. It never blocks a commit if stayonlane is missing.

Team news for your AI. Claude Code, Codex and Antigravity check for news when
you send a prompt and while they work, so your AI knows what teammates did.
The settings are yours only: git ignores them (.claude/settings.local.json,
.codex/hooks.json, .agents/hooks.json).

The same settings stop your AI before it edits a teammate's part. It tells you
whose part it is and offers to ask them. They said yes already? allow <lane>
lets your AI edit there for ${ALLOW_HOURS} hours.

It never touches a hook you wrote yourself.`;

export async function run(args: string[], cwd: string): Promise<void> {
  const { positionals } = parseOrExplain(usage, () =>
    parseArgs({ args, options: {}, allowPositionals: true, strict: true }),
  );
  const action = positionals[0];
  if (action === 'allow') {
    await allow(await openRepo(cwd), positionals.slice(1));
    return;
  }
  if (positionals.length !== 1 || (action !== 'install' && action !== 'uninstall')) {
    throw new UsageError('hooks needs "install" or "uninstall".', 'stayonlane hooks install');
  }
  const repo = await openRepo(cwd);
  const command = await commandFor(repo);

  if (action === 'install') {
    await installAiNews(repo, command);
    const { file, result } = await installHook(repo, thisCli(), command);
    if (result === 'foreign') {
      // You asked for it explicitly, so not getting it is an error (exit 1).
      throw new LanesError(
        `you already have a commit-msg hook (${relative(repo, file)}), so stayonlane didn't touch it.`,
        `add this line to that hook to check commits against the lanes too: ${hookLine(thisCli())}`,
      );
    }
    reportInstall(repo, file, result, command);
    return;
  }
  const removed = await uninstallAiHooks(repo);
  if (removed.length > 0) {
    sayDone(`Removed the team news for your AI (from ${removed.join(', ')}).`);
  }
  const { file, result } = await uninstallHook(repo);
  switch (result) {
    case 'ours':
      sayDone('Removed the lane check: commits in this clone are no longer checked.');
      break;
    case 'missing':
      say("The lane check isn't installed here, so there was nothing to remove.");
      break;
    case 'foreign':
      say(`${relative(repo, file)} isn't stayonlane's hook, so it was left alone.`);
      break;
  }
}

/** hooks allow <lane>: the lane's owner agreed, so the AI may edit there for a while. */
async function allow(repo: Repo, ids: string[]): Promise<void> {
  const { team, me } = await loadTeamAndMe(repo);
  const lanes = team.config.lanes.map((lane) => lane.id);
  const lane = team.config.lanes.find(({ id }) => id === ids[0]);
  if (ids.length !== 1 || lane === undefined) {
    throw new UsageError(
      'hooks allow needs one lane.',
      `${team.config.settings.command} hooks allow <lane>   (lanes: ${lanes.join(', ') || 'none yet'})`,
    );
  }
  if (lane.owners.includes(me.id)) {
    say(`${lane.id} is your own part: you never need this there.`);
    return;
  }
  const until = new Date(Date.now() + ALLOW_HOURS * 60 * 60_000).toISOString();
  await writeState(repo, {
    allowed: { ...(await readState(repo)).allowed, [lane.id]: until },
  });
  sayDone(
    `Your AI may edit ${ownerNames(team, lane)}'s part (${lane.id}) for ${ALLOW_HOURS} hours.`,
  );
}

/** Sets up the AI tools to get the team news by themselves, and says so. */
async function installAiNews(repo: Repo, command: string): Promise<void> {
  const { ready, problems } = describeAiHooks(await installAiHooks(repo, thisCli()), command);
  if (ready !== null) {
    sayDone(`Your AI gets team news by itself now, in ${ready}.`);
    say(`(${AI_HOOKS_APPROVE})`);
  }
  problems.forEach(({ message, fix }) => warn(message, fix));
}

/**
 * join and init install the hooks for you (skip it with --no-hooks). A
 * problem here never fails them: hooks are helpers, not a requirement.
 */
export async function installHooks(repo: Repo, command: string): Promise<void> {
  try {
    await installAiNews(repo, command);
  } catch (error) {
    warn(
      `couldn't set up the team news for your AI: ${error instanceof Error ? error.message : String(error)}`,
      `${command} hooks install`,
    );
  }
  try {
    const { file, result } = await installHook(repo, thisCli(), command);
    reportInstall(repo, file, result, command);
  } catch (error) {
    warn(
      `couldn't install the lane check: ${error instanceof Error ? error.message : String(error)}`,
      `${command} hooks install`,
    );
  }
}

/** Tells you what installing the hook did. join, init and hooks install share it. */
export function reportInstall(
  repo: Repo,
  file: string,
  result: InstallResult,
  command: string,
): void {
  switch (result) {
    case 'installed':
    case 'updated':
      sayDone(
        `${result === 'installed' ? 'Installed' : 'Updated'} the lane check: before each commit, it warns if you change someone else's lane.`,
      );
      say(`(Only in this clone. Remove it with: ${command} hooks uninstall)`);
      break;
    case 'unchanged':
      say('The lane check is already installed in this clone.');
      break;
    case 'foreign':
      warn(
        `you already have a commit-msg hook (${relative(repo, file)}), so stayonlane didn't touch it and commits aren't checked against the lanes.`,
        `add this line to that hook to check them too: ${hookLine(thisCli())}`,
      );
      break;
  }
}

/** The stayonlane that's running now (its main.js), which the hook will run. */
export function thisCli(): string {
  const script = process.argv[1];
  if (script === undefined) {
    throw new LanesError(
      "couldn't tell where stayonlane is installed.",
      'run it as "npx stayonlane hooks install"',
    );
  }
  return path.resolve(script);
}

/** How messages should name us here: the team's settings.command, if there is a team. */
async function commandFor(repo: Repo): Promise<string> {
  try {
    return (await loadTeam(workingTree(repo))).config.settings.command;
  } catch {
    return DEFAULT_SETTINGS.command;
  }
}

function relative(repo: Repo, file: string): string {
  return path.relative(repo.root, file).split(path.sep).join('/');
}
