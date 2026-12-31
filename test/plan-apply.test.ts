// Applying a plan (docs/SPEC.md section 13.5), end to end: a real little
// team with a shared remote. The leader's "AI" (this test) writes plan.yml,
// and one team commit must land on main with everything in it.

import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyPlan, checkPlanDraft } from '../src/core/ops/plan.js';
import { PLAN_FILE, PLAN_REQUEST_FILE } from '../src/core/paths.js';
import { openRepo } from '../src/core/repo.js';
import { gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;

const PLAN = `version: 1
idea: A food ordering app for our campus canteen.
stack: React + Vite, Express
members:
  - { id: shaurya, name: Shaurya, work: backend }
  - { id: riya, name: Riya Sharma, github: riya-s, work: frontend }
lanes:
  - id: web
    owners: [riya]
    paths: [src/pages/**]
    notes: Call the API only through src/api/client.ts.
  - id: api
    owners: [shaurya]
    paths: [server/**]
shared: [package.json]
contracts:
  - name: api-menu
    provider: api
    consumers: [web]
    summary: GET /api/menu returns the day's dishes
    body: |
      GET /api/menu -> 200 [{ id, name, price }]
tasks:
  - ref: menu-api
    title: Menu API
    lane: api
    owner: shaurya
    goal: GET /api/menu returns today's dishes.
    acceptance: [Returns JSON as in contracts/api-menu.md]
    contracts: [api-menu]
  - ref: menu-page
    title: Menu page
    lane: web
    owner: riya
    goal: A page that lists today's dishes.
    acceptance: [Shows the dishes from GET /api/menu]
    depends_on: []
`;

/** A file as it is on the remote's main: what every teammate gets. */
const onMain = (file: string) => gitIn(world.remote, 'show', `main:${file}`);

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

beforeAll(async () => {
  world = await createWorld();
  const init = await runCli(
    world.leader,
    ...['init', '--yes', '--project', 'Campus Eats', '--member', 'shaurya', '--name', 'Shaurya'],
  );
  expect(init.code, init.stderr).toBe(0);
});

afterAll(async () => {
  await world.cleanup();
});

describe('plan apply', () => {
  it('says how to start when there is no plan yet', async () => {
    await expect(checkPlanDraft(await openRepo(world.leader))).rejects.toMatchObject({
      message: "there's no plan yet (.team/plan.yml).",
      fix: expect.stringContaining('npx stayonlane plan'),
    });
  });

  it('checks against main without applying anything', async () => {
    await writeRepoFile(world.leader, PLAN_FILE, PLAN);
    const { project, check } = await checkPlanDraft(await openRepo(world.leader));
    expect(project).toBe('Campus Eats');
    expect(check.plan.tasks.map((task) => task.id)).toEqual(['T-001', 'T-002']);
    expect(await gitIn(world.remote, 'log', '-1', '--format=%s', 'main')).toBe(
      'team: set up stayonlane for Campus Eats',
    );
  });

  it('catches a clash with main that changed since the plan was written', async () => {
    // Someone else adds lane "web" to main; the leader's clone doesn't have it yet.
    await gitIn(world.arjun, 'pull', '-q');
    const teamFile = path.join(world.arjun, '.team', 'team.yml');
    const team = await readFile(teamFile, 'utf8');
    await writeRepoFile(
      world.arjun,
      '.team/team.yml',
      team.replace('lanes: []', 'lanes:\n  - id: web\n    owners: [shaurya]\n    paths: [web/**]'),
    );
    await gitIn(world.arjun, 'commit', '-q', '-am', 'team: add lane web');
    await gitIn(world.arjun, 'push', '-q');

    await expect(applyPlan(await openRepo(world.leader))).rejects.toThrow(
      'the team already has a lane called "web"',
    );
    // Nothing was saved, and the plan is still there to fix.
    expect(await exists(path.join(world.leader, PLAN_FILE))).toBe(true);

    // Put main back the way it was, for the next test.
    await gitIn(world.arjun, 'revert', '--no-edit', 'HEAD');
    await gitIn(world.arjun, 'push', '-q');
  });

  it('makes one team commit with everything, and deletes the drafts', async () => {
    await writeRepoFile(world.leader, PLAN_REQUEST_FILE, '# For your AI\n');
    const result = await applyPlan(await openRepo(world.leader));
    expect(result.outcome?.kind).toBe('pushed');
    expect(result.check.warnings).toEqual([]);

    expect(await gitIn(world.remote, 'log', '-1', '--format=%s', 'main')).toBe(
      'team: apply plan (1 new member, 2 lanes, 1 contract, 2 tasks)',
    );
    expect(await onMain('.team/members/riya.yml')).toBe(
      'name: Riya Sharma\nrole: member\nemails: []\ngithub: riya-s',
    );
    const team = await onMain('.team/team.yml');
    expect(team).toContain(
      'lanes:\n' +
        '  - id: web\n    owners: [riya]\n    paths: [src/pages/**]\n' +
        '    notes: Call the API only through src/api/client.ts.\n' +
        '  - id: api\n    owners: [shaurya]\n    paths: [server/**]\n',
    );
    expect(team).toMatch(/shared: \[.*package\.json.*\]/);
    expect(await onMain('.team/contracts/api-menu.md')).toBe(
      '---\nname: api-menu\nprovider: api\nconsumers: [web]\n' +
        "summary: GET /api/menu returns the day's dishes\n---\n" +
        'GET /api/menu -> 200 [{ id, name, price }]',
    );
    expect(await onMain('.team/tasks/T-002-menu-page.md')).toBe(
      '---\nid: T-002\ntitle: Menu page\nlane: web\nowner: riya\nstatus: todo\n---\n' +
        "Goal: A page that lists today's dishes.\nAcceptance:\n- Shows the dishes from GET /api/menu",
    );
    expect(await onMain('.team/PROJECT.md')).toBe(
      '# Campus Eats\n\nA food ordering app for our campus canteen.\n\n' +
        '## Stack\n- React + Vite, Express\n\n## Goals\n-',
    );
    // The lane with notes gets its own small AGENTS.md, as with lane add.
    expect(await onMain('src/pages/AGENTS.md')).toContain('src/api/client.ts');

    expect(await exists(path.join(world.leader, PLAN_FILE))).toBe(false);
    expect(await exists(path.join(world.leader, PLAN_REQUEST_FILE))).toBe(false);
  });

  it('lets the new teammate join and see their task', async () => {
    const join = await runCli(world.riya, 'join', 'riya');
    expect(join.code, join.stderr).toBe(0);
    const brief = await runCli(world.riya, 'brief');
    expect(brief.code, brief.stderr).toBe(0);
    expect(brief.stdout).toContain('T-002');
  });

  it('is for leaders only', async () => {
    await writeRepoFile(world.riya, PLAN_FILE, PLAN);
    await expect(applyPlan(await openRepo(world.riya))).rejects.toThrow(
      'only team leaders can apply a plan.',
    );
  });
});
