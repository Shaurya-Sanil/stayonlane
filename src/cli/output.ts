// Everything the CLI prints goes through here, so the format stays the same
// everywhere: ASCII text, errors as "Error:" + "Fix:" (docs/SPEC.md section 7),
// and on a terminal the labels in color (./style.ts).

import { LanesError, UsageError } from '../core/errors.js';
import { isLoginReason, signInFix } from '../core/access.js';
import type { TeamChangeOutcome } from '../core/team-commit.js';
import { paint, success } from './style.js';

/** Prints to stdout. Labels at the start of a line ("Next:", "Fix:") get color. */
export function say(line = ''): void {
  process.stdout.write(`${paint(line, process.stdout)}\n`);
}

/** Prints a value as JSON for scripts and AIs: never colored, whatever the terminal. */
export function sayJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/** Prints a line that says something worked, in green on a terminal. */
export function sayDone(line: string): void {
  process.stdout.write(`${success(line, process.stdout)}\n`);
}

/** Errors and warnings go to stderr, so they never mix with --json output. */
function sayProblem(text: string): void {
  process.stderr.write(`${paint(text, process.stderr)}\n`);
}

export function warn(message: string, fix?: string | null): void {
  sayProblem(`Warning: ${message}${fix ? `\nFix: ${fix}` : ''}`);
}

/** Prints an error without stopping, for commands that report several (check). */
export function problem(message: string, fix: string | null): void {
  sayProblem(`Error: ${message}${fix ? `\nFix: ${fix}` : ''}`);
}

/** Prints any error and returns the exit code to use. */
export function reportError(error: unknown): number {
  if (error instanceof LanesError) {
    sayProblem(`Error: ${error.message}\nFix: ${error.fix}`);
    if (process.env.STAYONLANE_DEBUG && error.stack) {
      process.stderr.write(`${error.stack}\n`);
    }
    return error instanceof UsageError ? 2 : 1;
  }
  // A bug on our side. Say so honestly, and show details only when asked.
  const message = error instanceof Error ? error.message : String(error);
  sayProblem(
    `Error: something unexpected went wrong: ${message}\n` +
      'Fix: run it again with STAYONLANE_DEBUG=1 set, and report the output as a bug',
  );
  if (process.env.STAYONLANE_DEBUG && error instanceof Error && error.stack) {
    process.stderr.write(`${error.stack}\n`);
  }
  return 1;
}

/** Tells the user where a team change ended up (docs/SPEC.md section 5.2). */
export function reportTeamChange(outcome: TeamChangeOutcome, command: string): void {
  switch (outcome.kind) {
    case 'pushed':
      sayDone('Shared with the team (pushed to main).');
      break;
    case 'saved-locally':
      warn(
        `saved on this computer only: ${outcome.reason}.`,
        outcome.reason === 'no remote'
          ? `git remote add origin <your GitHub repo URL>, then: ${command} sync`
          : isLoginReason(outcome.reason)
            ? `${signInFix()}. Then: ${command} sync`
            : `${command} sync   (shares it once the remote is reachable)`,
      );
      break;
    case 'pull-request':
      say(`Main is protected, so this change is on branch ${outcome.branch}.`);
      say(
        outcome.url
          ? `Next: open a pull request to share it: ${outcome.url}`
          : `Next: open a pull request from ${outcome.branch} into main to share it.`,
      );
      break;
    case 'no-change':
      say('Nothing to change: it was already like that.');
      break;
  }
}
