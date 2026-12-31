// What `invite` and `plan apply` show the leader: a message for each person
// who hasn't joined yet (docs/SPEC.md section 18.4). Read-only and offline:
// it reads the newest main this clone has, without downloading.

import { buildInvite, personInvites, type Invite, type PersonInvite } from '../invite.js';
import { ARCHIVE_DIR, TASKS_DIR } from '../paths.js';
import { preload, remoteUrl, workingTree, type Repo } from '../repo.js';
import { readMainTasks } from '../todo.js';
import { loadFreshTeam } from './shared.js';

export interface Invites {
  invite: Invite;
  /** Everyone who hasn't joined, in team order: empty when everyone has. */
  people: PersonInvite[];
  /** None of them has a task yet, and no task is free to take: they'd join to nothing. */
  nothingToDo: boolean;
  command: string;
}

export async function loadInvites(repo: Repo): Promise<Invites> {
  const { team, base } = await loadFreshTeam(repo, 'none');
  const { settings } = team.config;
  const input = {
    project: team.config.project,
    remoteUrl: await remoteUrl(repo, settings.remote),
    mainBranch: settings.mainBranch,
  };
  const people = personInvites(input, team);
  const tasks = await readMainTasks(
    base === null ? workingTree(repo) : await preload(repo, base, [TASKS_DIR, ARCHIVE_DIR]),
  );
  const invited = new Set(people.map((person) => person.id));
  const nothingToDo = !tasks.open.some(
    (task) => task.owner === undefined || invited.has(task.owner),
  );
  return { invite: buildInvite(input), people, nothingToDo, command: settings.command };
}
