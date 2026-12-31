// Checking .team/plan.yml (docs/SPEC.md section 13.4): every problem at once,
// each with its line; warnings that don't stop the plan; real task ids.

import { describe, expect, it } from 'vitest';
import { LanesError } from '../src/core/errors.js';
import { checkPlan, pathProblem, type PlanContext } from '../src/core/plan.js';
import { DEFAULT_SETTINGS, type Team } from '../src/core/team.js';

/** A team that has just run init: the leader, no lanes, no tasks. */
function newTeam(): Team {
  return {
    config: {
      version: 1,
      project: 'Campus Eats',
      lanes: [],
      shared: ['package.json'],
      settings: { ...DEFAULT_SETTINGS },
    },
    members: [{ id: 'shaurya', name: 'Shaurya Sanil', role: 'leader', emails: [] }],
    contracts: [],
  };
}

function context(overrides: Partial<PlanContext> = {}): PlanContext {
  return { team: newTeam(), taskIds: [], branchTaskIds: [], projectUntouched: true, ...overrides };
}

/** The example from SPEC section 13.3. */
const GOOD_PLAN = `version: 1
idea: A food ordering app for our campus canteen. Students order ahead and pick up.
stack: React + Vite, Express, PostgreSQL
members:
  - { id: shaurya, name: Shaurya Sanil, work: backend }
  - { id: riya, name: Riya Sharma, github: riya-s, work: "frontend, design" }
lanes:
  - id: web
    owners: [riya]
    paths: [src/pages/**, src/components/**]
    notes: Call the API only through src/api/client.ts.
  - id: api
    owners: [shaurya]
    paths: [server/**]
shared: [package.json, package-lock.json]
contracts:
  - name: api-menu
    provider: api
    consumers: [web]
    summary: GET /api/menu returns the day's dishes
    body: |
      GET /api/menu -> 200 [{ id, name, price, available }]
tasks:
  - ref: menu-api
    title: Menu API
    lane: api
    owner: shaurya
    goal: GET /api/menu returns today's dishes from the database.
    acceptance: [Returns JSON as in contracts/api-menu.md, Has a test]
    contracts: [api-menu]
  - ref: menu-page
    title: Menu page
    lane: web
    owner: riya
    goal: A page that lists today's dishes with their prices.
    acceptance: [Shows a loading state, Shows the dishes from GET /api/menu]
    depends_on: []
    contracts: [api-menu]
`;

/** The problem lines of a plan that fails, without the "has N problems" header. */
function problemsIn(text: string, ctx = context()): string[] {
  try {
    checkPlan(text, ctx);
  } catch (error) {
    expect(error).toBeInstanceOf(LanesError);
    const [, ...lines] = (error as LanesError).message.split('\n');
    return lines.map((line) => line.trim());
  }
  throw new Error('expected the plan to have problems');
}

describe('checkPlan: a good plan', () => {
  it('reads the example plan, ready to apply', () => {
    const { plan, newMembers, newShared, warnings } = checkPlan(GOOD_PLAN, context());

    expect(plan.idea).toContain('food ordering app');
    expect(plan.stack).toBe('React + Vite, Express, PostgreSQL');
    expect(newMembers).toEqual([
      { id: 'riya', name: 'Riya Sharma', github: 'riya-s', work: 'frontend, design' },
    ]);
    expect(newShared).toEqual(['package-lock.json']);
    expect(plan.lanes.map((lane) => [lane.id, lane.owners, lane.rules])).toEqual([
      ['web', ['riya'], []],
      ['api', ['shaurya'], []],
    ]);
    expect(plan.contracts[0]).toMatchObject({
      name: 'api-menu',
      provider: 'api',
      consumers: ['web'],
    });

    // Refs became real ids in order, and depends_on uses them.
    expect(plan.tasks.map((task) => [task.id, task.title, task.owner, task.dependsOn])).toEqual([
      ['T-001', 'Menu API', 'shaurya', []],
      ['T-002', 'Menu page', 'riya', []],
    ]);
    expect(plan.tasks[0]?.body).toBe(
      "Goal: GET /api/menu returns today's dishes from the database.\n" +
        'Acceptance:\n- Returns JSON as in contracts/api-menu.md\n- Has a test\n',
    );
    expect(warnings).toEqual([]);
  });

  it('gives ids after every task that exists, on main or on a branch', () => {
    const ctx = context({ taskIds: ['T-001', 'T-002'], branchTaskIds: ['T-007'] });
    const { plan } = checkPlan(GOOD_PLAN, ctx);
    expect(plan.tasks.map((task) => task.id)).toEqual(['T-008', 'T-009']);
  });

  it('lets a task depend on a task that already exists', () => {
    const text = GOOD_PLAN.replace('depends_on: []', 'depends_on: [T-002]');
    const { plan } = checkPlan(text, context({ taskIds: ['T-002'] }));
    expect(plan.tasks[1]?.dependsOn).toEqual(['T-002']);
  });

  it('reads the size, for plan apply to save', () => {
    const text = GOOD_PLAN.replace('stack:', 'size: normal\nstack:');
    expect(checkPlan(text, context()).plan.size).toBe('normal');
    expect(checkPlan(GOOD_PLAN, context()).plan.size).toBeUndefined();
  });

  it("lets a later task wait on someone else's, and a first task wait on your own", () => {
    // Riya's second task waits on Shaurya's API: by then she has the page to build.
    const text = GOOD_PLAN.replace(
      'tasks:\n',
      'tasks:\n  - ref: setup-db\n    title: Database\n    lane: api\n    owner: shaurya\n' +
        '    goal: The tables.\n    acceptance: [Has the dishes table]\n',
    )
      .replace(
        '    contracts: [api-menu]\n  - ref: menu-page',
        '    depends_on: [setup-db]\n    contracts: [api-menu]\n  - ref: menu-page',
      )
      .concat(
        '  - ref: order-page\n    title: Order page\n    lane: web\n    owner: riya\n' +
          '    goal: Order a dish.\n    acceptance: [Sends the order]\n    depends_on: [menu-api]\n',
      );
    const { plan } = checkPlan(text, context());
    expect(plan.tasks.map((task) => [task.title, task.dependsOn])).toEqual([
      ['Database', []],
      ['Menu API', ['T-001']],
      ['Menu page', []],
      ['Order page', ['T-002']],
    ]);
  });

  it('reads Windows line endings', () => {
    const { plan } = checkPlan(GOOD_PLAN.replace(/\n/g, '\r\n'), context());
    expect(plan.tasks).toHaveLength(2);
  });
});

