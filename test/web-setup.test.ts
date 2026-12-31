// "Getting your group going" (docs/SPEC.md section 12.2): the setup checklist,
// and how someone who hasn't joined shows up once the team is underway.

import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../src/core/snapshot-types.js';
import { attention } from '../src/web/lib/attention.js';
import { nextStep } from '../src/web/lib/next-step.js';
import { inSetup, setupSteps, stepToShow } from '../src/web/lib/setup.js';
import { NOW, brief, campusEats, task } from './helpers/campus-eats.js';

/** Campus Eats as Shaurya (the leader) sees it, early on. */
function early(fields: Partial<Snapshot> = {}): Snapshot {
  const snapshot = campusEats([
    task('T-001', { owner: 'riya' }),
    task('T-002', { lane: 'api', owner: 'arjun' }),
  ]);
  return {
    ...snapshot,
    me: { id: 'shaurya', name: 'Shaurya', role: 'leader' },
    report: null,
    inbox: [],
    members: snapshot.members.map((member) => ({ ...member, joined: member.id === 'shaurya' })),
    ...fields,
  };
}

describe('setupSteps', () => {
  it('names who the group waits for, and offers the invite', () => {
    const steps = setupSteps(early());
    expect(steps.map((step) => [step.kind, step.done])).toEqual([
      ['team', true],
      ['plan', true],
      ['skeleton', true],
      ['join', false],
      ['start', false],
    ]);
    expect(steps[3]).toEqual({
      kind: 'join',
      done: false,
      title: 'Everyone joins: 1 of 3',
      detail: 'Waiting for Riya Sharma and Arjun Mehta. Send each of them their message.',
      action: { kind: 'invite', label: 'Get the messages' },
    });
    expect(steps[4]).toMatchObject({
      title: 'Everyone with work starts a task: 0 of 2',
      detail:
        'Waiting for Riya Sharma and Arjun Mehta. Each presses Start on their own My work page.',
    });
  });

  it('asks the leader to plan, and tells members who plans', () => {
    const empty = early({ lanes: [], tasks: [] });
    expect(setupSteps(empty)[1]).toEqual({
      kind: 'plan',
      done: false,
      title: 'Plan the work: who builds what',
      detail:
        "Tell your AI what you're building and who's in. It splits the work and shows you the plan here, for your OK.",
      action: {
        kind: 'copy',
        text: "Plan our project with stayonlane. First ask me what we're building and who's in the group.",
        label: 'Copy what to tell your AI',
      },
    });
    const asRiya = { ...empty, me: { id: 'riya', name: 'Riya Sharma', role: 'member' as const } };
    expect(setupSteps(asRiya)[1]).toMatchObject({
      detail: 'Shaurya plans it. Nothing to do yet.',
      action: null,
    });
  });

  it('has nothing to send while the starting code is missing', () => {
    const steps = setupSteps(
      early({
        start: 'skeleton',
        invite: {
          people: [],
          withoutWork: [],
          blocked: { message: 'm', fix: 'f' },
          accessUrl: null,
        },
      }),
    );
    expect(steps[2]).toMatchObject({ kind: 'skeleton', done: false });
    expect(steps[3]).toMatchObject({
      detail: 'Nothing to send yet: the steps above come first.',
      action: null,
    });
  });

  it('puts "you" first in who the group waits for', () => {
    const asArjun = early({ me: { id: 'arjun', name: 'Arjun Mehta', role: 'member' } });
    expect(setupSteps(asArjun)[4]?.detail).toBe(
      'Waiting for you and Riya Sharma. Each presses Start on their own My work page.',
    );
  });

  it('has no buttons on the public site', () => {
    const site = early({ mode: 'site', me: null, invite: null, start: null });
    expect(setupSteps(site).map((step) => step.action)).toEqual([null, null, null, null]);
  });

  it('is finished once everyone has joined and started', () => {
    const snapshot = early({
      members: early().members.map((member) => ({ ...member, joined: true })),
      tasks: [
        task('T-001', { owner: 'riya', state: 'in-progress' }),
        task('T-002', { lane: 'api', owner: 'arjun', state: 'in-review' }),
      ],
    });
    expect(setupSteps(snapshot).every((step) => step.done)).toBe(true);
    expect(inSetup(snapshot)).toBe(false);
  });
});

describe('stepToShow', () => {
  it('leaves "add a task" to the checklist while the group sets up', () => {
    const snapshot = early({ brief: brief({ me: { id: 'shaurya', name: 'Shaurya' }, lanes: [] }) });
    expect(nextStep(snapshot)?.kind).toBe('add-task');
    expect(stepToShow(snapshot, nextStep(snapshot))).toBeNull();
  });

  it('keeps a task to start', () => {
    const snapshot = early({
      me: { id: 'riya', name: 'Riya Sharma', role: 'member' },
      brief: brief({ yourTasks: [{ id: 'T-001', title: 'Task T-001', state: 'todo' }] }),
    });
    expect(stepToShow(snapshot, nextStep(snapshot))?.kind).toBe('start');
  });
});

describe('someone who has not joined', () => {
  it('is in the checklist while the team sets up, not in Needs attention', () => {
    const snapshot = early();
    expect(inSetup(snapshot)).toBe(true);
    expect(attention(snapshot, NOW).map((item) => item.kind)).not.toContain('not-joined');
  });

  it('shows up in Needs attention once work is underway', () => {
    const snapshot = early({
      tasks: [task('T-001', { owner: 'riya', state: 'done' }), task('T-002', { lane: 'api' })],
      progress: { done: 1, total: 2, lanes: [] },
    });
    expect(inSetup(snapshot)).toBe(false);
    expect(attention(snapshot, NOW).find((item) => item.kind === 'not-joined')).toEqual({
      kind: 'not-joined',
      tone: 'info',
      text: "Riya Sharma and Arjun Mehta haven't joined yet.",
      who: 'Send each of them their message: it says what they build and how to join.',
      action: { kind: 'invite', label: 'Get the messages' },
      mine: true,
    });
  });
});
