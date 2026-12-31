// The board overlay (docs/SPEC.md section 5.3), tested on one small repo
// that has every situation at once: planned tasks, claims on local and
// fetched branches, a finished task waiting for review, a merged one, and
// two people on the same task.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadBoard } from '../src/core/board.js';
import { openRepo } from '../src/core/repo.js';
import { DEFAULT_SETTINGS } from '../src/core/team.js';
import { serializeTask, type TaskStatus } from '../src/core/tasks.js';
import { gitIn, makeRepo, makeTempDir, removeDir, writeRepoFile } from './helpers/sandbox.js';
import { PEOPLE } from './helpers/team-world.js';

let dir: string;
let repoDir: string;

function taskText(id: string, title: string, status: TaskStatus, owner?: string): string {
  return serializeTask({
    id,
    title,
    lane: 'auth',
    status,
    dependsOn: [],
    contracts: [],
    body: 'Goal: something.',
    ...(owner !== undefined && { owner }),
  });
}

/**
 * Commits file changes on a new branch made from main (null = delete).
 * With `fetched`, the branch then exists only as a remote branch, as if
 * a teammate pushed it and we fetched.
 */
async function commitOnBranch(
  branch: string,
  files: Record<string, string | null>,
  fetched = false,
): Promise<void> {
  const g = (...args: string[]) => gitIn(repoDir, ...args);
  await g('switch', '-q', '-c', branch, 'main');
  for (const [file, content] of Object.entries(files)) {
    if (content === null) {
      await g('rm', '-q', file);
    } else {
      await writeRepoFile(repoDir, file, content);
      await g('add', file);
    }
  }
  await g('commit', '-q', '-m', `work on ${branch}`);
  await g('switch', '-q', 'main');
  if (fetched) {
    await g('update-ref', `refs/remotes/origin/${branch}`, branch);
    await g('branch', '-q', '-D', branch);
  }
}

beforeAll(async () => {
  dir = await makeTempDir();
  repoDir = await makeRepo(path.join(dir, 'repo'), PEOPLE.leader, { firstCommit: true });

  // Main has the plan.
  const plan: Record<string, string> = {
    '.team/tasks/T-001-login.md': taskText('T-001', 'Login', 'todo', 'riya'),
    '.team/tasks/T-002-navbar.md': taskText('T-002', 'Navbar', 'todo', 'arjun'),
    '.team/tasks/T-003-footer.md': taskText('T-003', 'Footer', 'todo'),
    '.team/tasks/T-005-search.md': taskText('T-005', 'Search', 'todo', 'riya'),
    '.team/archive/T-004-signup.md': taskText('T-004', 'Signup', 'done', 'riya'),
  };
  for (const [file, content] of Object.entries(plan)) {
    await writeRepoFile(repoDir, file, content);
  }
  await gitIn(repoDir, 'add', '.team');
  await gitIn(repoDir, 'commit', '-q', '-m', 'plan');

  // T-001 and T-003: Riya started both on her own (local) branch. It also has
  // copies of everyone else's tasks, which say nothing about them.
  await commitOnBranch('lanes/riya', {
    '.team/tasks/T-001-login.md': taskText('T-001', 'Login', 'in-progress', 'riya'),
    '.team/tasks/T-003-footer.md': taskText('T-003', 'Footer', 'in-progress', 'riya'),
    // T-004: merged long ago, but her branch hasn't caught up.
    '.team/tasks/T-004-signup.md': taskText('T-004', 'Signup', 'in-progress', 'riya'),
  });
  // T-002: Arjun finished it: `done` moved the file to archive/ on his branch.
  // He started T-003 too, a moment before Riya.
  await commitOnBranch(
    'lanes/arjun',
    {
      '.team/tasks/T-002-navbar.md': null,
      '.team/archive/T-002-navbar.md': taskText('T-002', 'Navbar', 'done', 'arjun'),
      '.team/tasks/T-003-footer.md': taskText('T-003', 'Footer', 'in-progress', 'arjun'),
    },
    true,
  );
  // Before 0.3.0 each task had a branch of its own.
  await commitOnBranch('lanes/T-005-search', { 'search.ts': 'x\n' }, true);
  // A protected-main team change branch is nobody's.
  await commitOnBranch('team/add-member-meera', { 'notes.txt': 'x\n' }, true);
});

afterAll(async () => {
  await removeDir(dir);
});

describe('loadBoard', () => {
  it("overlays each person's branch on main", async () => {
    const board = await loadBoard(await openRepo(repoDir), DEFAULT_SETTINGS);
    const summary = board.tasks.map((entry) => [
      entry.task.id,
      entry.state,
      entry.task.owner ?? null,
      entry.branch,
    ]);

    expect(summary).toEqual([
      ['T-001', 'in-progress', 'riya', 'lanes/riya'],
      ['T-002', 'in-review', 'arjun', 'lanes/arjun'],
      ['T-003', 'in-progress', 'riya', 'lanes/riya'],
      // Archived on main always means done...
      ['T-004', 'done', 'riya', null],
      // ...and without a branch, main's copy is the state.
      ['T-005', 'todo', 'riya', null],
    ]);
    // ...but two people on one task is worth a warning.
    expect(board.warnings).toEqual([
      'T-003: riya and arjun both started it. Agree who does it.',
      'T-005 has work on origin/lanes/T-005-search, from an older stayonlane. Fix: start T-005, then: git merge origin/lanes/T-005-search',
    ]);
    expect(board.tasks[0]?.onMain?.status).toBe('todo');
  });

  it("reports when teammates' data was last fetched", async () => {
    const repo = await openRepo(repoDir);
    expect((await loadBoard(repo, DEFAULT_SETTINGS)).fetchedAt).toBeNull();

    await writeFile(path.join(repo.commonDir, 'FETCH_HEAD'), '');
    expect((await loadBoard(repo, DEFAULT_SETTINGS)).fetchedAt).toBeInstanceOf(Date);
  });
});
