// Prototype rounds (docs/SPEC.md section 16): the round file, who owns a
// prototype folder, the task each person gets, the list, and the direction
// line in brief.

import { describe, expect, it } from 'vitest';
import type { Board, BoardTask, TaskState } from '../src/core/board.js';
import { buildBrief, readTaskBody, renderBrief, type BriefInput } from '../src/core/brief.js';
import { askOwnerFix, laneViolations } from '../src/core/commit-check.js';
import { lanesForPath } from '../src/core/lanes.js';
import { noteText } from '../src/core/prototype-files.js';
import {
  parseRound,
  prototypeOf,
  prototypeTaskBody,
  renderRounds,
  roundEntries,
  serializeRound,
  type Round,
} from '../src/core/prototypes.js';
import { DEFAULT_SETTINGS, type Member, type Team } from '../src/core/team.js';
import type { Task } from '../src/core/tasks.js';
import { estimateTokens } from '../src/core/text.js';

const member = (id: string, name: string, role: Member['role'] = 'member'): Member => ({
  id,
  name,
  role,
  emails: [],
});

const team: Team = {
  config: {
    version: 1,
    project: 'Campus Eats',
    lanes: [
      { id: 'web', owners: ['riya'], paths: ['web/**'], rules: [] },
      { id: 'api', owners: ['arjun'], paths: ['api/**'], rules: [] },
      // A lane that happens to cover the whole prototypes folder: the
      // folder's owner still wins.
      { id: 'docs', owners: ['shaurya'], paths: ['prototypes/**', 'docs/**'], rules: [] },
    ],
    shared: [],
    settings: DEFAULT_SETTINGS,
  },
  members: [
    member('shaurya', 'Shaurya', 'leader'),
    member('riya', 'Riya Sharma'),
    member('arjun', 'Arjun Mehta'),
  ],
  contracts: [],
};

const firstLook: Round = {
  slug: 'first-look',
  title: 'First look',
  members: ['riya', 'arjun'],
  brief: 'Your part, your style.',
  started: '2026-12-13T10:00:00.000Z',
};

function entry(id: string, owner: string, state: TaskState, prototype?: string): BoardTask {
  const task: Task = {
    id,
    title: 'Prototype: First look',
    lane: owner === 'riya' ? 'web' : 'api',
    owner,
    status: state === 'in-review' ? 'done' : state,
    dependsOn: [],
    contracts: [],
    body: prototypeTaskBody(firstLook, owner, owner === 'riya' ? 'web' : 'api'),
    ...(prototype !== undefined && { prototype }),
  };
  const fileName = `${id}-prototype-first-look.md`;
  return {
    task,
    state,
    fileName,
    branch: state === 'todo' ? null : `lanes/${fileName.replace(/\.md$/, '')}`,
    onMain: task,
    lastCommitAt: null,
    lastCommitSubject: null,
  };
}

const board = (tasks: BoardTask[], rounds: Round[] = []): Board => ({
  tasks,
  mainRev: 'abc',
  rounds,
  fetchedAt: new Date('2026-12-13T10:00:00Z'),
  warnings: [],
});

describe('the round file', () => {
  it('writes and reads back the same round', () => {
    const picked: Round = { ...firstLook, picked: 'riya', why: 'Clear, and it works on a phone' };
    const text = serializeRound(picked);
    expect(text).toBe(
      [
        '---',
        'title: First look',
        'members: [riya, arjun]',
        'started: 2026-12-13T10:00:00.000Z',
        'picked: riya',
        'why: Clear, and it works on a phone',
        '---',
        'Your part, your style.',
        '',
      ].join('\n'),
    );
    expect(parseRound(text, '.team/prototypes/first-look.md')).toEqual(picked);
  });

  it('says what to fix when a round has nobody, or picks someone outside it', () => {
    expect(() => parseRound('---\ntitle: X\n---\n', '.team/prototypes/x.md')).toThrow(
      'the round has nobody in it',
    );
    expect(() =>
      parseRound('---\ntitle: X\nmembers: [riya]\npicked: meera\n---\n', '.team/prototypes/x.md'),
    ).toThrow(`picked "meera" isn't one of the round's members`);
  });
});

