// "Needs attention" and "Your next step" (src/web/lib/attention.ts and
// next-step.ts), tested without a browser. These are the sentences a
// newcomer reads first, so the tests check the words, not just the data.

import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../src/core/snapshot-types.js';
import { ATTENTION_SHOWN, attention } from '../src/web/lib/attention.js';
import { nextStep } from '../src/web/lib/next-step.js';
import { NOW, brief, campusEats, hoursAgo, task } from './helpers/campus-eats.js';

const SHAURYA = { id: 'shaurya', name: 'Shaurya', role: 'leader' } as const;
const ARJUN = { id: 'arjun', name: 'Arjun Mehta', role: 'member' } as const;

/** Riya's lane web, Arjun's lane api, and a task in a lane that was removed. */
const tasks = [
  task('T-001', { state: 'done', owner: 'riya' }),
  task('T-002', { state: 'in-progress', owner: 'riya', lastCommitAt: hoursAgo(4) }),
  task('T-003', { state: 'in-review', owner: 'riya' }),
  task('T-004', {
    lane: 'api',
    state: 'in-progress',
    owner: 'arjun',
    lastCommitAt: hoursAgo(96),
    quiet: true,
  }),
  task('T-005', { lane: 'api' }),
  task('T-010', { lane: 'gone' }),
];

describe('needs attention', () => {
  it("lists what needs a person, most urgent first, and says who acts (Riya's view)", () => {
    expect(attention(campusEats(tasks), NOW)).toEqual([
      {
        kind: 'crossing',
        tone: 'danger',
        text: 'Arjun Mehta changed `src/pages/Login.tsx` in your lane, web.',
        who: "You should look at it, so the two changes don't clash.",
        action: { kind: 'link', href: '#/report', label: 'See the change' },
        mine: true,
      },
      {
        kind: 'quiet',
        tone: 'warning',
        text: 'Task T-004 has had no commits for 4 days.',
        who: 'Check in with Arjun Mehta, who may be stuck.',
        action: { kind: 'open-task', taskId: 'T-004', label: 'Open task' },
        mine: false,
      },
      {
        kind: 'decide',
        tone: 'info',
        text: 'A request waits for a decision: "Show the error message".',
        who: 'You or Shaurya can decide.',
        action: { kind: 'link', href: '#/ideas', label: 'Decide' },
        mine: true,
      },
      {
        kind: 'review',
        tone: 'info',
        text: 'Task T-003 is finished and waits for review.',
        who: 'Ask a teammate to review your pull request.',
        action: { kind: 'open-task', taskId: 'T-003', label: 'Open task' },
        mine: true,
      },
      {
        kind: 'stray',
        tone: 'warning',
        text: "Task T-010 is in a lane that isn't on the team anymore: gone.",
        who: 'Shaurya gives it a lane again.',
        action: { kind: 'open-task', taskId: 'T-010', label: 'Open task' },
        mine: false,
      },
    ]);
  });

  it('names people, never "you", on the public site, and offers no buttons that change things', () => {
    const site: Snapshot = {
      ...campusEats(tasks),
      mode: 'site',
      me: null,
      brief: null,
      lanes: [...campusEats([]).lanes, { id: 'docs', owners: ['shaurya'], paths: [], notes: null }],
      inbox: campusEats([]).inbox.map((item) => ({ ...item, canAccept: false, canDecline: false })),
    };
    const items = attention(site, NOW);
    expect(items.map((item) => [item.text, item.who])).toEqual([
      [
        "Arjun Mehta changed `src/pages/Login.tsx` in Riya Sharma's lane, web.",
        "Riya Sharma should look at it, so the two changes don't clash.",
      ],
      ['Task T-004 has had no commits for 4 days.', 'Check in with Arjun Mehta, who may be stuck.'],
      [
        'A request waits for a decision: "Show the error message".',
        'Shaurya or Riya Sharma decides.',
      ],
      [
        'Task T-003 is finished and waits for review.',
        'Anyone but Riya Sharma can review its pull request.',
      ],
      ['docs (Shaurya) has no tasks yet.', 'Shaurya adds its first task.'],
      [
        "Task T-010 is in a lane that isn't on the team anymore: gone.",
        'Shaurya gives it a lane again.',
      ],
    ]);
    expect(items.some((item) => item.mine)).toBe(false);
    expect(items.some((item) => item.action?.kind === 'new-task')).toBe(false);
    expect(items.find((item) => item.kind === 'decide')?.action).toMatchObject({
      label: 'See them',
    });
  });

  it('tells the author of a change to talk to the lane owner', () => {
    const items = attention({ ...campusEats(tasks), me: ARJUN }, NOW);
    expect(items[0]).toMatchObject({
      text: "You changed `src/pages/Login.tsx` in Riya Sharma's lane, web.",
      who: "Tell Riya Sharma what you changed, so your work doesn't clash.",
      mine: true,
    });
    expect(items[1]).toMatchObject({
      who: "Commit what you have, or tell the team if you're stuck.",
      mine: true,
    });
  });

  it('counts more changes in the same lane in one item', () => {
    const snapshot = campusEats(tasks);
    const [first] = snapshot.report?.outOfLane ?? [];
    if (snapshot.report === null || first === undefined) {
      throw new Error('the fixture has a crossing');
    }
    snapshot.report.outOfLane.push({ ...first, sha: 'aaa1111', at: hoursAgo(30) });
    expect(attention(snapshot, NOW)[0]?.text).toBe(
      'Arjun Mehta changed `src/pages/Login.tsx` in your lane, web (and 1 more change).',
    );
  });

  it('lets a leader add the first task of an empty lane, from the list', () => {
    const base = campusEats([]);
    const snapshot: Snapshot = {
      ...base,
      me: SHAURYA,
      lanes: [...base.lanes, { id: 'docs', owners: ['shaurya'], paths: [], notes: null }],
      report: null,
      inbox: [],
    };
    expect(attention(snapshot, NOW).map((item) => [item.text, item.who, item.action])).toEqual([
      [
        'web (Riya Sharma) has no tasks yet.',
        'Add its first task.',
        { kind: 'new-task', lane: 'web', label: 'Add a task' },
      ],
      [
        'api (Arjun Mehta) has no tasks yet.',
        'Add its first task.',
        { kind: 'new-task', lane: 'api', label: 'Add a task' },
      ],
      [
        'Your lane, docs, has no tasks yet.',
        'Add its first task.',
        { kind: 'new-task', lane: 'docs', label: 'Add a task' },
      ],
    ]);
  });

  it('puts all the ideas and requests in one item, and says which are yours to decide', () => {
    const base = campusEats([]);
    const idea = {
      ...base.inbox[0],
      id: 'riya-dark-mode',
      kind: 'idea',
      lane: null,
      canAccept: false,
    };
    const snapshot = { ...base, report: null, inbox: [...base.inbox, idea] } as Snapshot;
    expect(attention(snapshot, NOW)).toEqual([
      expect.objectContaining({
        text: '2 ideas and requests wait for a decision.',
        who: 'You can decide 1 of them.',
      }),
      expect.objectContaining({ kind: 'empty-lane' }),
      expect.objectContaining({ kind: 'empty-lane' }),
    ]);
  });

  it('has nothing to say about a team where all is well', () => {
    const calm = { ...campusEats([task('T-001', { state: 'done' })]), report: null, inbox: [] };
    const withApi = { ...calm, tasks: [...calm.tasks, task('T-002', { lane: 'api' })] };
    expect(attention(withApi, NOW)).toEqual([]);
    expect(ATTENTION_SHOWN).toBe(5);
  });
});

