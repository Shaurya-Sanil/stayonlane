// Reads where the team is in its start (docs/SPEC.md section 19), for
// `invite`, `brief` and the board. Offline: only what's on this computer.

import { git } from '../git.js';
import { ARCHIVE_DIR, PLAN_FILE, PROJECT_FILE, TASKS_DIR } from '../paths.js';
import { atCommit, preload, remoteUrl, resolveRef, workingTree, type Repo } from '../repo.js';
import { skeletonSteps, stageOf, type StartStage } from '../start-stage.js';
import type { Member, Team } from '../team.js';
import { readMainTasks, type MainTasks } from '../todo.js';
import { loadFreshTeam } from './shared.js';
import type { View } from './view.js';

export interface Start {
  stage: StartStage;
  /** The team and its tasks, on the newest main this clone knows. */
  team: Team;
  tasks: MainTasks;
  /** .team/PROJECT.md on that main, or null. */
  projectText: string | null;
  remoteUrl: string | null;
}

export async function loadStart(repo: Repo): Promise<Start> {
  const { team, base } = await loadFreshTeam(repo, 'none');
  const { remote, mainBranch } = team.config.settings;
  const [url, online, tasks, projectText] = await Promise.all([
    remoteUrl(repo, remote),
    resolveRef(repo, `refs/remotes/${remote}/${mainBranch}`),
    tasksAt(repo, base),
    atCommit(repo, base).read(PROJECT_FILE),
  ]);
  const here = stageOf(team, tasks, await foldersAt(repo, base));
  let stage = here;
  if (here.kind === 'ready' && (url === null || online !== base)) {
    // Ready on this computer. Teammates get what's online, so that has to be ready too.
    const there =
      url === null || online === null
        ? null
        : stageOf(team, await tasksAt(repo, online), await foldersAt(repo, online));
    stage = there?.kind === 'ready' ? here : { kind: 'push' };
  }
  return { stage, team, tasks, projectText, remoteUrl: url };
}

async function tasksAt(repo: Repo, rev: string | null): Promise<MainTasks> {
  return readMainTasks(
    rev === null ? workingTree(repo) : await preload(repo, rev, [TASKS_DIR, ARCHIVE_DIR]),
  );
}

/** Every folder in a commit (none when there's no commit yet). */
async function foldersAt(repo: Repo, rev: string | null): Promise<Set<string>> {
  if (rev === null) {
    return new Set();
  }
  const result = await git(repo.root, ['ls-tree', '-r', '-d', '--name-only', '-z', rev]);
  return new Set(result.stdout.split('\0').filter((folder) => folder !== ''));
}

/**
 * What `brief` tells the leader's AI while the team starts, instead of its
 * usual next step, or null once that's over: a task is done, or everyone's in.
 */
export async function leaderStart(repo: Repo, view: View, me: Member): Promise<string | null> {
  const { team, board } = view;
  if (me.role !== 'leader' || board.tasks.some((entry) => entry.state === 'done')) {
    return null;
  }
  const command = team.config.settings.command;
  if ((await workingTree(repo).read(PLAN_FILE)) !== null) {
    return `Next: the plan in ${PLAN_FILE} waits for your person's OK. Finish it (${command} plan check), then: ${command} plan review`;
  }
  if (team.config.lanes.length === 0 && board.tasks.length === 0) {
    return `Next: ask your person what they're building and who's in the group. Then: ${command} member add <id> --name "<name>" --github <user> for each, and ${command} plan --idea "<what they're building>". Nobody is invited before that.`;
  }
  if (team.members.every((member) => member.emails.length > 0)) {
    return null;
  }
  const { stage } = await loadStart(repo);
  switch (stage.kind) {
    case 'skeleton':
      return `Next: ${skeletonSteps(stage.missing, command)}`;
    case 'push':
      return `Next: run git push, so the others can get the plan and the skeleton. Then: ${command} invite`;
    default:
      return null;
  }
}
