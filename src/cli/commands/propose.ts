// stayonlane propose "<idea>" [--lane <lane>] [--details "<text>"]
//
// The old name of `request "<what>"`. It still works, because the AGENTS.md of
// a team that set up an earlier version tells their AI to run it.

import { parseArgs } from 'node:util';
import { propose } from '../../core/ops/inbox.js';
import { openRepo } from '../../core/repo.js';
import { parseOrExplain, requireArg } from '../args.js';
import { reportSent } from './request.js';

export const usage = `Usage: stayonlane propose "<idea>" [--lane <lane>] [--details "<more>"]

The old name of: stayonlane request "<what>"`;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values, positionals } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: { lane: { type: 'string' }, details: { type: 'string' } },
      allowPositionals: true,
      strict: true,
    }),
  );
  // Without quotes, the idea arrives as several words: join them back.
  const title = requireArg(positionals.join(' ') || undefined, 'the idea, in quotes', usage);
  const repo = await openRepo(cwd);
  reportSent(
    await propose(repo, {
      title,
      ...(values.lane !== undefined && { lane: values.lane }),
      ...(values.details !== undefined && { details: values.details }),
    }),
  );
}