describe('prototype folders', () => {
  it('belong to their owner alone, whatever team.yml says', () => {
    expect(prototypeOf('prototypes/first-look/riya/index.html')).toEqual({
      slug: 'first-look',
      member: 'riya',
    });
    expect(prototypeOf('prototypes/first-look/riya')).toBeNull();
    expect(lanesForPath(team, 'prototypes/first-look/riya/app.js').map((l) => l.owners)).toEqual([
      ['riya'],
    ]);
    // Not a member: the folder is just part of the docs lane.
    expect(lanesForPath(team, 'prototypes/first-look/meera/a.js').map((l) => l.id)).toEqual([
      'docs',
    ]);

    const violations = laneViolations(team, 'arjun', [
      'prototypes/first-look/arjun/index.html',
      'prototypes/first-look/riya/index.html',
    ]);
    expect(violations.map((v) => v.file)).toEqual(['prototypes/first-look/riya/index.html']);
    expect(askOwnerFix('npx stayonlane', violations[0]?.lane)).toBe(
      "or leave it: that's their prototype, and yours goes in prototypes/<round>/<your id>/",
    );
    expect(askOwnerFix('npx stayonlane', team.config.lanes[0])).toBe(
      'or ask the owner: npx stayonlane request web "<what you need>"',
    );
  });

  it("each task's Goal and Acceptance say where and how, so brief shows it all", () => {
    const { goal, acceptance } = readTaskBody(prototypeTaskBody(firstLook, 'riya', 'web'));
    expect(goal).toBe(
      'Prototype your part (web) in your own style, for "First look". Your part, your style. Only in prototypes/first-look/riya/, as a page that opens in a browser.',
    );
    expect(acceptance).toEqual([
      'prototypes/first-look/riya/index.html opens with a double-click: plain HTML, CSS and JS, no build or packages, made-up data',
      'It shows your part as a page (a part with no screen, like an API, shows what it returns)',
      'prototypes/first-look/riya/note.md says in 2-3 sentences what you tried and why',
      'Nothing else in the repo changes (start and done updating the task file is fine)',
    ]);
  });
});

describe('prototype list', () => {
  const tasks = board([
    entry('T-006', 'riya', 'done', 'first-look'),
    entry('T-007', 'arjun', 'in-progress', 'first-look'),
  ]);
  const name = (id: string) => team.members.find((m) => m.id === id)?.name ?? id;

  it("shows where each person's prototype is, from their task", () => {
    expect(roundEntries(firstLook, tasks).map((e) => [e.member, e.taskId, e.state])).toEqual([
      ['riya', 'T-006', 'merged'],
      ['arjun', 'T-007', 'building'],
    ]);
    // A task for another round doesn't count.
    const other = board([entry('T-008', 'riya', 'done', 'second-look')]);
    expect(roundEntries(firstLook, other)[0]?.state).toBe('no-task');
  });

  it('tells the leader how to pick once one is merged, and shows the pick after', () => {
    const input = {
      rounds: [firstLook],
      board: tasks,
      name,
      isLeader: true,
      command: 'npx stayonlane',
      fetchNote: 'as of last fetch: just now',
    };
    expect(renderRounds(input)).toBe(
      [
        'Prototype rounds (as of last fetch: just now)',
        '',
        'First look (first-look): Your part, your style.',
        '  Riya Sharma  T-006  done  prototypes/first-look/riya/',
        '  Arjun Mehta  T-007  in progress',
        '  Not picked yet. Open each index.html, then: npx stayonlane prototype pick first-look <member> --why "<what makes it the one>"',
      ].join('\n'),
    );
    const picked = renderRounds({
      ...input,
      isLeader: false,
      rounds: [{ ...firstLook, picked: 'riya', why: 'It feels fast' }],
    });
    expect(picked).toContain("  Direction: Riya Sharma's prototype. Why: It feels fast");
    expect(renderRounds({ ...input, rounds: [] })).toContain(
      'Start one, and each person\'s AI prototypes their own part in their own style: npx stayonlane prototype new "<title>" --brief "<what to try>"',
    );
  });
});

