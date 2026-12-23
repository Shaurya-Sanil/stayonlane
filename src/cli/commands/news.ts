// stayonlane news [--hook <tool>]
//
// Two readers: a person (or an AI) who types it, and the AI tools' hooks,
// which run it by themselves (docs/SPEC.md section 17.2). A hook runs after
// every edit, so everything heavy here is loaded with import() only when a
// check is really due. Most runs end after reading one small file.

import { parseArgs } from 'node:util';
import { UsageError } from '../../core/errors.js';
import { TERMINAL, changeNews, markRead, unreadBy } from '../../core/news.js';
import { parseOrExplain } from '../args.js';
import { say } from '../output.js';

export const usage = `Usage: stayonlane news

What your teammates did since you last heard: tasks started, in review and
done, new tasks and requests, changed rules and contracts, and a warning when
you and a teammate changed the same file. It downloads your team's work first,
and changes nothing: not your files, not your branches (sync does that).
You rarely need it: the board checks by itself, and so do Claude Code, Codex
and Antigravity after join has set them up (they run: news --hook <tool>).`;

/** Typing it twice in a row needs only one download. */
const TYPED_MAX_AGE_MS = 5_000;
const TYPED_FETCH_WAIT_MS = 30_000;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values } = parseOrExplain(usage, () =>
    parseArgs({ args, options: { hook: { type: 'string' } }, strict: true }),
  );
  if (values.hook !== undefined) {
    const { isHookTool, runHook } = await import('../news-hook.js');
    if (!isHookTool(values.hook)) {
      throw new UsageError(
        `--hook doesn't know "${values.hook}".`,
        'use claude, codex or antigravity',
      );
    }
    await runHook(values.hook, cwd);
    return;
  }

  const [{ openRepo }, { checkForNews }, { capLines }] = await Promise.all([
    import('../../core/repo.js'),
    import('../../core/ops/news.js'),
    import('../../core/changes.js'),
  ]);
  const repo = await openRepo(cwd);
  const news = await checkForNews(repo, {
    maxAgeMs: TYPED_MAX_AGE_MS,
    fetchWaitMs: TYPED_FETCH_WAIT_MS,
    lockWaitMs: 15_000,
    tryOffline: true,
  });
  const lines = unreadBy(news, TERMINAL).map((entry) => entry.text);
  await changeNews(repo.commonDir, 2_000, (latest) => markRead(latest, TERMINAL, new Date()));
  if (lines.length === 0) {
    say('Nothing new from your team.');
  } else {
    say('News from your team:');
    capLines(lines, 'see the board').forEach((line) => say(`  ${line}`));
  }
  if (news.offlineUntil !== null) {
    say("(Couldn't download: this is what was already on this computer.)");
  }
}
