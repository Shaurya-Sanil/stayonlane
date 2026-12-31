// stayonlane invite: what to send each person so they can join.

import { parseArgs } from 'node:util';
import { LanesError } from '../../core/errors.js';
import { loadInvites, type Invites } from '../../core/ops/invite.js';
import { openRepo } from '../../core/repo.js';
import { parseOrExplain } from '../args.js';
import { say } from '../output.js';

export const usage = `Usage: stayonlane invite

Prints one message for each person who hasn't joined yet, to send them in a
chat: what they're building, how it fits with the others, and the prompt for
their AI. It refuses while it's too early: the plan needs its OK and the
skeleton has to be on GitHub first, or they'd join to nothing.
Read-only: it changes nothing.`;

export async function run(args: string[], cwd: string): Promise<void> {
  parseOrExplain(usage, () => parseArgs({ args, options: {}, strict: true }));
  const invites = await loadInvites(await openRepo(cwd));
  if (invites.blocked !== null) {
    throw new LanesError(invites.blocked.message, invites.blocked.fix);
  }
  printInvites(invites);
}

/** The invites as `invite` and `plan apply` print them. */
export function printInvites({ people, withoutWork, accessUrl }: Invites): void {
  if (people.length === 0) {
    say('Everyone has joined.');
    return;
  }
  if (accessUrl !== null) {
    say(`First give each of them access on GitHub ("Add people"): ${accessUrl}`);
    for (const person of people) {
      say(
        `  ${person.name} (${person.github === null ? 'no GitHub username yet' : `GitHub: ${person.github}`})`,
      );
    }
    say();
  }
  say('Send each person their own message, exactly as it is:');
  for (const person of people) {
    say();
    say(`--- To ${person.name} ---`);
    person.message.split('\n').forEach((line) => say(line));
    say('--- end ---');
  }
  say();
  if (withoutWork.length > 0) {
    say(`Not yet: ${withoutWork.join(', ')} (no work for them so far).`);
  }
}
