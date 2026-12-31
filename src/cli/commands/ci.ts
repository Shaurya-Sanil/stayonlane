// stayonlane ci: what GitHub runs on every push (the workflow file calls it).

import { appendFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { runCi, type CiCheck } from '../../core/ops/ci.js';
import { openRepo } from '../../core/repo.js';
import { parseOrExplain } from '../args.js';
import { say } from '../output.js';

export const usage = `Usage: stayonlane ci

Run by GitHub on every push, from .github/workflows/stayonlane.yml; you don't
run it yourself. On a task branch it checks the work (lanes, team files, a
clean merge, the build) and, once you've run done, merges it into main. On
main it keeps TODO.md up to date. Exits 1 when a check fails.`;

export async function run(args: string[], cwd: string): Promise<number> {
  parseOrExplain(usage, () => parseArgs({ args, options: {}, strict: true }));
  const onGithub = process.env.GITHUB_ACTIONS === 'true';
  const branch = onGithub ? process.env.GITHUB_REF_NAME : undefined;
  const result = await runCi(await openRepo(cwd), {
    onGithub,
    ...(branch !== undefined && branch !== '' && { branch }),
  });
  if (result.buildLog !== '') {
    say(result.buildLog.trimEnd());
    say();
  }
  const lines = [...result.checks.flatMap(checkLines), result.outcome];
  lines.forEach((line) => say(line));
  // GitHub shows this file on the run's page, so people see it without opening the log.
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary !== undefined && summary !== '') {
    appendFileSync(summary, `${lines.map((line) => `${line}  `).join('\n')}\n`);
  }
  return result.failed ? 1 : 0;
}

function checkLines(check: CiCheck): string[] {
  const label = check.ok === true ? 'Passed:' : check.ok === false ? 'Failed:' : 'Skipped:';
  const lines = [`${label} ${check.text}`];
  if (check.fix !== undefined) {
    lines.push(`Fix: ${check.fix}`);
  }
  return lines;
}
