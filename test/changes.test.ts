import { describe, expect, it } from 'vitest';
import type { Board, BoardTask, TaskState } from '../src/core/board.js';
import {
  capLines,
  changedSections,
  describeRoundChanges,
  describeTaskChanges,
} from '../src/core/changes.js';
import type { Round } from '../src/core/prototypes.js';
import { DEFAULT_SETTINGS, type Member, type Team } from '../src/core/team.js';

const riya: Member = { id: 'riya', name: 'Riya', role: 'member', emails: [] };
const team: Team = {
  config: { version: 1, project: 'Demo', lanes: [], shared: [], settings: DEFAULT_SETTINGS },
  members: [riya, { id: 'arjun', name: 'Arjun', role: 'member', emails: [] }],
  contracts: [],
};

function entry(id: string, title: string, state: TaskState, owner?: string): BoardTask {
  return {
    task: {
      id,
      title,
      lane: 'ui',
      status: state === 'in-review' ? 'done' : state,
      dependsOn: [],
      contracts: [],
      body: '',
      ...(owner !== undefined && { owner }),
    },
    state,
    fileName: `${id}.md`,
    branch: null,
    onMain: null,
    lastCommitAt: null,
    lastCommitSubject: null,
  };
}

const board = (tasks: BoardTask[], rounds: Round[] = []): Board => ({
  tasks,
  mainRev: null,
  rounds,
  fetchedAt: null,
  warnings: [],
});

describe('describeTaskChanges', () => {
  it('describes new tasks, claims, reviews, merges and reassignments', () => {
    const before = board([
      entry('T-001', 'Login', 'todo', 'arjun'),
      entry('T-002', 'Navbar', 'in-progress', 'arjun'),
      entry('T-003', 'Footer', 'in-review', 'arjun'),
      entry('T-004', 'Theme', 'todo', 'arjun'),
      entry('T-005', 'Search', 'in-progress', 'arjun'),
      entry('T-006', 'Same', 'todo'),
    ]);
    const after = board([
      entry('T-001', 'Login', 'in-progress', 'arjun'),
      entry('T-002', 'Navbar', 'in-review', 'arjun'),
      entry('T-003', 'Footer', 'done', 'arjun'),
      entry('T-004', 'Theme', 'todo', 'riya'),
      entry('T-005', 'Search', 'todo', 'arjun'),
      entry('T-006', 'Same', 'todo'),
      entry('T-007', 'Profile', 'todo', 'riya'),
      entry('T-008', 'Old', 'done', 'riya'),
      entry('T-009', 'Cart', 'todo', 'arjun'),
      entry('T-010', 'Map', 'todo'),
    ]);
    expect(describeTaskChanges(before, after, riya, team)).toEqual([
      'Arjun started T-001 Login',
      'T-002 Navbar is in review (Arjun)',
      'T-003 Footer is done (Arjun)',
      'T-004 Theme is now yours',
      'T-005 Search is open again',
      'new task T-007 Profile for you',
      'new task T-009 Cart for Arjun',
      'new task T-010 Map (no owner yet)',
    ]);
  });
});

describe('describeRoundChanges', () => {
  const round = (slug: string, title: string, picked?: string): Round => ({
    slug,
    title,
    members: ['riya', 'arjun'],
    brief: '',
    ...(picked !== undefined && { picked }),
  });

  it('says when a round gets its direction, or the direction changes', () => {
    const before = board([], [round('first-look', 'First look'), round('menus', 'Menus', 'riya')]);
    const after = board(
      [],
      [
        round('first-look', 'First look', 'arjun'),
        round('menus', 'Menus', 'riya'),
        round('later', 'Later'),
      ],
    );
    expect(describeRoundChanges(before, after, riya, team)).toEqual([
      "Direction (First look): the team picked Arjun's prototype",
    ]);
    const changed = board([], [round('menus', 'Menus', 'riya')]);
    expect(
      describeRoundChanges(board([], [round('menus', 'Menus', 'arjun')]), changed, riya, team),
    ).toEqual(['Direction (Menus) changed: the team picked your prototype']);
  });
});

describe('describeTaskChanges: tasks that waited', () => {
  const waiting = (id: string, state: TaskState, dependsOn: string[]): BoardTask => {
    const e = entry(id, 'Mine', state, 'riya');
    return { ...e, task: { ...e.task, dependsOn } };
  };

  it('says which of your tasks can start, or what they still wait on', () => {
    // T-001 gets merged; T-003 (Riya's) is the same before and after.
    const changes = (mine: BoardTask, me: Member | null = riya) =>
      describeTaskChanges(
        board([entry('T-001', 'API', 'in-review', 'arjun'), entry('T-002', 'DB', 'todo'), mine]),
        board([entry('T-001', 'API', 'done', 'arjun'), entry('T-002', 'DB', 'todo'), mine]),
        me,
        team,
      );
    expect(changes(waiting('T-003', 'todo', ['T-001']))).toEqual([
      'T-001 API is done (Arjun; your T-003 can start now)',
    ]);
    expect(changes(waiting('T-003', 'todo', ['T-001', 'T-002']))).toEqual([
      'T-001 API is done (Arjun; your T-003 still waits on T-002)',
    ]);
    expect(changes(waiting('T-003', 'in-progress', ['T-001']))).toEqual([
      'T-001 API is done (Arjun; your T-003 was waiting on it)',
    ]);
    // Without a "you" (not joined), there's no "your" to tell.
    expect(changes(waiting('T-003', 'todo', ['T-001']), null)).toEqual([
      'T-001 API is done (Arjun)',
    ]);
  });
});

describe('changedSections', () => {
  it('names added, changed and removed sections', () => {
    const before = '# Rules\n## Naming\ncamelCase\n## Git\nsmall commits\n## Old\nx\n';
    const after = '# Rules\n## Naming\nkebab-case\n## Git\nsmall commits\n## New\ny\n';
    expect(changedSections(before, after)).toEqual(['Naming', 'Old', 'New']);
    expect(changedSections(before, before.replace(/\n/g, '\r\n'))).toEqual([]);
  });
});

describe('capLines', () => {
  it('keeps at most 10 lines', () => {
    const lines = Array.from({ length: 14 }, (_, i) => `line ${i}`);
    const capped = capLines(lines, 'npx stayonlane status');
    expect(capped).toHaveLength(10);
    // The newest lines stay: those are the ones nobody has heard yet.
    expect(capped[0]).toBe('...5 older (npx stayonlane status)');
    expect(capped[9]).toBe(lines.at(-1));
    expect(capLines(['a'], 'x')).toEqual(['a']);
  });
});
