// A small fake team for end-to-end tests: one bare repo plays the part of
// GitHub ("the remote"), and three clones play three teammates, each with
// their own git email. Arjun's clone uses autocrlf=true, like a default
// Windows install, so line-ending bugs show up even when tests run on Linux.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { News } from '../../src/core/news.js';
import { gitIn, makeRepo, makeTempDir, removeDir, setIdentity, type Person } from './sandbox.js';

export const PEOPLE = {
  leader: { name: 'Shaurya', email: 'shaurya@example.com' },
  riya: { name: 'Riya', email: 'riya@example.com' },
  arjun: { name: 'Arjun', email: 'arjun@example.com' },
} satisfies Record<string, Person>;

export interface World {
  /** The temp folder holding everything. */
  dir: string;
  /** Path of the bare "GitHub" repo. */
  remote: string;
  leader: string;
  riya: string;
  arjun: string;
  cleanup(): Promise<void>;
}

export async function createWorld(): Promise<World> {
  const dir = await makeTempDir();
  const remote = path.join(dir, 'remote.git');
  await gitIn(dir, 'init', '-q', '--bare', '-b', 'main', remote);

  // The leader starts the project and pushes the first commit.
  const leader = await makeRepo(path.join(dir, 'leader'), PEOPLE.leader, { firstCommit: true });
  await gitIn(leader, 'remote', 'add', 'origin', remote);
  await gitIn(leader, 'push', '-q', '-u', 'origin', 'main');

  const riya = await cloneAs(dir, remote, 'riya', PEOPLE.riya);
  const arjun = await cloneAs(dir, remote, 'arjun', PEOPLE.arjun);
  await gitIn(arjun, 'config', 'core.autocrlf', 'true');

  return { dir, remote, leader, riya, arjun, cleanup: () => removeDir(dir) };
}

async function cloneAs(dir: string, remote: string, folder: string, person: Person) {
  const clone = path.join(dir, folder);
  await gitIn(dir, 'clone', '-q', remote, clone);
  await setIdentity(clone, person);
  return clone;
}

/**
 * The automatic check for news runs at most once in a while. Tests don't
 * wait for that: they move the last check back.
 */
export async function lastCheckLongAgo(clone: string): Promise<void> {
  const file = path.join(clone, '.git', 'stayonlane', 'news.json');
  const news = JSON.parse(await readFile(file, 'utf8')) as News;
  news.checkedAt = '2020-01-01T00:00:00.000Z';
  await writeFile(file, JSON.stringify(news));
}
