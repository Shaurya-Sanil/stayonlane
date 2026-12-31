// stayonlane brief [--json]

import { parseArgs } from 'node:util';
import { buildBrief, renderBrief } from '../../core/brief.js';
import { budgetFor } from '../../core/budgets.js';
import { findSameFiles } from '../../core/clashes.js';
import { recentNews } from '../../core/news.js';
import { pendingAsks } from '../../core/ops/asks.js';
import { leaderStart } from '../../core/ops/start-stage.js';
import { loadView, requireMe } from '../../core/ops/view.js';
import { checksPage } from '../../core/github.js';
import { openRepo, remoteUrl, type Repo } from '../../core/repo.js';
import type { Settings } from '../../core/team.js';
import { parseOrExplain } from '../args.js';
import { say, sayJson, warn } from '../output.js';

export const usage = `Usage: stayonlane brief [--json]

Prints your context in at most 500 tokens: your task, your files, the rules,
and what teammates are doing. Made for AI agents (AGENTS.md tells them to run
it), handy for people too. Read-only and offline.`;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values } = parseOrExplain(usage, () =>
    parseArgs({ args, options: { json: { type: 'boolean' } }, strict: true }),
  );
  const repo = await openRepo(cwd);
  const view = await loadView(repo);
  const me = requireMe(view);
  const now = new Date();
  const sameFiles = await findSameFiles(repo, view.team, view.board, me.id);
  const data = buildBrief({
    team: view.team,
    me,
    board: view.board,
    branch: repo.branch,
    now,
    news: recentNews(view.news, now),
    clashes: sameFiles.yours,
    othersClashes: sameFiles.others,
    inbox: view.inbox,
    checksUrl: await checksUrl(repo, view.team.config.settings),
    start: await leaderStart(repo, view, me),
    asks: await pendingAsks(repo, view.state, view.team.config.settings.command),
  });

  if (values.json) {
    sayJson({ ...data, warnings: view.board.warnings });
    return;
  }
  say(renderBrief(data, budgetFor(view.team.config.settings.budgets, 'brief')));
  view.board.warnings.forEach((warning) => warn(warning));
}

/** Only teams whose check merges by itself need the remote (one git call saved otherwise). */
async function checksUrl(repo: Repo, settings: Settings): Promise<string | null> {
  return settings.merge === 'auto'
    ? checksPage(settings, await remoteUrl(repo, settings.remote))
    : null;
}
