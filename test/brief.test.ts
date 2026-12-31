import { describe, expect, it } from 'vitest';
import type { Board, BoardTask, TaskState } from '../src/core/board.js';
import { buildBrief, readTaskBody, renderBrief, type BriefInput } from '../src/core/brief.js';
import { DEFAULT_BUDGETS } from '../src/core/budgets.js';
import { formatAge } from '../src/core/staleness.js';
import { renderStatus } from '../src/core/status.js';
import { DEFAULT_SETTINGS, type Member, type Team } from '../src/core/team.js';
import type { Task } from '../src/core/tasks.js';
import { estimateTokens } from '../src/core/text.js';

const member = (id: string, name: string, role: Member['role'] = 'member'): Member => ({
  id,
  name,
  role,
  emails: [],
});

/** The team from the brief example in docs/SPEC.md section 6.2. */
const team: Team = {
  config: {
    version: 1,
    project: 'Campus Eats',
    lanes: [
      {
        id: 'auth',
        owners: ['riya'],
        paths: ['src/pages/login/**', 'src/components/auth/**'],
        home: 'src/components/auth',
        rules: ['Frontend', 'Naming'],
        notes: 'Use the useAuth() hook.',
      },
      { id: 'ui', owners: ['arjun', 'meera'], paths: ['src/ui/**'], rules: [] },
    ],
    shared: ['package.json', 'src/router.tsx'],
    settings: DEFAULT_SETTINGS,
  },
  members: [
    member('shaurya', 'Shaurya', 'leader'),
    member('riya', 'Riya'),
    member('arjun', 'Arjun'),
    member('meera', 'Meera'),
  ],
  contracts: [{ name: 'api-auth', consumers: [], summary: 'POST /api/login -> { token }' }],
};

function entry(
  id: string,
  title: string,
  state: TaskState,
  owner?: string,
  extra: Partial<Task> = {},
): BoardTask {
  const fileName = `${id}-${title.toLowerCase().replace(/ /g, '-')}.md`;
  const task: Task = {
    id,
    title,
    lane: 'ui',
    status: state === 'in-review' ? 'done' : state,
    dependsOn: [],
    contracts: [],
    body: 'Goal: something.',
    ...(owner !== undefined && { owner }),
    ...extra,
  };
  const onBranch = state === 'in-progress' || state === 'in-review';
  return {
    task,
    state,
    fileName,
    branch: onBranch ? `lanes/${owner}` : null,
    onMain: task,
    lastCommitAt: null,
    lastCommitSubject: null,
  };
}

const fetchedAt = new Date('2026-12-04T10:00:00Z');
const twoHoursLater = new Date('2026-12-04T12:00:00Z');

function makeBoard(tasks: BoardTask[]): Board {
  return { tasks, mainRev: 'abc', fetchedAt, warnings: [] };
}

const login = entry('T-012', 'Login page', 'in-progress', 'riya', {
  lane: 'auth',
  dependsOn: ['T-009'],
  contracts: ['api-auth'],
  body:
    'Goal: Email + password login form that calls POST /api/login.\n' +
    'Acceptance:\n- shows validation errors inline\n- stores token per api-auth\n',
});

const exampleBoard = makeBoard([
  entry('T-009', 'Signup API', 'done', 'riya', { lane: 'auth' }),
  entry('T-010', 'Navbar', 'in-progress', 'arjun'),
  login,
  entry('T-014', 'Dashboard', 'in-review', 'meera'),
  entry('T-015', 'Profile', 'todo', 'riya', { lane: 'auth' }),
]);

function input(overrides: Partial<BriefInput> = {}): BriefInput {
  return {
    team,
    me: team.members[1] as Member,
    board: exampleBoard,
    branch: 'lanes/riya',
    news: ['RULES.md (Naming)', 'new task T-015 for you'],
    now: twoHoursLater,
    ...overrides,
  };
}