describe('your next step', () => {
  const branch = 'lanes/T-002-menu';
  const onT002 = (fields: Partial<Snapshot> = {}) => ({
    ...campusEats([
      task('T-002', { state: 'in-progress', owner: 'riya', branch }),
      task('T-003', { state: 'in-review', owner: 'riya', branch: 'lanes/T-003-x' }),
      task('T-005', { owner: 'riya' }),
      task('T-006'),
    ]),
    ...fields,
  });
  const current = (id: string, state: 'in-progress' | 'in-review', onItsBranch = true) => ({
    id,
    title: `Task ${id}`,
    state,
    lane: 'web',
    file: '',
    goal: null,
    acceptance: [],
    dependsOn: [],
    onItsBranch,
  });

  it('says keep building and press Done, on the branch of your task in progress', () => {
    const step = nextStep(
      onT002({ branch, brief: brief({ current: current('T-002', 'in-progress') }) }),
    );
    expect(step).toMatchObject({
      kind: 'done',
      text: 'Keep building Task T-002 with your AI.',
      detail: 'Commit as `T-002: what you did`. When it works, press Done.',
    });
    expect(step?.task?.id).toBe('T-002');
  });

  it('switches back when this folder is on another branch', () => {
    const step = nextStep(
      onT002({ branch: 'main', brief: brief({ current: current('T-002', 'in-progress', false) }) }),
    );
    expect(step).toMatchObject({ kind: 'switch', text: 'Switch back to Task T-002.' });
  });

  it('waits for review, with no button', () => {
    const step = nextStep(onT002({ brief: brief({ current: current('T-003', 'in-review') }) }));
    expect(step).toMatchObject({ kind: 'review', text: 'Task T-003 is waiting for review.' });
  });

  it('starts your next task, or a free one in your lane', () => {
    const yours = nextStep(
      onT002({
        brief: brief({ yourTasks: [{ id: 'T-005', title: 'Task T-005', state: 'todo' }] }),
      }),
    );
    expect(yours).toMatchObject({
      kind: 'start',
      text: 'Start T-005 Task T-005.',
      detail: 'This folder switches to its own branch.',
    });
    const free = nextStep(
      onT002({
        brief: brief({ freeTasks: [{ id: 'T-006', title: 'Task T-006', state: 'todo' }] }),
      }),
    );
    expect(free).toMatchObject({
      kind: 'start',
      detail: 'It becomes yours, and this folder switches to its own branch.',
    });
  });

  it('offers your own part when nothing is planned: no leader needed', () => {
    expect(nextStep(onT002())).toMatchObject({
      kind: 'own',
      text: 'Add something of your own to your part.',
    });
  });

  it('without a part of your own: asks the leader for work, or lets a leader add it', () => {
    const none = brief({ lanes: [] });
    expect(nextStep(onT002({ brief: none }))).toMatchObject({
      kind: 'ask',
      text: 'Ask Shaurya for a task.',
    });
    const waiting = brief({
      lanes: [],
      yourTasks: [{ id: 'T-003', title: 'Task T-003', state: 'in-review' }],
    });
    expect(nextStep(onT002({ brief: waiting }))?.text).toBe(
      'Your work is in review. Ask Shaurya for another task meanwhile.',
    );
    const leader = nextStep(onT002({ me: SHAURYA, brief: none }));
    expect(leader).toMatchObject({
      kind: 'add-task',
      text: 'No task is waiting for you. Add the next one.',
      detail: 'Or let your AI plan the work, in a terminal: `npx stayonlane plan`',
    });
  });

  it('has no "you" on the public site or before join', () => {
    expect(nextStep(onT002({ mode: 'site', me: null, brief: null }))).toBeNull();
    expect(nextStep(onT002({ me: null, brief: null }))).toBeNull();
  });
});
