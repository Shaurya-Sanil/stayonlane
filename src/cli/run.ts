// The command dispatcher. main.ts loads this only after the Node version check.
// Each command lives in its own file under commands/ and is loaded with
// import() only when it's used, so `stayonlane brief` doesn't pay for the
// code of `init`. That keeps startup fast.

import { readFileSync } from 'node:fs';
import { UsageError } from '../core/errors.js';
import { reportError, say } from './output.js';

export interface CommandModule {
  usage: string;
  /** Returns its exit code when it isn't 0 (e.g. check, which reports several problems). */
  run(args: string[], cwd: string): Promise<void | number>;
}

interface CommandEntry {
  /** Its line in `--help`, or null for an old name that only still works. */
  summary: string | null;
  load: () => Promise<CommandModule>;
}

/** Commands that exist, in the order `--help` lists them. */
const COMMANDS = new Map<string, CommandEntry>([
  [
    'init',
    {
      summary: 'set up stayonlane in this repo (leader, once)',
      load: () => import('./commands/init.js'),
    },
  ],
  [
    'plan',
    {
      summary: 'plan the work with your AI: lanes and tasks for the group (leader)',
      load: () => import('./commands/plan.js'),
    },
  ],
  [
    'member',
    {
      summary: 'member add / remove: add or remove a teammate (leader)',
      load: () => import('./commands/member.js'),
    },
  ],
  [
    'lane',
    {
      summary: 'lane add: add a lane of the codebase (leader)',
      load: () => import('./commands/lane.js'),
    },
  ],
  [
    'task',
    {
      summary: 'task new: add a task to a lane (leader)',
      load: () => import('./commands/task.js'),
    },
  ],
  [
    'assign',
    { summary: 'give a task to a member (leader)', load: () => import('./commands/assign.js') },
  ],
  [
    'invite',
    {
      summary: 'the message to send your group so they can join',
      load: () => import('./commands/invite.js'),
    },
  ],
  [
    'join',
    {
      summary: 'link your git email to your member file (teammates, once)',
      load: () => import('./commands/join.js'),
    },
  ],
  [
    'start',
    {
      summary: 'claim a task and switch to its branch',
      load: () => import('./commands/start.js'),
    },
  ],
  [
    'brief',
    {
      summary: 'your task and context in under 500 tokens (for your AI)',
      load: () => import('./commands/brief.js'),
    },
  ],
  [
    'status',
    { summary: 'the board: who is doing what', load: () => import('./commands/status.js') },
  ],
  [
    'ui',
    {
      summary: 'open the board in your browser (this computer only)',
      load: () => import('./commands/ui.js'),
    },
  ],
  [
    'site',
    {
      summary: 'write the board as a read-only website (for GitHub Pages)',
      load: () => import('./commands/site.js'),
    },
  ],
  [
    'sync',
    {
      summary: "catch up with your team's changes (safe: fast-forward only)",
      load: () => import('./commands/sync.js'),
    },
  ],
  [
    'news',
    {
      summary:
        'what teammates did since you last heard (your AI and the board check by themselves)',
      load: () => import('./commands/news.js'),
    },
  ],
  [
    'done',
    {
      summary: 'finish your task: archive it, push, open the pull request',
      load: () => import('./commands/done.js'),
    },
  ],
  [
    'propose',
    {
      summary: null, // now part of request
      load: () => import('./commands/propose.js'),
    },
  ],
  [
    'request',
    {
      summary: "ask your team for something new, or for a change in someone else's part",
      load: () => import('./commands/request.js'),
    },
  ],
  [
    'inbox',
    {
      summary: 'what teammates asked for; accept, decline or talk answers it',
      load: () => import('./commands/inbox.js'),
    },
  ],
  [
    'prototype',
    {
      summary: "prototypes: each person's AI tries their part in their style; pick a direction",
      load: () => import('./commands/prototype.js'),
    },
  ],
  [
    'update',
    {
      summary: 'your update for the group: what you finished, what you are on, what is next',
      load: () => import('./commands/update.js'),
    },
  ],
  [
    'report',
    {
      summary: 'who built what, from git; --me: your part; --hand-in: the report to hand in',
      load: () => import('./commands/report.js'),
    },
  ],
  [
    'check',
    {
      summary: 'find team problems, and files you changed in lanes that are not yours',
      load: () => import('./commands/check.js'),
    },
  ],
  [
    'ci',
    {
      summary: 'what GitHub runs on each push: checks a task and merges it when done',
      load: () => import('./commands/ci.js'),
    },
  ],
  [
    'hooks',
    {
      summary: 'hooks install: check each commit against the lanes (join does it for you)',
      load: () => import('./commands/hooks.js'),
    },
  ],
  [
    'generate',
    {
      summary: 'rewrite AGENTS.md, AI tool files and GitHub files from .team/',
      load: () => import('./commands/generate.js'),
    },
  ],
]);

/** Reads our version from package.json, so there's only one place to change it. */
function readVersion(): string {
  // This file runs from dist/cli/ (built) or src/cli/ (tests).
  // Both are two folders below the project root, where package.json lives.
  const packageJsonUrl = new URL('../../package.json', import.meta.url);
  const packageJson = JSON.parse(readFileSync(packageJsonUrl, 'utf8')) as { version: string };
  return packageJson.version;
}

function helpText(version: string): string {
  const listed = [...COMMANDS].flatMap(([name, { summary }]) =>
    summary === null ? [] : [{ name, summary }],
  );
  const width = Math.max(...listed.map(({ name }) => name.length));
  const lines = listed.map(({ name, summary }) => `  ${name.padEnd(width)}  ${summary}`);
  return [
    `stayonlane ${version} - lanes for teams that build with AI`,
    '',
    'Usage: stayonlane <command> [options]',
    '',
    'Commands:',
    ...lines,
    '',
    'Run "stayonlane <command> --help" for details. Spec: docs/SPEC.md',
    '',
  ].join('\n');
}

/**
 * Runs the CLI with the user's arguments (without "node" and the script path).
 * Returns the exit code: 0 = OK, 1 = a problem we explained, 2 = bad usage.
 */
export async function run(args: string[]): Promise<number> {
  const [name, ...rest] = args;

  if (name === '-v' || name === '--version') {
    say(readVersion());
    return 0;
  }
  if (name === undefined || name === '-h' || name === '--help' || name === 'help') {
    process.stdout.write(helpText(readVersion()));
    return 0;
  }

  const entry = COMMANDS.get(name);
  if (entry === undefined) {
    return reportError(new UsageError(`unknown command "${name}".`, 'stayonlane --help'));
  }

  try {
    const command = await entry.load();
    if (rest.includes('-h') || rest.includes('--help')) {
      say(command.usage);
      return 0;
    }
    const code = await command.run(rest, process.cwd());
    return typeof code === 'number' ? code : 0;
  } catch (error) {
    return reportError(error);
  }
}
