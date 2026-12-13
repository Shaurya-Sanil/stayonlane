// `stayonlane sync`: catch up with the team (docs/SPEC.md section 6.1).
// Downloads everything, moves your main forward (only ever a fast-forward,
// never a rebase), shares team changes you made offline, and sums up what
// changed in at most 10 lines. The summary is saved for `brief`.

import { loadBoard, type Board } from '../board.js';
import {
  capLines,
  changedSections,
  describeRoundChanges,
  describeTaskChanges,
} from '../changes.js';
import { firstLine, git, gitValue, readBlobs } from '../git.js';
import { gitEmail } from '../identity.js';
import { CONTRACTS_DIR, RULES_FILE, TEAM_DIR, TEAM_FILE } from '../paths.js';
import { isAncestor, listRefs, remoteUrl, workingTree, type Repo } from '../repo.js';
import { writeState } from '../state.js';
import { openPullRequestBranch, pushCommit } from '../team-commit.js';
import { loadTeam, parseTeamConfig, type Member, type Settings } from '../team.js';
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

export async function syncRepo(repo: Repo): Promise<SyncResult> {
  const team = await loadTeam(workingTree(repo));
  const { settings } = team.config;
  await requireNothingUnfinished(repo, `${settings.command} sync`);
  const email = await gitEmail(repo);
  const me = email === null ? null : (team.members.find((m) => m.emails.includes(email)) ?? null);
  const before = await loadBoard(repo, settings);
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
  const fetched = await fetchEverything(repo, settings.remote);
  if (!fetched.ok) {
    return { settings, offlineReason: fetched.reason, ...nothing };
  }

  const main = await updateMain(repo, settings, url);
  const after = await loadBoard(repo, settings);
  const changedFiles = await mainFileChanges(repo, before.mainRev, after.mainRev);
  const changes = capLines(
    [
      ...(await describeFileChanges(repo, changedFiles, before.mainRev, after.mainRev)),
      ...describeRoundChanges(before, after, me, team),
      ...describeTaskChanges(before, after, me, team),
    ],
    `${settings.command} status`,
  );
  await writeState(repo, { lastSyncChanges: changes });
  return {
    settings,
    offlineReason: null,
    main,
    changes,
    taskHints: hintsForYourTask(repo, me, before, after, changedFiles),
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

// ---------------------------------------------------------------------------
// What changed

interface FileChange {
  status: string;
  path: string;
}

/** Files under .team/ that changed on main between two commits. */
async function mainFileChanges(
  repo: Repo,
  oldRev: string | null,
  newRev: string | null,
): Promise<FileChange[]> {
  if (oldRev === null || newRev === null || oldRev === newRev) {
    return [];
  }
  const { stdout } = await git(repo.root, [
    'diff',
    '--name-status',
    '--no-renames',
    '-z',
    oldRev,
    newRev,
    '--',
    `${TEAM_DIR}/`,
  ]);
  // -z output is "status NUL path NUL status NUL path NUL ...".
  const fields = stdout.split('\0').filter((field) => field !== '');
  const changes: FileChange[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    changes.push({ status: fields[i] ?? '', path: fields[i + 1] ?? '' });
  }
  return changes;
}

/** Lines about the shared files: rules, contracts, lanes, members, project docs. */
async function describeFileChanges(
  repo: Repo,
  files: FileChange[],
  oldRev: string | null,
  newRev: string | null,
): Promise<string[]> {
  if (files.length === 0 || oldRev === null || newRev === null) {
    return [];
  }
  const specs = [RULES_FILE, TEAM_FILE].flatMap((file) => [
    `${oldRev}:${file}`,
    `${newRev}:${file}`,
  ]);
  const blobs = await readBlobs(repo.root, specs);
  const text = (rev: string, file: string) => blobs.get(`${rev}:${file}`) ?? '';

  const lines: string[] = [];
  for (const { status, path } of files) {
    const name = path.slice(`${TEAM_DIR}/`.length);
    if (path === RULES_FILE) {
      const sections = changedSections(text(oldRev, path), text(newRev, path));
      lines.push(sections.length > 0 ? `RULES.md (${sections.join(', ')})` : 'RULES.md');
    } else if (path === TEAM_FILE) {
      lines.push(...describeTeamFile(text(oldRev, path), text(newRev, path)));
    } else if (path.startsWith(`${CONTRACTS_DIR}/`) && path.endsWith('.md')) {
      const contract = path.slice(`${CONTRACTS_DIR}/`.length, -'.md'.length);
      lines.push(
        status === 'A'
          ? `new contract ${contract}`
          : status === 'D'
            ? `contract ${contract} removed`
            : `contract ${contract} changed`,
      );
    } else if (name.startsWith('members/') && status === 'A') {
      lines.push(`new member ${name.slice('members/'.length).replace(/\.yml$/, '')}`);
    } else if (name === 'PROJECT.md' || name === 'ARCHITECTURE.md') {
      lines.push(`${name} changed`);
    }
    // Task files are described from the board instead.
  }
  return lines;
}

/** New, removed or changed lanes; anything else in team.yml is "team settings". */
function describeTeamFile(oldText: string, newText: string): string[] {
  try {
    const before = parseTeamConfig(oldText);
    const after = parseTeamConfig(newText);
    const oldLanes = new Map(before.lanes.map((lane) => [lane.id, JSON.stringify(lane)]));
    const lines: string[] = [];
    for (const lane of after.lanes) {
      const old = oldLanes.get(lane.id);
      if (old === undefined) {
        lines.push(`new lane ${lane.id}`);
      } else if (old !== JSON.stringify(lane)) {
        lines.push(`lane ${lane.id} changed`);
      }
    }
    const newIds = new Set(after.lanes.map((lane) => lane.id));
    lines.push(
      ...[...oldLanes.keys()].filter((id) => !newIds.has(id)).map((id) => `lane ${id} removed`),
    );
    // Everything but the lanes (those were described above).
    const rest = (config: typeof before) => JSON.stringify({ ...config, lanes: [] });
    if (rest(before) !== rest(after)) {
      lines.push('team settings changed (team.yml)');
    }
    return lines;
  } catch {
    return ['team.yml changed'];
  }
}

/** On your task branch: did main just get something your task depends on? */
function hintsForYourTask(
  repo: Repo,
  me: Member | null,
  before: Board,
  after: Board,
  files: FileChange[],
): string[] {
  const current = after.tasks.find(
    (entry) => entry.branch !== null && entry.branch === repo.branch && entry.task.owner === me?.id,
  );
  if (!current) {
    return [];
  }
  const stateBefore = (id: string) => before.tasks.find((entry) => entry.task.id === id)?.state;
  const hints: string[] = [];
  for (const id of current.task.dependsOn) {
    const dependency = after.tasks.find((entry) => entry.task.id === id);
    if (dependency?.state === 'done' && stateBefore(id) !== 'done') {
      hints.push(
        `${id} ${dependency.task.title} is done on main, and ${current.task.id} depends on it.`,
      );
    }
  }
  for (const contract of current.task.contracts) {
    if (files.some((file) => file.path === `${CONTRACTS_DIR}/${contract}.md`)) {
      hints.push(`contract ${contract} changed on main, and ${current.task.id} uses it.`);
    }
  }
  return hints;
}
