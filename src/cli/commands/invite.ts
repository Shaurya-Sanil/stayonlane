// stayonlane invite: what to send each person so they can join.

import { parseArgs } from 'node:util';
import { loadInvites, type Invites } from '../../core/ops/invite.js';
import { openRepo } from '../../core/repo.js';
import { parseOrExplain } from '../args.js';
import { say, warn } from '../output.js';

export const usage = `Usage: stayonlane invite

Prints a message for each person who hasn't joined yet, to send them in a
chat or an email: how to get the repo, and the link to their part of the
to-do list (TODO.md), with the prompt for their AI. On GitHub it also links
the page where you give them access. Read-only: it changes nothing.`;

export async function run(args: string[], cwd: string): Promise<void> {
  parseOrExplain(usage, () => parseArgs({ args, options: {}, strict: true }));
  printInvites(await loadInvites(await openRepo(cwd)));
}

/** The invites as `invite` and `plan apply` print them. */
export function printInvites({ invite, people, nothingToDo, command }: Invites): void {
  if (people.length === 0) {
    say('Everyone has joined.');
    return;
  }
  if (invite.cloneUrl === null) {
    warn(
      "this repo isn't online yet, so your group can't get it.",
      'make an empty repo on GitHub, then: git remote add origin <its URL> && git push -u origin HEAD',
    );
  }
  if (nothingToDo) {
    warn("nobody else has a task yet, so they'd join to nothing.", `${command} plan`);
  }
  if (invite.accessUrl !== null) {
    say(`First give each of them access on GitHub ("Add people"): ${invite.accessUrl}`);
    for (const person of people) {
      const github = person.github === null ? 'no GitHub username yet' : `GitHub: ${person.github}`;
      say(`  ${person.name} (${github})`);
    }
    say();
  }
  say('Send each person their own message:');
  for (const person of people) {
    say();
    say(`--- To ${person.name} ---`);
    person.message.split('\n').forEach((line) => say(line));
    say('--- end ---');
  }
  say();
}
