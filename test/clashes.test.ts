// Two people changing the same file at the same time (docs/SPEC.md section
// 12.2): found from their unmerged tasks' commits, and first in Needs attention.

import { describe, expect, it } from 'vitest';
import type { Board } from '../src/core/board.js';
import { clashesOf } from '../src/core/clashes.js';
import type { Team } from '../src/core/team.js';
import { attention } from '../src/web/lib/attention.js';
import { NOW, campusEats, task } from './helpers/campus-eats.js';

const team = { config: { shared: ['package.json'], lanes: [] }, members: [] } as unknown as Team;

function boardOf(...tasks: [id: string, owner: string, state: string][]): Board {
  return {
    tasks: tasks.map(([id, owner, state]) => ({ task: { id, owner }, state })),
  } as unknown as Board;
}

function commit(subject: string, ...paths: string[]) {
  return { subject, files: paths.map((path) => ({ path, added: 1, deleted: 0 })) };
}

describe('clashesOf', () => {
  const commits = [
    commit('T-002: menu', 'src/api.ts', 'package.json', '.team/tasks/T-002.md'),
    commit('T-010: orders', 'src/api.ts', 'package.json', '.team/tasks/T-002.md'),
  ];

  it("finds a file two people's unmerged tasks both change, without shared or .team files", () => {
    const board = boardOf(['T-002', 'riya', 'in-progress'], ['T-010', 'arjun', 'in-review']);
    expect(clashesOf(commits, team, board)).toEqual([
      { file: 'src/api.ts', tasks: ['T-002', 'T-010'] },
    ]);
  });

  it('says nothing for one person, or once a task is merged', () => {
    const same = boardOf(['T-002', 'riya', 'in-progress'], ['T-010', 'riya', 'in-progress']);
    const merged = boardOf(['T-002', 'riya', 'done'], ['T-010', 'arjun', 'in-progress']);
    expect(clashesOf(commits, team, same)).toEqual([]);
    expect(clashesOf(commits, team, merged)).toEqual([]);
  });
});

describe('a clash in Needs attention', () => {
  it('comes first, names both people, and opens a task', () => {
    const snapshot = campusEats([
      task('T-002', { owner: 'riya', state: 'in-progress' }),
      task('T-010', { owner: 'arjun', state: 'in-progress' }),
    ]);
    const owned = snapshot.tasks.filter((task) => task.owner !== null && task.state !== 'done');
    const a = owned[0];
    const b = owned.find((task) => task.owner !== a?.owner);
    if (!snapshot.report || !a || !b) {
      throw new Error('the fixture needs two owners with open tasks');
    }
    snapshot.report.clashes = [{ file: 'src/api.ts', tasks: [a.id, b.id] }];
    const [first] = attention(snapshot, NOW);
    expect(first?.kind).toBe('clash');
    expect(first?.text).toBe(`${a.id} and ${b.id} both change \`src/api.ts\`.`);
    expect(first?.who).toContain('should agree who changes it before either one merges.');
    expect(first?.action).toMatchObject({ kind: 'open-task', taskId: a.id });
  });
});
