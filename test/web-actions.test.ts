// The page's buttons as plain rules (src/web/lib/actions.ts): who sees
// which button, where it sends its request, and the command it's the same as.

import { describe, expect, it } from 'vitest';
import type { Snapshot, SnapshotTask } from '../src/core/snapshot-types.js';
import {
  assignNeedsForce,
  canAssign,
  canFinish,
  canPropose,
  endpoint,
  isLeader,
  isRunning,
  itemsForMe,
  quoteArg,
  sameAs,
  splitList,
  splitTaskIds,
  startKind,
  type ActionRequest,
} from '../src/web/lib/actions.js';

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

/** Riya's page (a member), on her task branch unless told otherwise. */
function page(fields: Partial<Snapshot> = {}): Snapshot {
  return {
    mode: 'local',
    me: { id: 'riya', name: 'Riya', role: 'member' },
    branch: 'lanes/T-002-x',
    ...fields,
  } as Snapshot;
}

const open = task('T-001');
const mineInProgress = task('T-002', {
  owner: 'riya',
  state: 'in-progress',
  branch: 'lanes/T-002-x',
});
const theirs = task('T-003', { owner: 'arjun', state: 'in-progress', branch: 'lanes/T-003-x' });
const assignedToMe = task('T-004', { owner: 'riya' });
const done = task('T-005', { owner: 'riya', state: 'done', branch: 'lanes/T-005-x' });

describe('which buttons show', () => {
  it('Start for open tasks and your own, Switch for your started task elsewhere', () => {
    expect(startKind(page(), open)).toBe('start');
    expect(startKind(page(), assignedToMe)).toBe('start');
    expect(startKind(page(), theirs)).toBeNull();
    expect(startKind(page(), done)).toBeNull();
    // Already on its branch: nothing to start.
    expect(startKind(page(), mineInProgress)).toBeNull();
    expect(startKind(page({ branch: 'main' }), mineInProgress)).toBe('switch');
  });

  it('Done only for your task in progress, from its branch', () => {
    expect(canFinish(page(), mineInProgress)).toBe(true);
    expect(canFinish(page({ branch: 'main' }), mineInProgress)).toBe(false);
    expect(canFinish(page(), theirs)).toBe(false);
    expect(canFinish(page(), open)).toBe(false);
  });

  it("leaders' buttons only for leaders, and never in the report", () => {
    const leader = page({ me: { id: 'shaurya', name: 'Shaurya', role: 'leader' } });
    expect(isLeader(leader)).toBe(true);
    expect(isLeader(page())).toBe(false);
    expect(isLeader({ ...leader, mode: 'report' })).toBe(false);
    expect(canAssign(leader, open)).toBe(true);
    expect(canAssign(leader, done)).toBe(false);
    expect(canAssign(page(), open)).toBe(false);

    const site = page({ mode: 'report', me: null, branch: null });
    expect(startKind(site, open)).toBeNull();
    expect(canFinish(site, mineInProgress)).toBe(false);
  });

  it('anyone who joined can add to the inbox; the tab counts what you can decide', () => {
    expect(canPropose(page())).toBe(true);
    expect(canPropose(page({ me: null }))).toBe(false);
    expect(canPropose(page({ mode: 'report', me: null }))).toBe(false);

    const item = {
      id: 'arjun-x',
      kind: 'request' as const,
      from: 'arjun',
      lane: 'auth',
      title: 'x',
      details: '',
      talk: null,
      canAccept: true,
      canDecline: true,
    };
    const inbox = [item, { ...item, id: 'riya-y', canAccept: false }];
    expect(itemsForMe(page({ inbox }))).toBe(1);
    expect(itemsForMe(page({ inbox: [] }))).toBe(0);
  });

  it('asks before taking a started task from someone else', () => {
    expect(assignNeedsForce(theirs, 'riya')).toBe(true);
    expect(assignNeedsForce(theirs, 'arjun')).toBe(false);
    expect(assignNeedsForce(assignedToMe, 'arjun')).toBe(false);
  });
});

