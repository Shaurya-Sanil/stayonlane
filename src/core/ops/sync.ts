// `stayonlane sync`: catch up with the team (docs/SPEC.md section 6.1).
// Downloads everything, moves your main forward (only ever a fast-forward,
// never a rebase), shares team changes you made offline, and says what's new
// since you last heard, in at most 10 lines (the team news, section 17).

import { loadBoard } from '../board.js';
import { capLines } from '../changes.js';
import { firstLine, git, gitValue } from '../git.js';
import { TERMINAL, changeNews, markRead, readNews, unreadBy } from '../news.js';
import { ARCHIVE_DIR, CONTRACTS_DIR, TEAM_DIR } from '../paths.js';
import { isAncestor, listRefs, remoteUrl, workingTree, type Repo } from '../repo.js';
import { openPullRequestBranch, pushCommit } from '../team-commit.js';
import { loadTeam, type Settings } from '../team.js';
import { recordChanges } from './news.js';
import { fetchEverything, mainTarget } from './shared.js';
import {
  compareWithMain,
  isTaskBranch,
  requireNothingUnfinished,
  type MainCheck,
} from '../git-help.js';

export type MainUpdate =
  | { kind: 'up-to-date' }
  | { kind: 'fast-forwarded'; commits: number }
  | { kind: 'pushed'; commits: number }
  | { kind: 'pull-request'; branch: string; url: string | null }
  /** Main couldn't be updated; `fix` says how to sort it out. */
  | { kind: 'stuck'; reason: string; fix: string };

export interface SyncResult {
  settings: Settings;
  /** Why we couldn't download, or null if we could. */
  offlineReason: string | null;
  main: MainUpdate;
  /** What changed, at most 10 lines. */
  changes: string[];
  /** On your task branch: things on main that your task depends on. */
  taskHints: string[];
  /** On your task branch: how it stands against main (null elsewhere). */
  yourBranch: MainCheck | null;
}

/** How long `sync` waits when an automatic check is running at the same moment. */
const LOCK_WAIT_MS = 15_000;

export async function syncRepo(repo: Repo): Promise<SyncResult> {
  const team = await loadTeam(workingTree(repo));
  const { settings } = team.config;
  await requireNothingUnfinished(repo, `${settings.command} sync`);
  const nothing = {
    main: { kind: 'up-to-date' } as const,
    changes: [],
    taskHints: [],
    yourBranch: null,
  };

  const url = await remoteUrl(repo, settings.remote);
  if (url === null) {
    return { settings, offlineReason: 'no remote', ...nothing };
  }
  if ((await readNews(repo.commonDir)).seen === null) {
    // The first check in this clone: remember how things are before the
    // download, so this sync can already say what it brought.
    await changeNews(repo.commonDir, LOCK_WAIT_MS, (news) => recordChanges(repo, news));
  }
  const fetched = await fetchEverything(repo, settings.remote);
  if (!fetched.ok) {
    return { settings, offlineReason: fetched.reason, ...nothing };
  }

  const main = await updateMain(repo, settings, url);
  const changes = await changeNews(repo.commonDir, LOCK_WAIT_MS, async (news) => {
    news.offlineUntil = null;
    await recordChanges(repo, news);
    const unread = unreadBy(news, TERMINAL);
    markRead(news, TERMINAL, new Date());
    return unread.map((entry) => entry.text);
  });
  return {
    settings,
    offlineReason: null,
    main,
    changes: capLines(changes ?? [], `${settings.command} status`),
    taskHints: await hintsForYourTask(repo, settings),
    yourBranch: isTaskBranch(repo.branch) ? await compareWithMain(repo, settings) : null,
  };
}

// ---------------------------------------------------------------------------
// Main