describe('checkPlan: problems', () => {
  it('lists every problem with its line, in line order, and how to check again', () => {
    const text = GOOD_PLAN.replace('owners: [riya]', 'owners: [arjun]').replace(
      'lane: web',
      'lane: webb',
    );
    let error: LanesError | undefined;
    try {
      checkPlan(text, context());
    } catch (caught) {
      error = caught as LanesError;
    }
    expect(error?.message).toBe(
      '.team/plan.yml has 2 problems:\n' +
        '  line 9: lane "web": owner "arjun" isn\'t a member (members: riya, shaurya).\n' +
        '  line 33: task "Menu page": lane "webb" doesn\'t exist (lanes: api, web).',
    );
    expect(error?.fix).toBe('correct them in .team/plan.yml, then run: npx stayonlane plan check');
  });

  it('says where the YAML itself is broken', () => {
    expect(problemsIn('version: 1\nidea: [unclosed\nmembers: []\n')).toEqual([
      expect.stringMatching(/^line \d: this isn't valid YAML \(.+\)\.$/),
    ]);
    expect(problemsIn('')).toEqual([
      'line 1: the plan should be "key: value" lines, starting with: version: 1',
    ]);
  });

  it('catches unknown fields, so a typo is never dropped quietly', () => {
    const text = GOOD_PLAN.replace('depends_on: []', 'depends: []');
    expect(problemsIn(text)).toEqual([
      'line 37: task "Menu page": unknown field "depends" (fields: ref, title, lane, owner, goal, acceptance, depends_on, contracts).',
    ]);
  });

  it("won't let anyone's first task wait on someone else's", () => {
    // Shaurya's trial: the second person sat idle for 23 minutes waiting on the first.
    const text = GOOD_PLAN.replace('depends_on: []', 'depends_on: [menu-api]');
    expect(problemsIn(text)).toEqual([
      'line 37: task "Menu page": it\'s riya\'s first task and waits on "Menu API" (shaurya\'s): nobody\'s first task may wait on someone else. Let both build against a contract, or give riya another task first.',
    ]);
  });

  it('only takes the sizes there are', () => {
    const text = GOOD_PLAN.replace('stack:', 'size: huge\nstack:');
    expect(problemsIn(text)).toEqual([
      'line 3: the plan: "size" should be one of quick, normal, careful.',
    ]);
  });

  it('only lets a task depend on tasks listed above it', () => {
    const text = GOOD_PLAN.replace(
      'contracts: [api-menu]\n  - ref: menu-page',
      'contracts: [api-menu]\n    depends_on: [menu-page, nowhere, T-050]\n  - ref: menu-page',
    );
    expect(problemsIn(text)).toEqual([
      'line 31: task "Menu API": depends on "menu-page", which is listed below it; move "menu-page" above this task.',
      'line 31: task "Menu API": depends on "nowhere", which isn\'t a task in the plan.',
      'line 31: task "Menu API": depends on T-050, which doesn\'t exist.',
    ]);
  });

  it('checks paths, ids, lengths and missing fields', () => {
    const text = `version: 2
idea: An app
members: [{ id: Riya, name: Riya }]
lanes:
  - id: web
    owners: [shaurya]
    paths: ['src\\web\\**', /etc/**, ../other/**]
contracts:
  - { name: api, provider: nowhere, consumers: [web], summary: short }
tasks:
  - ref: page
    title: ${'x'.repeat(81)}
    lane: web
    goal: A page
    acceptance: []
`;
    expect(problemsIn(text)).toEqual([
      'line 1: the plan: "version" should be 1.',
      'line 3: member "Riya": id "Riya" can only use lowercase letters, digits and dashes.',
      'line 7: lane "web": path "src\\web\\**" uses "\\"; write paths with "/".',
      'line 7: lane "web": path "/etc/**" should be relative to the repo root (no leading "/" or drive letter).',
      'line 7: lane "web": path "../other/**" goes outside the repo ("..").',
      'line 9: contract "api": "body" is missing.',
      'line 9: contract "api": provider "nowhere" isn\'t a lane (lanes: web).',
      'line 12: task "' + 'x'.repeat(81) + '": "title" is longer than 80 characters (it has 81).',
      'line 15: task "' + 'x'.repeat(81) + '": "acceptance" needs at least one value.',
    ]);
  });

  it("won't add a lane or contract the team already has", () => {
    const team = newTeam();
    team.config.lanes.push({ id: 'web', owners: ['shaurya'], paths: ['web/**'], rules: [] });
    team.contracts.push({ name: 'api-menu', consumers: [] });
    expect(problemsIn(GOOD_PLAN, context({ team }))).toEqual([
      'line 8: lane "web": the team already has a lane called "web"; pick another id.',
      'line 17: contract "api-menu": the team already has a contract called "api-menu"; pick another name.',
    ]);
  });

  it('says when the AI has not filled in the plan yet', () => {
    const draft =
      'version: 1\nidea: An app\nmembers:\n  - { id: shaurya, name: Shaurya }\nlanes: []\ntasks: []\n';
    expect(problemsIn(draft)).toEqual([
      "line 5: the plan has no lanes and no tasks yet: your AI hasn't filled it in (it follows .team/plan-request.md).",
    ]);
  });

  it('counts problems past the first 20', () => {
    const tasks = Array.from(
      { length: 25 },
      (_, index) =>
        `  - { ref: t${index}, title: T${index}, lane: nowhere, goal: g, acceptance: [a] }`,
    ).join('\n');
    const lines = problemsIn(`version: 1\nidea: x\nmembers: []\ntasks:\n${tasks}\n`);
    expect(lines).toHaveLength(21);
    expect(lines.at(-1)).toBe('...and 5 more.');
  });
});

describe('checkPlan: warnings', () => {
  it("warns when a lane's folder isn't on main yet: the skeleton comes first", () => {
    const missing = checkPlan(GOOD_PLAN, context({ folders: new Set(['src']) })).warnings;
    expect(missing).toEqual([
      "lane web: src/pages isn't on main yet. Have your AI build the skeleton (see .team/plan-request.md) before you invite anyone.",
      "lane api: server isn't on main yet. Have your AI build the skeleton (see .team/plan-request.md) before you invite anyone.",
    ]);
    const built = new Set(['src', 'src/pages', 'server']);
    expect(checkPlan(GOOD_PLAN, context({ folders: built })).warnings).toEqual([]);
  });

  it('warns about overlaps, people without work, owners outside their lane and PROJECT.md', () => {
    const text = GOOD_PLAN.replace('paths: [server/**]', 'paths: [src/pages/admin/**]')
      .replace('owner: riya', 'owner: shaurya')
      .replace(
        '  - { id: riya, name: Riya Sharma',
        '  - { id: arjun, name: Arjun Mehta }\n  - { id: riya, name: Riya Sharma',
      );
    const { warnings } = checkPlan(text, context({ projectUntouched: false }));
    expect(warnings).toEqual([
      "lane api may overlap lane web (src/pages/**, src/components/**). Files in both would belong to both lanes; adjust the paths in .team/plan.yml if that's not intended.",
      'arjun owns no lane and has no tasks in this plan.',
      'riya has no tasks in this plan.',
      'shaurya doesn\'t own lane web, so their commits there will count as outside their lane. To make them an owner, add them to "owners" of lane web in .team/plan.yml.',
      ".team/PROJECT.md already has your own text, so plan apply leaves it alone (the idea and stack aren't copied in).",
    ]);
  });

  it('warns about a task file over its budget', () => {
    const team = newTeam();
    team.config.settings.budgets = { task: 40 };
    const { warnings } = checkPlan(GOOD_PLAN, context({ team }));
    expect(warnings).toContain(
      'task T-001 (Menu API): its file is over the 40-token budget; shorten the goal or acceptance.',
    );
  });
});

describe('pathProblem', () => {
  it('accepts relative POSIX paths and globs', () => {
    expect(pathProblem('src/**')).toBeNull();
    expect(pathProblem('package.json')).toBeNull();
    expect(pathProblem('src/{a,b}/*.ts')).toBeNull();
    expect(pathProblem('C:/code/**')).toMatch(/relative/);
  });
});