describe('brief', () => {
  it('prints the example from docs/SPEC.md section 6.2, well under budget', () => {
    const text = renderBrief(buildBrief(input()), DEFAULT_BUDGETS.brief);
    expect(text).toBe(
      [
        'You: Riya (riya) | lanes: auth | branch: lanes/riya',
        'Task T-012 Login page [in-progress]',
        '  Goal: Email + password login form that calls POST /api/login.',
        '  Acceptance: shows validation errors inline; stores token per api-auth',
        '  Depends on: T-009 Signup API [done]',
        'Your files: src/pages/login/**, src/components/auth/**',
        'Shared files (minimal edits, add "shared: <file>" to commit): package.json, src/router.tsx',
        'Contracts: api-auth (POST /api/login -> { token }) at .team/contracts/api-auth.md',
        'Rules: .team/RULES.md sections Frontend, Naming. Lane notes: src/components/auth/AGENTS.md',
        'Teammates (as of last fetch: 2h ago; refresh: npx stayonlane sync):',
        '  Arjun T-010 Navbar [in-progress] | Meera T-014 Dashboard [in review]',
        'News from your team: RULES.md (Naming); new task T-015 for you',
        'Next: commit as "T-012: <what>" (extras your person wants on their part go in too); when it\'s finished, or your person says "share it": `npx stayonlane done`.',
      ].join('\n'),
    );
    expect(estimateTokens(text)).toBeLessThanOrEqual(250);
  });

  it("says how much checking the project's size asks for, after the rules", () => {
    const quick = {
      ...team,
      config: { ...team.config, settings: { ...DEFAULT_SETTINGS, size: 'quick' as const } },
    };
    const lines = renderBrief(buildBrief(input({ team: quick })), DEFAULT_BUDGETS.brief).split(
      '\n',
    );
    const rules = lines.findIndex((line) => line.startsWith('Rules: '));
    expect(lines[rules + 1]).toBe(
      'Checks (quick): Build it and try it once. No test suite, extra reviewer or screen-size checks unless the acceptance asks for them.',
    );
    // Even on a tiny budget: it's what keeps a small project small.
    expect(renderBrief(buildBrief(input({ team: quick })), 50)).toContain('Checks (quick): ');
    // A team from before sizes has no Checks line.
    expect(renderBrief(buildBrief(input()), DEFAULT_BUDGETS.brief)).not.toContain('Checks');
  });

  it('with two tasks started, is about the newest and names the other', () => {
    const extra = entry('T-020', 'Photo gallery', 'in-progress', 'riya', { lane: 'auth' });
    const data = buildBrief(input({ board: makeBoard([...exampleBoard.tasks, extra]) }));
    expect(data.current?.id).toBe('T-020');
    const text = renderBrief(data, DEFAULT_BUDGETS.brief);
    expect(text).toContain('  Also started: T-012 Login page');
    expect(text).toContain('`npx stayonlane done T-020`');
  });

  it('off the task branch, your only task in progress is still current', () => {
    const data = buildBrief(input({ branch: 'main' }));
    expect(data.current?.id).toBe('T-012');
    expect(data.next).toBe('Next: npx stayonlane start T-012   (switches to your branch)');
  });

  it('lists your tasks when there is no single current one', () => {
    const board = makeBoard([entry('T-015', 'Profile', 'todo', 'riya', { lane: 'auth' })]);
    const data = buildBrief(input({ board, branch: 'main' }));
    expect(data.current).toBeNull();
    expect(data.yourTasks.map((task) => task.id)).toEqual(['T-015']);
    expect(data.next).toBe('Next: npx stayonlane start T-015');
  });

  it('offers free tasks in your lanes when you have none, else asks what your person wants', () => {
    const free = makeBoard([
      entry('T-020', 'Logout', 'todo', undefined, { lane: 'auth' }),
      entry('T-021', 'Theme', 'todo', undefined, { lane: 'ui' }),
    ]);
    const data = buildBrief(input({ board: free, branch: 'main' }));
    expect(data.freeTasks.map((task) => task.id)).toEqual(['T-020']);
    expect(data.next).toBe('Next: npx stayonlane start T-020');

    const empty = buildBrief(input({ board: makeBoard([]), branch: 'main' }));
    // Their part is theirs: no leader has to think of a task first.
    expect(empty.next).toBe(
      'Next: ask your person what they\'d like to add to their part, then: npx stayonlane start "<what, in a few words>"',
    );
  });

  it('tells a leader with nothing to do to add a task, not to ask themselves', () => {
    const leader = team.members.find((member) => member.role === 'leader') as Member;
    const data = buildBrief(input({ me: leader, board: makeBoard([]), branch: 'main' }));
    expect(data.next).toBe(
      'Next: add a task: npx stayonlane task new "<title>" --lane <lane>   (or plan the work: npx stayonlane plan)',
    );
  });

  it('cuts teammates first, then the task details (pointing to the file), to fit the budget', () => {
    const crowd = Array.from({ length: 30 }, (_, i) =>
      entry(`T-${100 + i}`, `Feature number ${i}`, 'in-progress', 'arjun'),
    );
    const longLogin: BoardTask = {
      ...login,
      task: {
        ...login.task,
        body: `Goal: ${'a very detailed goal '.repeat(30)}\nAcceptance:\n- x`,
      },
    };
    const board = makeBoard([entry('T-009', 'Signup API', 'done', 'riya'), longLogin, ...crowd]);
    const data = buildBrief(input({ board }));

    const roomy = renderBrief(data, 2000);
    expect(roomy).toContain('Arjun T-129');

    const tight = renderBrief(data, 300);
    expect(estimateTokens(tight)).toBeLessThanOrEqual(300);
    expect(tight).toContain('+27 more: see status');
    expect(tight).toContain('  Full task: .team/tasks/T-012-login-page.md');
    expect(tight).not.toContain('News from your team');
    // The parts that tell you what to do are never cut.
    expect(tight).toContain('Next: commit as "T-012: <what>"');
  });
});