/** Brings local main and the remote's main together, without rewriting anything. */
async function updateMain(repo: Repo, settings: Settings, url: string): Promise<MainUpdate> {
  const { remote, mainBranch: branch } = settings;
  const localRef = `refs/heads/${branch}`;
  const remoteRef = `refs/remotes/${remote}/${branch}`;
  const refs = await listRefs(repo, [localRef, remoteRef]);
  const local = refs.find((ref) => ref.name === localRef)?.oid ?? null;
  const remoteOid = refs.find((ref) => ref.name === remoteRef)?.oid ?? null;

  if (local === null || local === remoteOid) {
    return { kind: 'up-to-date' };
  }
  // Your main is ahead: team changes saved while offline. Share them now.
  if (remoteOid === null || (await isAncestor(repo, remoteOid, local))) {
    return pushPending(repo, settings, url, local, remoteOid);
  }
  // The remote is ahead: move your main forward to it.
  if (await isAncestor(repo, local, remoteOid)) {
    const commits = await countCommits(repo, local, remoteOid);
    if (repo.branch === branch) {
      // main is checked out, so update its files too.
      const result = await git(repo.root, ['merge', '--ff-only', '--quiet', remoteOid], {
        allowFailure: true,
      });
      if (result.code !== 0) {
        return {
          kind: 'stuck',
          reason: `your ${branch} couldn't be updated: ${firstLine(result.stderr)}`,
          fix: `commit your changes (or "git stash" them), then run: ${settings.command} sync`,
        };
      }
    } else {
      // The old value makes git refuse if main moved in the meantime.
      await git(repo.root, ['update-ref', localRef, remoteOid, local]);
    }
    return { kind: 'fast-forwarded', commits };
  }
  return {
    kind: 'stuck',
    reason: `your ${branch} and ${remote}/${branch} have both changed`,
    fix: `git switch ${branch} && git pull --no-rebase && git push   (a merge; nothing is rewritten)`,
  };
}

async function pushPending(
  repo: Repo,
  settings: Settings,
  url: string,
  local: string,
  remoteOid: string | null,
): Promise<MainUpdate> {
  const commits = remoteOid === null ? 1 : await countCommits(repo, remoteOid, local);
  const push = await pushCommit(repo, settings.remote, local, settings.mainBranch);
  switch (push.result) {
    case 'ok':
      return { kind: 'pushed', commits };
    case 'behind':
      return {
        kind: 'stuck',
        reason: `someone pushed to ${settings.mainBranch} at the same moment`,
        fix: `${settings.command} sync   (again)`,
      };
    case 'declined': {
      const outcome = await openPullRequestBranch(
        repo,
        mainTarget(settings),
        'pending',
        local,
        url,
      );
      return outcome.kind === 'pull-request'
        ? { kind: 'pull-request', branch: outcome.branch, url: outcome.url }
        : { kind: 'up-to-date' };
    }
    case 'offline':
      return { kind: 'stuck', reason: push.reason, fix: `${settings.command} sync   (later)` };
  }
}

async function countCommits(repo: Repo, from: string, to: string): Promise<number> {
  return Number(await gitValue(repo.root, ['rev-list', '--count', `${from}..${to}`]));
}

/**
 * On your task branch: things on main that your task depends on and your
 * branch doesn't have yet. It looks at the branch, not at what this sync
 * brought: an automatic check may have downloaded it an hour ago.
 */
async function hintsForYourTask(repo: Repo, settings: Settings): Promise<string[]> {
  if (!isTaskBranch(repo.branch)) {
    return [];
  }
  const board = await loadBoard(repo, settings);
  const current = board.tasks.find((entry) => entry.branch === repo.branch);
  const watched = current?.task.dependsOn.length || current?.task.contracts.length;
  if (!current || !watched || board.mainRev === null) {
    return [];
  }
  // Three dots: what main changed since your branch left it.
  const { stdout } = await git(
    repo.root,
    ['diff', '--name-only', '-z', `HEAD...${board.mainRev}`, '--', `${TEAM_DIR}/`],
    { allowFailure: true },
  );
  const missing = new Set(stdout.split('\0'));
  const hints: string[] = [];
  for (const id of current.task.dependsOn) {
    const dependency = board.tasks.find((entry) => entry.task.id === id);
    if (dependency?.state === 'done' && missing.has(`${ARCHIVE_DIR}/${dependency.fileName}`)) {
      hints.push(
        `${id} ${dependency.task.title} is done on main, and ${current.task.id} depends on it.`,
      );
    }
  }
  for (const contract of current.task.contracts) {
    if (missing.has(`${CONTRACTS_DIR}/${contract}.md`)) {
      hints.push(`contract ${contract} changed on main, and ${current.task.id} uses it.`);
    }
  }
  return hints;
}
