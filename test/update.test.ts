// `update`: one person's update for the group. First the pure part (what goes
// in it, and the text), on the Campus Eats team; then the real command in a
// small git world, where the time of your last update is kept between runs
// and `done` says whose task can go ahead.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Snapshot } from '../src/core/snapshot-types.js';
import { buildUpdate, renderUpdate, sinceLabel, type Update } from '../src/core/update.js';
import { campusEats, hoursAgo, NOW, task } from './helpers/campus-eats.js';
import { gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

/** Campus Eats with finish times, as the report reads them from git. */
function team(dates: { id: string; doneAt: string }[], tasks = midProject()): Snapshot {
  const snapshot = campusEats(tasks);
  if (snapshot.report === null) {
    throw new Error('the fixture always has a report');
  }
  snapshot.report.taskDates = dates.map(({ id, doneAt }) => ({ id, startedAt: null, doneAt }));
  snapshot.inbox.push({
    id: 'riya-dark-mode',
    kind: 'idea',
    from: 'riya',
    lane: null,
    title: 'Dark mode',
    details: '',
    talk: null,
    canAccept: false,
    canDecline: false,
  });
  return snapshot;
}

/** Riya finished the menu page, is on the order page, and has two more to go. */
function midProject() {
  return [
    task('T-001', { title: 'Menu API', lane: 'api', owner: 'arjun', state: 'done' }),
    task('T-002', { title: 'Menu page', owner: 'riya', state: 'done' }),
    task('T-003', { title: 'Old page', owner: 'riya', state: 'done' }),
    task('T-004', { title: 'Orders API', lane: 'api', owner: 'arjun', state: 'in-progress' }),
    task('T-005', {
      title: 'Order page',
      owner: 'riya',
      state: 'in-progress',
      dependsOn: ['T-004'],
      lastCommitAt: hoursAgo(2),
      lastCommitSubject: 'T-005: order form',
    }),
    task('T-006', { title: 'Profile page', owner: 'riya' }),
    task('T-007', { title: 'Help page', owner: 'riya' }),
    task('T-008', { title: 'Settings page', owner: 'riya' }),
    // Arjun's T-009 waited only on Riya's menu page: it can go ahead now.
    task('T-009', { title: 'Menu search', lane: 'api', owner: 'arjun', dependsOn: ['T-002'] }),
    // T-010 also waits on T-004, so it isn't ready yet.
    task('T-010', { title: 'Reviews', lane: 'api', owner: 'arjun', dependsOn: ['T-002', 'T-004'] }),
  ];
}

describe('buildUpdate', () => {
  it('covers the last 24 hours the first time', () => {
    const update = buildUpdate(
      team([
        { id: 'T-002', doneAt: hoursAgo(3) },
        { id: 'T-003', doneAt: hoursAgo(30) },
      ]),
      'riya',
      null,
      NOW,
    ) as Update;
    expect(update.firstTime).toBe(true);
    expect(update.since).toBe(hoursAgo(24));
    // T-003 was finished before the window, so it isn't news.
    expect(update.done).toEqual([{ id: 'T-002', title: 'Menu page', waitingToMerge: false }]);
    expect(update.now.map((t) => t.id)).toEqual(['T-005']);
    expect(update.next.map((t) => t.id)).toEqual(['T-006', 'T-007', 'T-008']);
    expect(update.waitingOn).toEqual([
      { id: 'T-004', title: 'Orders API', owner: 'Arjun Mehta', state: 'in-progress' },
    ]);
    expect(update.readyForOthers).toEqual([
      { id: 'T-009', title: 'Menu search', owner: 'Arjun Mehta', after: 'T-002', afterMerge: [] },
    ]);
    // Only Riya's own: Arjun's request in the fixture isn't hers.
    expect(update.asked).toEqual([{ kind: 'idea', lane: null, title: 'Dark mode' }]);
  });

  it('starts from the last update, and lists what was finished in order', () => {
    const tasks = midProject();
    tasks[2] = task('T-003', { title: 'Old page', owner: 'riya', state: 'in-review' });
    const update = buildUpdate(
      team(
        [
          { id: 'T-003', doneAt: hoursAgo(1) },
          { id: 'T-002', doneAt: hoursAgo(4) },
        ],
        tasks,
      ),
      'riya',
      new Date(hoursAgo(5)),
      NOW,
    ) as Update;
    expect(update.firstTime).toBe(false);
    expect(update.done).toEqual([
      { id: 'T-002', title: 'Menu page', waitingToMerge: false },
      { id: 'T-003', title: 'Old page', waitingToMerge: true },
    ]);
  });

  it('says a waiting task can start once yours is merged, while yours waits to merge', () => {
    const tasks = midProject();
    tasks[1] = task('T-002', { title: 'Menu page', owner: 'riya', state: 'in-review' });
    const update = buildUpdate(
      team([{ id: 'T-002', doneAt: hoursAgo(1) }], tasks),
      'riya',
      null,
      NOW,
    ) as Update;
    expect(update.readyForOthers.map((t) => t.afterMerge)).toEqual([['T-002']]);
    expect(renderUpdate(update, NOW)).toContain(
      '- Ready for others: Arjun Mehta can start T-009 Menu search once T-002 is merged.',
    );
  });

  it('counts a task finished in the same second as the last update', () => {
    // Git keeps commit times in whole seconds; the last update kept milliseconds.
    const update = buildUpdate(
      team([{ id: 'T-002', doneAt: '2026-12-06T11:00:00Z' }]),
      'riya',
      new Date('2026-12-06T11:00:00.700Z'),
      NOW,
    ) as Update;
    expect(update.done.map((t) => t.id)).toEqual(['T-002']);
  });

  it('has nothing to say for someone with no tasks, and nothing for an unknown id', () => {
    const update = buildUpdate(team([]), 'shaurya', null, NOW) as Update;
    expect(update.done).toEqual([]);
    expect(update.now).toEqual([]);
    expect(renderUpdate(update, NOW)).toBe(
      [
        'Shaurya (no lane yet), update for Campus Eats in the last 24 hours:',
        '- Nothing finished or in progress yet.',
      ].join('\n'),
    );
    expect(buildUpdate(team([]), 'nobody', null, NOW)).toBeNull();
  });
});

describe('renderUpdate', () => {
  it('writes short lines, ready to paste into the group chat', () => {
    const update = buildUpdate(
      team([{ id: 'T-002', doneAt: hoursAgo(3) }]),
      'riya',
      null,
      NOW,
    ) as Update;
    expect(renderUpdate(update, NOW)).toBe(
      [
        'Riya Sharma (web), update for Campus Eats in the last 24 hours:',
        '- Done: T-002 Menu page.',
        '- Now: T-005 Order page (last commit "T-005: order form", 2h ago).',
        '- Next: T-006 Profile page; T-007 Help page; and 1 more.',
        '- Waiting on: T-004 Orders API (Arjun Mehta, in progress).',
        '- Ready for others: Arjun Mehta can start T-009 Menu search (it waited on T-002).',
        '- Waiting for a decision: my idea "Dark mode".',
      ].join('\n'),
    );
  });
});

describe('sinceLabel', () => {
  // Local times, so the words are right in any time zone.
  const now = new Date(2026, 11, 6, 15, 0);
  const since = (at: Date) => sinceLabel({ since: at.toISOString(), firstTime: false }, now);

  it('says today, yesterday, or the day', () => {
    expect(since(new Date(2026, 11, 6, 10, 30))).toBe('since 10:30 today');
    expect(since(new Date(2026, 11, 5, 18, 5))).toBe('since yesterday 18:05');
    expect(since(new Date(2026, 11, 3, 9, 0))).toBe('since 3 Dec 2026');
    expect(sinceLabel({ since: now.toISOString(), firstTime: true }, now)).toBe(
      'in the last 24 hours',
    );
  });
});

describe('update and done, for real', () => {
  let world: World;

  /** Runs the CLI and fails with its own error output if it fails. */
  async function cli(clone: string, ...args: string[]) {
    const result = await runCli(clone, ...args);
    expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
    return result;
  }

  beforeAll(async () => {
    world = await createWorld();
    const L = world.leader;
    await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
    await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
    await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
    await cli(L, 'lane', 'add', 'api', '--paths', 'api/**', '--owner', 'riya');
    await cli(L, 'lane', 'add', 'ui', '--paths', 'ui/**', '--owner', 'arjun');
    await cli(L, 'task', 'new', 'Signup API', '--lane', 'api', '--owner', 'riya');
    await cli(
      L,
      'task',
      'new',
      'Signup page',
      '--lane',
      'ui',
      '--owner',
      'arjun',
      '--depends',
      'T-001',
    );
    await cli(world.riya, 'join', 'riya');
    await cli(world.arjun, 'join', 'arjun');
  });

  afterAll(async () => {
    await world.cleanup();
  });

  it('says what you did, keeps the time for next time, and tells whose task can go ahead', async () => {
    const R = world.riya;
    const first = await cli(R, 'update');
    expect(first.stdout).toContain('Riya (api), update for Demo in the last 24 hours:');
    expect(first.stdout).toContain('- Next: T-001 Signup API.');
    expect(first.stdout).toContain('Paste it into your group chat.');

    await cli(R, 'start', 'T-001');
    await writeRepoFile(R, 'api/signup.ts', 'export {};\n');
    await gitIn(R, 'add', '-A');
    await gitIn(R, 'commit', '-q', '-m', 'T-001: signup endpoint');
    const done = await cli(R, 'done', '--no-pr');
    expect(done.stdout).toContain(
      "Arjun's T-002 Signup page was waiting on this: it can go ahead once this is merged.",
    );
    expect(done.stdout).toContain('Share your update: ');

    // The second update starts where the first one ended.
    const second = await cli(R, 'update');
    expect(second.stdout).toMatch(/update for Demo since \d\d:\d\d today:/);
    expect(second.stdout).toContain('- Done: T-001 Signup API (waiting to merge).');
    expect(second.stdout).toContain(
      '- Ready for others: Arjun can start T-002 Signup page once T-001 is merged.',
    );

    const json = JSON.parse((await cli(R, 'update', '--json')).stdout) as Update;
    expect(json.firstTime).toBe(false);
    expect(json.member).toEqual({ id: 'riya', name: 'Riya', lanes: ['api'] });
  });

  it('tells the person who was waiting, at their next sync', async () => {
    await gitIn(world.leader, 'fetch', '-q');
    await gitIn(
      world.leader,
      'merge',
      '--no-ff',
      '-q',
      '-m',
      'Merge T-001',
      'origin/lanes/T-001-signup-api',
    );
    await gitIn(world.leader, 'push', '-q', 'origin', 'main');

    const sync = await cli(world.arjun, 'sync');
    expect(sync.stdout).toContain('T-001 Signup API is done (Riya; your T-002 can start now)');
    // brief keeps it, so the AI hears it at the start of its next session.
    expect((await cli(world.arjun, 'brief')).stdout).toContain('your T-002 can start now');
  });
});
