// The web board's logic (src/web/lib), tested without a browser: columns,
// filters, labels, and reading the page from the address bar.

import { describe, expect, it } from 'vitest';
import type { Snapshot, SnapshotTask } from '../src/core/snapshot-types.js';
import {
  NO_FILTER,
  UNASSIGNED,
  activeTasks,
  capitalize,
  count,
  countByState,
  filterTasks,
  groupByState,
  initials,
  laneColor,
  latestActivity,
  memberName,
  splitCode,
  waitingOn,
} from '../src/web/lib/board-view.js';
import { parseRoute, routeToHash } from '../src/web/lib/route.js';

function task(id: string, fields: Partial<SnapshotTask> = {}): SnapshotTask {
  return {
    id,
    title: `Task ${id}`,
    lane: 'auth',
    owner: null,
    state: 'todo',
    branch: null,
    file: `.team/tasks/${id}-x.md`,
    goal: null,
    requirements: [],
    dependsOn: [],
    contracts: [],
    lastCommitAt: null,
    lastCommitSubject: null,
    quiet: false,
    from: null,
    ...fields,
  };
}

const tasks = [
  task('T-001', { state: 'done', owner: 'riya' }),
  task('T-002', { state: 'in-progress', owner: 'arjun', lane: 'ui' }),
  task('T-003', { dependsOn: ['T-001', 'T-002'] }),
  task('T-004', { state: 'done', owner: 'riya' }),
  task('T-005', { state: 'in-review', owner: 'riya' }),
];

const snapshot = {
  lanes: [{ id: 'auth' }, { id: 'ui' }],
  members: [{ id: 'riya', name: 'Riya Sharma' }],
  tasks,
} as unknown as Snapshot;

describe('board view', () => {
  it('puts each task in its column, newest done first', () => {
    const columns = groupByState(tasks);
    const ids = (state: keyof typeof columns) => columns[state].map((t) => t.id);

    expect(ids('todo')).toEqual(['T-003']);
    expect(ids('in-progress')).toEqual(['T-002']);
    expect(ids('in-review')).toEqual(['T-005']);
    expect(ids('done')).toEqual(['T-004', 'T-001']);
  });

  it('filters by lane and person', () => {
    const ids = (filter: typeof NO_FILTER) => filterTasks(tasks, filter).map((t) => t.id);

    expect(ids(NO_FILTER)).toHaveLength(5);
    expect(ids({ lane: 'ui', person: null })).toEqual(['T-002']);
    expect(ids({ lane: null, person: 'riya' })).toEqual(['T-001', 'T-004', 'T-005']);
    expect(ids({ lane: 'auth', person: UNASSIGNED })).toEqual(['T-003']);
  });

  it('lists the dependencies that are not done yet', () => {
    expect(waitingOn(tasks[2] as SnapshotTask, tasks)).toEqual(['T-002']);
    expect(waitingOn(task('T-009', { dependsOn: ['T-404'] }), tasks)).toEqual(['T-404']);
  });

  it('makes short labels', () => {
    expect(initials('Riya Sharma')).toBe('RS');
    expect(initials('  arjun ')).toBe('A');
    expect(initials('Meera Devi Iyer')).toBe('MI');
    expect(memberName(snapshot, 'riya')).toBe('Riya Sharma');
    expect(memberName(snapshot, 'gone')).toBe('gone');
    expect(memberName(snapshot, null)).toBe('No owner yet');
    expect(count(1, 'task')).toBe('1 task');
    expect(count(3, 'member')).toBe('3 members');
    expect(capitalize('commit as "T-006: <what>"')).toBe('Commit as "T-006: <what>"');
    expect(capitalize('')).toBe('');
  });

  it('counts tasks per state and finds what someone is busy with', () => {
    expect(countByState(tasks)).toEqual({ todo: 1, 'in-progress': 1, 'in-review': 1, done: 2 });
    expect(countByState([])).toEqual({ todo: 0, 'in-progress': 0, 'in-review': 0, done: 0 });
    // Done tasks aren't "busy with"; in review still is (waiting on a merge).
    expect(activeTasks(snapshot, 'riya').map((t) => t.id)).toEqual(['T-005']);
    expect(activeTasks(snapshot, 'arjun').map((t) => t.id)).toEqual(['T-002']);
    expect(activeTasks(snapshot, 'nobody')).toEqual([]);
  });

  it("shows someone's quiet task first, else their newest commit", () => {
    const old = task('T-006', { lastCommitAt: '2026-12-01T10:00:00Z' });
    const recent = task('T-007', { lastCommitAt: '2026-12-05T10:00:00Z' });
    const quiet = task('T-008', { lastCommitAt: '2026-11-20T10:00:00Z', quiet: true });

    expect(latestActivity([old, recent])).toEqual({
      lastCommitAt: '2026-12-05T10:00:00Z',
      quiet: false,
    });
    expect(latestActivity([recent, quiet])).toMatchObject({ id: 'T-008', quiet: true });
    expect(latestActivity([task('T-009')])).toBeNull();
    expect(latestActivity([])).toBeNull();
  });

  it('splits CLI text into plain and code parts', () => {
    expect(splitCode('run `stayonlane done` now')).toEqual([
      { text: 'run ', code: false },
      { text: 'stayonlane done', code: true },
      { text: ' now', code: false },
    ]);
    expect(splitCode('`a``b`')).toEqual([
      { text: 'a', code: true },
      { text: 'b', code: true },
    ]);
    expect(splitCode('no code here')).toEqual([{ text: 'no code here', code: false }]);
    expect(splitCode('an `unclosed tick')).toEqual([{ text: 'an `unclosed tick', code: false }]);
    expect(splitCode('')).toEqual([]);
  });

  it('gives each lane a stable color from its place in team.yml', () => {
    expect(laneColor(snapshot, 'auth')).toBe(0);
    expect(laneColor(snapshot, 'ui')).toBe(1);
    expect(laneColor(snapshot, 'removed-lane')).toBe(7);
  });
});

describe('route', () => {
  it('reads the page and the open task from the address', () => {
    // Lanes is the home page.
    expect(parseRoute('')).toEqual({ page: 'lanes', taskId: null });
    expect(parseRoute('#/lanes/T-002')).toEqual({ page: 'lanes', taskId: 'T-002' });
    expect(parseRoute('#/board')).toEqual({ page: 'board', taskId: null });
    expect(parseRoute('#/board/T-012')).toEqual({ page: 'board', taskId: 'T-012' });
    expect(parseRoute('#/board/not-a-task')).toEqual({ page: 'board', taskId: null });
    expect(parseRoute('#/somewhere/else')).toEqual({ page: 'lanes', taskId: null });
    expect(parseRoute('#/work')).toEqual({ page: 'work', taskId: null });
    expect(parseRoute('#/team/T-003')).toEqual({ page: 'team', taskId: 'T-003' });
    expect(parseRoute('#/report')).toEqual({ page: 'report', taskId: null });
    expect(parseRoute('#/ideas')).toEqual({ page: 'ideas', taskId: null });
    // The hand-in report has no tab, but it has an address to share.
    expect(parseRoute('#/hand-in')).toEqual({ page: 'hand-in', taskId: null });
  });

  it('writes addresses that read back the same', () => {
    for (const route of [
      { page: 'lanes' as const, taskId: null },
      { page: 'board' as const, taskId: null },
      { page: 'board' as const, taskId: 'T-004' },
      { page: 'work' as const, taskId: null },
      { page: 'team' as const, taskId: 'T-010' },
    ]) {
      expect(parseRoute(routeToHash(route))).toEqual(route);
    }
  });
});