describe('requests and "Same as:" hints', () => {
  const command = 'npx stayonlane';

  it('sends each action to its own address', () => {
    expect(endpoint({ kind: 'new-task', body: { title: 'x', lane: 'auth' } })).toBe('./api/tasks');
    expect(endpoint({ kind: 'start', taskId: 'T-004' })).toBe('./api/tasks/T-004/start');
    expect(endpoint({ kind: 'assign', taskId: 'T-004', body: { member: 'riya' } })).toBe(
      './api/tasks/T-004/assign',
    );
    expect(endpoint({ kind: 'sync' })).toBe('./api/sync');
    expect(endpoint({ kind: 'inbox-add', body: { kind: 'idea', title: 'x' } })).toBe('./api/inbox');
    expect(endpoint({ kind: 'accept', itemId: 'riya-x', body: {} })).toBe(
      './api/inbox/riya-x/accept',
    );
    expect(endpoint({ kind: 'decline', itemId: 'riya-x', body: {} })).toBe(
      './api/inbox/riya-x/decline',
    );
  });

  it('shows the command that does the same, ready to copy', () => {
    const hint = (request: ActionRequest) => sameAs(command, request);

    expect(
      hint({
        kind: 'new-task',
        body: { title: 'Login page', lane: 'auth', owner: 'riya', dependsOn: ['T-001', 'T-002'] },
      }),
    ).toBe('npx stayonlane task new "Login page" --lane auth --owner riya --depends T-001,T-002');
    // Before anything is typed, placeholders like the usage text.
    expect(hint({ kind: 'new-task', body: { title: '', lane: '' } })).toBe(
      'npx stayonlane task new "<title>" --lane <lane>',
    );
    expect(hint({ kind: 'assign', taskId: 'T-003', body: { member: 'riya', force: true } })).toBe(
      'npx stayonlane assign T-003 riya --force',
    );
    expect(hint({ kind: 'done', taskId: 'T-003', body: { answers: [] } })).toBe(
      'npx stayonlane done T-003',
    );
    expect(
      hint({ kind: 'add-member', body: { id: 'riya', name: 'Riya Sharma', leader: true } }),
    ).toBe('npx stayonlane member add riya --name "Riya Sharma" --leader');
    expect(
      hint({
        kind: 'add-lane',
        body: { id: 'auth', paths: ['src/auth/**', 'server/auth/**'], owners: ['riya'] },
      }),
    ).toBe('npx stayonlane lane add auth --paths "src/auth/**,server/auth/**" --owner riya');
  });

  it('shows the inbox commands too', () => {
    const hint = (request: ActionRequest) => sameAs(command, request);

    expect(hint({ kind: 'inbox-add', body: { kind: 'idea', title: 'Dark mode' } })).toBe(
      'npx stayonlane request "Dark mode"',
    );
    expect(
      hint({
        kind: 'inbox-add',
        body: { kind: 'idea', title: 'Dark mode', lane: 'ui', details: 'Follow the system.' },
      }),
    ).toBe('npx stayonlane request "Dark mode" --lane ui --details "Follow the system."');
    expect(hint({ kind: 'inbox-add', body: { kind: 'request', title: '' } })).toBe(
      'npx stayonlane request <lane> "<what you need>"',
    );
    expect(hint({ kind: 'accept', itemId: 'riya-x', body: { owner: 'arjun', lane: 'ui' } })).toBe(
      'npx stayonlane inbox accept riya-x --owner arjun --lane ui',
    );
    expect(hint({ kind: 'decline', itemId: 'riya-x', body: { reason: 'Not now' } })).toBe(
      'npx stayonlane inbox decline riya-x --reason "Not now"',
    );
    expect(hint({ kind: 'talk', itemId: 'riya-x', body: { note: 'Which page?' } })).toBe(
      'npx stayonlane inbox talk riya-x "Which page?"',
    );
  });

  it('joins as a member, or as someone new', () => {
    const asArjun: ActionRequest = { kind: 'join', body: { member: 'arjun' } };
    const asNew: ActionRequest = { kind: 'join', body: { name: 'Meera Iyer' } };
    expect(endpoint(asArjun)).toBe('./api/join');
    expect(sameAs(command, asArjun)).toBe('npx stayonlane join arjun');
    expect(sameAs(command, asNew)).toBe('npx stayonlane join --new --name "Meera Iyer"');
    // Every "This is me" button joins through one address: only the one pressed says "Working...".
    expect(isRunning(asArjun, { kind: 'join', body: { member: 'riya' } })).toBe(false);
    expect(isRunning(asArjun, asArjun)).toBe(true);
  });

  it('quotes what the terminal would split or expand', () => {
    expect(quoteArg('riya')).toBe('riya');
    expect(quoteArg('T-001,T-002')).toBe('T-001,T-002');
    expect(quoteArg('Login page')).toBe('"Login page"');
    expect(quoteArg('src/**')).toBe('"src/**"');
    expect(quoteArg('say "hi" for $5')).toBe('"say \\"hi\\" for \\$5"');
  });

  it('reads lists the way people type them', () => {
    expect(splitTaskIds('T-001, 2  t-3,,')).toEqual(['T-001', 'T-002', 'T-003']);
    expect(splitTaskIds('nope')).toEqual(['nope']);
    expect(splitList('src/auth/**\nserver/my folder/**, x')).toEqual([
      'src/auth/**',
      'server/my folder/**',
      'x',
    ]);
  });

  it("knows which button's action is running", () => {
    const start3: ActionRequest = { kind: 'start', taskId: 'T-003' };
    expect(isRunning(start3, start3)).toBe(true);
    expect(isRunning(start3, { kind: 'start', taskId: 'T-004' })).toBe(false);
    expect(isRunning(start3, { kind: 'sync' })).toBe(false);
    expect(isRunning(null, start3)).toBe(false);
    expect(isRunning({ kind: 'sync' }, { kind: 'sync' })).toBe(true);
    // Accepting one item doesn't make every Accept button spin.
    const accept = (itemId: string): ActionRequest => ({ kind: 'accept', itemId, body: {} });
    expect(isRunning(accept('riya-x'), accept('riya-x'))).toBe(true);
    expect(isRunning(accept('riya-x'), accept('arjun-y'))).toBe(false);
  });
});
