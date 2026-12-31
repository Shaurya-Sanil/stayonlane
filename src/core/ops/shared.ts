// Helpers shared by the operations (init, task new, join, ...).

import { findMarkedFiles, generateFiles } from '../generate.js';
import { LanesError } from '../errors.js';
import { fetchRefs } from '../download.js';
import { remoteProblem } from '../access.js';
import { gitValue } from '../git.js';
import { gitEmail, missingEmailError, resolveMe } from '../identity.js';
import { TEAM_FILE } from '../paths.js';
import { atCommit, listRefs, remoteUrl, workingTree, type Repo } from '../repo.js';
import { chooseBase, fetchMain, type ChangeSet, type MainTarget } from '../team-commit.js';
import {
  DEFAULT_SETTINGS,
  leaders,
  loadTeam,
  parseTeamConfig,
  type Member,
  type Settings,
  type Team,
} from '../team.js';

/** Recomputes the generated files (AGENTS.md, pointers...) inside a team change. */
export async function regenerate(repo: Repo, files: ChangeSet): Promise<void> {
  const team = await loadTeam(files);
  const marked = files.baseRev === null ? [] : await findMarkedFiles(repo, files.baseRev);
  for (const [file, content] of await generateFiles(team, files, marked)) {
    if (content === null) {
      files.remove(file);
    } else {
      files.write(file, content);
    }
  }
}

export function mainTarget(settings: Settings): MainTarget {
  return { remote: settings.remote, branch: settings.mainBranch };
}

/** The team and the person running the command, read from the working copy. */
export async function loadTeamAndMe(repo: Repo): Promise<{ team: Team; me: Member }> {
  const team = await loadTeam(workingTree(repo));
  const me = resolveMe(team, await gitEmail(repo));
  return { team, me };
}

/** Throws unless `me` is a leader, naming who to ask instead. */
export function requireLeader(team: Team, me: Member, action: string): void {
  if (me.role === 'leader') {
    return;
  }
  const names = leaders(team).map((leader) => leader.name);
  throw new LanesError(
    `only team leaders can ${action}.`,
    names.length > 0
      ? `ask ${names.join(' or ')} to do it`
      : 'set "role: leader" in your file in .team/members/ if you lead this team',
  );
}

/** The user's git email, or a friendly error if git doesn't have one. */
export async function requireEmail(repo: Repo): Promise<string> {
  const email = await gitEmail(repo);
  if (email === null) {
    throw missingEmailError();
  }
  return email;
}

/**
 * Guesses the team's main branch: what the remote calls its default branch,
 * else a local "main" or "master", else the current branch.
 */
export async function detectMainBranch(repo: Repo, remote: string): Promise<string> {
  // After a clone, origin/HEAD points at the remote's default branch.
  const target = await gitValue(
    repo.root,
    ['symbolic-ref', '--quiet', '--short', `refs/remotes/${remote}/HEAD`],
    { allowFailure: true },
  );
  if (target.startsWith(`${remote}/`)) {
    return target.slice(remote.length + 1);
  }
  const local = await listRefs(repo, ['refs/heads/main', 'refs/heads/master']);
  for (const name of ['main', 'master']) {
    if (local.some((ref) => ref.name === `refs/heads/${name}`)) {
      return name;
    }
  }
  return repo.branch ?? 'main';
}

/** The team as main has it right now, plus where that came from. */
export interface FreshTeam {
  team: Team;
  /** The commit it was read from (the remote's main, or the local one when offline). */
  base: string | null;
  /** Why we couldn't download the latest main, or null if we could. */
  offlineReason: string | null;
}

/**
 * Downloads the latest main and reads the team from it. A teammate's clone is
 * often older than their member file (the leader added them after they
 * cloned), so `join` reads this instead of the files on disk. Offline, it
 * falls back to the local main.
 *
 * `fetch: 'all'` also downloads every teammate's task branch, so claims are
 * up to date (`start` needs that). `fetch: 'none'` downloads nothing and reads
 * the newer of your main and the last fetched one, for quick offline checks.
 */
export async function loadFreshTeam(
  repo: Repo,
  fetch: 'main' | 'all' | 'none' = 'main',
): Promise<FreshTeam> {
  const target = await guessMainTarget(repo);
  let offlineReason: string | null = fetch === 'none' ? 'not fetched' : 'no remote';
  if (fetch !== 'none' && (await remoteUrl(repo, target.remote)) !== null) {
    const fetched =
      fetch === 'all' ? await fetchEverything(repo, target.remote) : await fetchMain(repo, target);
    offlineReason = fetched.ok ? null : fetched.reason;
  }
  const base = await chooseBase(repo, target);
  return { team: await loadTeam(atCommit(repo, base)), base, offlineReason };
}

/**
 * Downloads all branches from the remote. --prune forgets remote branches
 * that were deleted (say, after a PR merged), so they stop counting as
 * claims. It never touches your own local branches.
 */
export async function fetchEverything(
  repo: Repo,
  remote: string,
): Promise<{ ok: boolean; reason: string }> {
  const result = await fetchRefs(repo, ['--prune', remote]);
  return result.code === 0
    ? { ok: true, reason: '' }
    : { ok: false, reason: `couldn't reach ${remote} (${remoteProblem(result.stderr)})` };
}

/** Where main lives: from team.yml on disk if there is one, else a good guess. */
async function guessMainTarget(repo: Repo): Promise<MainTarget> {
  const text = await workingTree(repo).read(TEAM_FILE);
  if (text !== null) {
    return mainTarget(parseTeamConfig(text).settings);
  }
  const remote = DEFAULT_SETTINGS.remote;
  return { remote, branch: await detectMainBranch(repo, remote) };
}
