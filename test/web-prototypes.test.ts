// The Prototypes page's rules and words (src/web/lib/prototypes.ts and the
// prototype actions in src/web/lib/actions.ts), and the hand-in report's
// Prototypes section. Campus Eats: Riya's prototype is merged, Arjun's is in
// review.

import { describe, expect, it } from 'vitest';
import { handIn, renderHandIn } from '../src/core/hand-in.js';
import type { Snapshot, SnapshotRound } from '../src/core/snapshot-types.js';
import {
  canPick,
  canStartRound,
  endpoint,
  isRunning,
  sameAs,
  type ActionRequest,
} from '../src/web/lib/actions.js';
import { emptyPreview, pickHint, taskStateOf } from '../src/web/lib/prototypes.js';
import { campusEats } from './helpers/campus-eats.js';

const firstLook: SnapshotRound = {
  slug: 'first-look',
  title: 'First look',
  brief: 'Your part, your style.',
  started: '2026-12-13T10:00:00.000Z',
  picked: null,
  why: null,
  prototypes: [
    {
      member: 'riya',
      taskId: 'T-006',
      state: 'merged',
      folder: 'prototypes/first-look/riya',
      shownFrom: 'main',
      page: 'prototypes/first-look/riya/index.html',
      note: 'Big photos,\none tap to order.',
    },
    {
      member: 'arjun',
      taskId: 'T-007',
      state: 'in-review',
      folder: 'prototypes/first-look/arjun',
      shownFrom: 'branch',
      page: 'prototypes/first-look/arjun/index.html',
      note: null,
    },
  ],
};

/** Campus Eats with the round; Riya's view by default, or the leader's. */
function withRound(round: SnapshotRound, asLeader = false): Snapshot {
  const snapshot = { ...campusEats([]), prototypes: [round] };
  return asLeader
    ? { ...snapshot, me: { id: 'shaurya', name: 'Shaurya', role: 'leader' } }
    : snapshot;
}

describe('the prototype buttons', () => {
  const [riya, arjun] = firstLook.prototypes;

  it('only a leader picks, once a prototype is on main, and not the one already picked', () => {
    const leader = withRound(firstLook, true);
    expect(riya && canPick(leader, firstLook, riya)).toBe(true);
    // Shown from its branch: not merged, so the AIs couldn't read it from main.
    expect(arjun && canPick(leader, firstLook, arjun)).toBe(false);
    expect(riya && canPick(withRound(firstLook), firstLook, riya)).toBe(false);
    const picked = { ...firstLook, picked: 'riya' };
    expect(riya && canPick(leader, picked, riya)).toBe(false);
    // And never on the read-only site.
    expect(riya && canPick({ ...leader, mode: 'site' }, firstLook, riya)).toBe(false);
  });

  it('a leader starts a round once someone owns a lane', () => {
    expect(canStartRound(withRound(firstLook, true))).toBe(true);
    expect(canStartRound(withRound(firstLook))).toBe(false);
    const noLanes = withRound(firstLook, true);
    expect(
      canStartRound({ ...noLanes, members: noLanes.members.map((m) => ({ ...m, lanes: [] })) }),
    ).toBe(false);
  });

  it('says which command each one is, and where it goes', () => {
    const command = 'npx stayonlane';
    const start: ActionRequest = {
      kind: 'new-round',
      body: { title: 'First look', brief: 'Your part, your style.' },
    };
    expect(endpoint(start)).toBe('./api/prototypes');
    expect(sameAs(command, start)).toBe(
      'npx stayonlane prototype new "First look" --brief "Your part, your style."',
    );
    expect(sameAs(command, { kind: 'new-round', body: { title: '', members: ['riya'] } })).toBe(
      'npx stayonlane prototype new "<title>" --for riya',
    );

    const pick: ActionRequest = {
      kind: 'pick',
      slug: 'first-look',
      body: { member: 'riya', why: 'One tap' },
    };
    expect(endpoint(pick)).toBe('./api/prototypes/first-look/pick');
    expect(sameAs(command, pick)).toBe(
      'npx stayonlane prototype pick first-look riya --why "One tap"',
    );
    // Two Pick buttons in one round: only the pressed one says "Working...".
    const other: ActionRequest = { ...pick, body: { member: 'arjun', why: '' } };
    expect(isRunning(pick, pick)).toBe(true);
    expect(isRunning(pick, other)).toBe(false);
  });
});

describe('the prototype words', () => {
  it("uses a task's shapes and words for a prototype's state", () => {
    expect(taskStateOf('merged')).toBe('done');
    expect(taskStateOf('building')).toBe('in-progress');
    expect(taskStateOf('no-task')).toBeNull();
  });

  it('says why a preview is empty, and the site only shows merged ones', () => {
    const snapshot = withRound(firstLook);
    const building = { ...firstLook.prototypes[1], state: 'building' as const, page: null };
    expect(emptyPreview(snapshot, building as never)).toBe(
      "Arjun Mehta's AI is building it. It shows here once it's in review.",
    );
    const inReview = { ...firstLook.prototypes[1], shownFrom: null, page: null };
    expect(emptyPreview({ ...snapshot, mode: 'site' }, inReview as never)).toBe(
      'It shows here once it is merged.',
    );
  });

  it('tells a leader how the pick works, and others who picks', () => {
    expect(pickHint(withRound(firstLook, true), firstLook)).toBe(
      'Not picked yet. Look at them side by side, then pick the one the team follows.',
    );
    expect(pickHint(withRound(firstLook), firstLook)).toBe(
      'Not picked yet: a leader picks the direction.',
    );
    expect(pickHint(withRound(firstLook), { ...firstLook, picked: 'riya' })).toBeNull();
  });
});

describe('the hand-in report', () => {
  it('lists each round: who made what, and the direction the team picked', () => {
    const picked = { ...firstLook, picked: 'riya', why: 'One tap on a phone.' };
    const report = handIn(withRound(picked));
    const text = renderHandIn(report, 'npx stayonlane');
    expect(text).toContain(
      [
        '## Prototypes',
        '',
        'Before building, each person prototyped their own part in their own style, and the team picked a direction to follow.',
        '',
        '### First look',
        '',
        'Your part, your style.',
        '',
        '- **Riya Sharma:** made, in prototypes/first-look/riya/. Big photos, one tap to order.',
        '- **Arjun Mehta:** made, waiting to merge, in prototypes/first-look/arjun/.',
        "- **Direction:** Riya Sharma's. Why: One tap on a phone.",
        '',
        '## Timeline',
      ].join('\n'),
    );
    // No rounds, no section.
    expect(renderHandIn(handIn(campusEats([])), 'npx stayonlane')).not.toContain('## Prototypes');
  });
});