describe('brief with prototypes', () => {
  const arjun = team.members[2] as Member;
  function input(overrides: Partial<BriefInput> = {}): BriefInput {
    return {
      team,
      me: arjun,
      board: board([]),
      branch: null,
      state: { lastSyncChanges: [], lastUpdateAt: null },
      now: new Date('2026-12-13T11:00:00Z'),
      ...overrides,
    };
  }

  it("on a prototype task, your files are only your prototype's folder", () => {
    const task = entry('T-007', 'arjun', 'in-progress', 'first-look');
    const data = buildBrief(input({ board: board([task]), branch: task.branch }));
    expect(data.files).toEqual(['prototypes/first-look/arjun/**']);
    expect(renderBrief(data, 500)).toContain('Your files: prototypes/first-look/arjun/**');
  });

  it('suggests your prototype task first: a round comes before building', () => {
    const real = {
      ...entry('T-004', 'arjun', 'todo'),
      task: { ...entry('T-004', 'arjun', 'todo').task, title: 'Orders API' },
    };
    const prototype = entry('T-007', 'arjun', 'todo', 'first-look');
    const text = renderBrief(buildBrief(input({ board: board([real, prototype]) })), 500);
    expect(text).toContain(
      'Your tasks: T-007 Prototype: First look [todo], T-004 Orders API [todo]',
    );
    expect(text.split('\n').at(-1)).toBe('Next: npx stayonlane start T-007');
  });

  it('says when your round has no pick yet, as Next suggests a real task', () => {
    const real = entry('T-004', 'arjun', 'todo');
    const built = entry('T-007', 'arjun', 'in-review', 'first-look');
    const next = (rounds: Round[]) =>
      buildBrief(input({ board: board([real, built], rounds) })).next;
    expect(next([firstLook])).toBe(
      'Next: npx stayonlane start T-004   (the "First look" round has no pick yet: its direction may change this task)',
    );
    // Picked, or a round you're not in: nothing to wait for.
    expect(next([{ ...firstLook, picked: 'riya' }])).toBe('Next: npx stayonlane start T-004');
    expect(next([{ ...firstLook, members: ['riya'] }])).toBe('Next: npx stayonlane start T-004');
  });

  it('tells every AI to follow the picks of the two newest rounds', () => {
    const rounds: Round[] = [
      { ...firstLook, picked: 'riya', why: 'Clear, and it works on a phone' },
      {
        ...firstLook,
        slug: 'menus',
        title: 'Menus',
        started: '2026-12-14T10:00:00.000Z',
        picked: 'arjun',
      },
      // Older than both, so it's left out.
      {
        ...firstLook,
        slug: 'zero',
        title: 'Zero',
        started: '2026-12-01T10:00:00.000Z',
        picked: 'riya',
      },
      // Not picked yet: nothing to follow.
      { ...firstLook, slug: 'later', title: 'Later', started: '2026-12-15T10:00:00.000Z' },
    ];
    const text = renderBrief(buildBrief(input({ board: board([], rounds) })), 500);
    expect(text).toContain(
      'Direction (Menus): the team picked your prototype, and every part follows it. Before you build, read prototypes/menus/arjun/ and its note.md and match its feel (in a part with no screen, its wording); tell your person how.',
    );
    expect(text).toContain(
      "Direction (First look): the team picked Riya Sharma's prototype, and every part follows it. Before you build, read prototypes/first-look/riya/ and its note.md and match its feel (in a part with no screen, its wording); tell your person how. Why: Clear, and it works on a phone",
    );
    expect(text).not.toContain('Zero');
    expect(text).not.toContain('Later');
    // The direction comes before Next, which stays the last line.
    expect(text.split('\n').at(-1)).toMatch(/^Next: /);
  });

  it('cuts the why last of all when brief is over budget', () => {
    const crowd = Array.from({ length: 40 }, (_, i) => ({
      ...entry(`T-${100 + i}`, 'riya', 'in-progress'),
      task: { ...entry(`T-${100 + i}`, 'riya', 'in-progress').task, title: `Feature ${i}` },
    }));
    const rounds: Round[] = [
      { ...firstLook, picked: 'riya', why: 'Clear, and it works on a phone' },
    ];
    const data = buildBrief(input({ board: board(crowd, rounds) }));
    const roomy = renderBrief(data, 2000);
    expect(roomy).toContain('Why: Clear');
    const tight = renderBrief(data, 120);
    expect(tight).toContain('read prototypes/first-look/riya/ and its note.md');
    expect(tight).not.toContain('Why: Clear');
    expect(estimateTokens(renderBrief(data, 500))).toBeLessThanOrEqual(500);
  });
});

describe('the note on the card', () => {
  it('drops a heading on the first line, which the card already says', () => {
    // As both fresh AIs wrote it in the real run (T-059).
    expect(noteText('# First look: Riya (web)\n\nI tried "tap, name, done".\n')).toBe(
      'I tried "tap, name, done".',
    );
    expect(noteText('I tried a tray.\r\n## Why\r\nPhones.')).toBe('I tried a tray.\nWhy\nPhones.');
    expect(noteText('#hashtag is not a heading')).toBe('#hashtag is not a heading');
  });
});
