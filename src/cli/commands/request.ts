// stayonlane request "<what>" [--lane <lane>] [--details "<text>"]
// stayonlane request <lane> "<what>" [--details "<text>"]
//
// Asking (docs/SPEC.md section 21): whoever decides sees it on their board and
// their AI asks them; the answer comes back by itself. `propose` is the old
// name of the first form, and still works.

import { parseArgs } from 'node:util';
import { describeAsked } from '../../core/inbox.js';
import { propose, request, type InboxChange } from '../../core/ops/inbox.js';
import { openRepo } from '../../core/repo.js';
import { parseOrExplain, requireArg } from '../args.js';
import { reportTeamChange, say, sayDone, warn } from '../output.js';

export const usage = `Usage: stayonlane request "<what>" [--lane <lane>] [--details "<more>"]
       stayonlane request <lane> "<what you need>" [--details "<more>"]

Asks your team for something: a new idea, or, with a lane first, a change in
someone else's part, instead of editing it yourself. Put it in quotes, at most
80 characters; the rest goes in --details.

Whoever decides (a leader, or the lane's owner) sees it on their board, and
their AI asks them: Yes, No or Let's talk. The answer comes back to you and
your AI by itself. For your own part you don't need this: start "<what>".`;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values, positionals } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: { lane: { type: 'string' }, details: { type: 'string' } },
      allowPositionals: true,
      strict: true,
    }),
  );
  const [first, ...words] = positionals;
  const details = { ...(values.details !== undefined && { details: values.details }) };
  const repo = await openRepo(cwd);
  // One quoted sentence is an idea. With a word before it, that's the lane to ask.
  if (words.length === 0) {
    const title = requireArg(first, 'what you want, in quotes', usage);
    const lane = { ...(values.lane !== undefined && { lane: values.lane }) };
    reportSent(await propose(repo, { title, ...lane, ...details }));
    return;
  }
  const lane = requireArg(first, 'the lane to ask', usage);
  reportSent(await request(repo, { lane, title: words.join(' '), ...details }));
}

/** Who will answer, and that nobody has to pass it on. */
export function reportSent({ item, command, team, outcome, warnings }: InboxChange): void {
  const { done, next } = describeAsked(team, item);
  sayDone(done);
  reportTeamChange(outcome, command);
  warnings.forEach((warning) => warn(warning));
  say(next);
}