describe('readTaskBody', () => {
  it('reads the goal and acceptance bullets', () => {
    expect(
      readTaskBody('Goal: Login.\nAcceptance:\n- errors inline\n* remembers me\n\nNotes...'),
    ).toEqual({ goal: 'Login.', acceptance: ['errors inline', 'remembers me'] });
    expect(readTaskBody('Just some notes')).toEqual({ goal: null, acceptance: [] });
  });
});

describe('formatAge', () => {
  it.each([
    [30_000, 'just now'],
    [5 * 60_000, '5m ago'],
    [2 * 3_600_000 + 59 * 60_000, '2h ago'],
    [3 * 86_400_000, '3d ago'],
  ])('%i ms -> %s', (elapsed, text) => {
    expect(formatAge(new Date(0), new Date(elapsed))).toBe(text);
  });
});

describe('status', () => {
  it('shows progress, groups the board, counts done tasks and says who does what', () => {
    const text = renderStatus({ team, board: exampleBoard, now: twoHoursLater, all: false });
    expect(text).toBe(
      [
        'Campus Eats (as of last fetch: 2h ago; refresh: npx stayonlane sync)',
        'Progress: 1 of 5 tasks done | auth 1/3, ui 0/2',
        '',
        'To do (1)',
        '  T-015  Profile     auth  riya',
        'In progress (2)',
        '  T-010  Navbar      ui    arjun',
        '  T-012  Login page  auth  riya',
        'In review (1)',
        '  T-014  Dashboard   ui    meera',
        'Done: 1 task (add --all to list them)',
        '',
        'People',
        '  Shaurya (leader)  -     nothing in progress',
        '  Riya              auth  T-012 in progress',
        '  Arjun             ui    T-010 in progress',
        '  Meera             ui    T-014 in review',
      ].join('\n'),
    );
    const all = renderStatus({ team, board: exampleBoard, now: twoHoursLater, all: true });
    expect(all).toContain('Done (1)\n  T-009  Signup API  auth  riya');
  });

  it("shows each task's last commit, and nudges about tasks that went quiet", () => {
    const hoursAgo = (hours: number) => new Date(twoHoursLater.getTime() - hours * 3_600_000);
    const board = makeBoard([
      { ...entry('T-010', 'Navbar', 'in-progress', 'arjun'), lastCommitAt: hoursAgo(4 * 24) },
      { ...login, lastCommitAt: hoursAgo(0.5) },
      entry('T-015', 'Profile', 'todo', 'meera'),
    ]);
    const text = renderStatus({ team, board, now: twoHoursLater, all: false });
    expect(text).toContain(
      "  T-010  Navbar      ui    arjun  no commits for 4 days: ask if they're stuck",
    );
    expect(text).toContain('  T-012  Login page  auth  riya   last commit 30m ago');
    expect(text).toContain('  Riya              auth  T-012 in progress, last commit 30m ago');
    expect(text).toContain('  Arjun             ui    T-010 in progress, no commits for 4 days');
    expect(text).toContain('  Meera             ui    nothing in progress (1 to do)');
    expect(text).toContain('Progress: 0 of 3 tasks done | auth 0/1, ui 0/2');

    // A hackathon team can make "quiet" much shorter.
    const hackathon: Team = {
      ...team,
      config: { ...team.config, settings: { ...DEFAULT_SETTINGS, quietAfterHours: 6 } },
    };
    const sevenHours = makeBoard([{ ...login, lastCommitAt: hoursAgo(7) }]);
    expect(
      renderStatus({ team: hackathon, board: sevenHours, now: twoHoursLater, all: false }),
    ).toContain("riya  no commits for 7 hours: ask if they're stuck");
    expect(renderStatus({ team, board: sevenHours, now: twoHoursLater, all: false })).toContain(
      'riya  last commit 7h ago',
    );
  });

  it('says so when there are no tasks yet', () => {
    const text = renderStatus({ team, board: makeBoard([]), now: twoHoursLater, all: false });
    expect(text.split('\n')[1]).toBe('Progress: no tasks yet');
  });
});
