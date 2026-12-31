// `stayonlane plan check` and `plan apply` as people (and AIs) see them
// (docs/SPEC.md sections 13.1 and 13.5): the built CLI, its exact words,
// and its exit codes.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLAN_FILE } from '../src/core/paths.js';
import { gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;

const PLAN = `version: 1
idea: A food ordering app for our campus canteen.
members:
  - { id: shaurya, name: Shaurya, work: backend }
  - { id: riya, name: Riya Sharma, work: frontend }
lanes:
  - id: web
    owners: [riya]
    paths: [src/pages/**]
  - id: api
    owners: [shaurya]
    paths: [server/**]
shared: [package.json]
contracts:
  - name: api-menu
    provider: api
    consumers: [web]
    summary: GET /api/menu returns the day's dishes
    body: GET /api/menu -> 200 [{ id, name, price }]
tasks:
  - { ref: menu-api, title: Menu API, lane: api, owner: shaurya, goal: Serve the menu., acceptance: [Has a test] }
  - ref: menu-page
    title: Menu page
    lane: web
    owner: riya
    goal: List the dishes.
    acceptance: [Shows the dishes]
    depends_on: []
`;

const SUMMARY = [
  'Plan for Campus Eats: 1 new member, 2 lanes, 1 contract, 2 tasks',
  'New members',
  '  riya   Riya Sharma',
  'Lanes',
  '  web   riya      src/pages/**',
  '  api   shaurya   server/**',
  'Shared: package.json',
  'Contracts',
  "  api-menu   api -> web   GET /api/menu returns the day's dishes",
  'Tasks',
  '  T-001   Menu API    api   shaurya',
  '  T-002   Menu page   web   riya',
].join('\n');

const lastCommitOnMain = () => gitIn(world.remote, 'log', '-1', '--format=%s', 'main');

beforeAll(async () => {
  world = await createWorld();
  const init = await runCli(
    world.leader,
    ...['init', '--yes', '--project', 'Campus Eats', '--member', 'shaurya', '--name', 'Shaurya'],
  );
  expect(init.code, init.stderr).toBe(0);
  // Without a terminal, init doesn't ask: it names plan as the first next step.
  expect(init.stdout).toContain('  1. Plan the work:  npx stayonlane plan');
  // The leader's AI builds the skeleton before the plan is applied (SPEC 18.2).
  await writeRepoFile(world.leader, 'src/pages/index.ts', 'export {};\n');
  await writeRepoFile(world.leader, 'server/index.ts', 'export {};\n');
  await gitIn(world.leader, 'add', 'src', 'server');
  await gitIn(world.leader, 'commit', '-q', '-m', 'setup: skeleton');
  await gitIn(world.leader, 'push', '-q');
});

afterAll(async () => {
  await world.cleanup();
});

describe('plan check', () => {
  it('prints the summary and OK, and writes nothing', async () => {
    await writeRepoFile(world.leader, PLAN_FILE, PLAN);
    const result = await runCli(world.leader, 'plan', 'check');
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      `${SUMMARY}\nOK: the plan is ready. Your leader applies it with: npx stayonlane plan apply\n`,
    );
    expect(await lastCommitOnMain()).toBe('setup: skeleton');
  });

  it('lists the problems, with the fix, and exits 1', async () => {
    await writeRepoFile(world.leader, PLAN_FILE, PLAN.replace('lane: web', 'lane: webb'));
    const result = await runCli(world.leader, 'plan', 'check');
    expect(result.code).toBe(1);
    expect(result.stderr).toBe(
      'Error: .team/plan.yml has a problem:\n' +
        '  line 24: task "Menu page": lane "webb" doesn\'t exist (lanes: api, web).\n' +
        'Fix: correct it in .team/plan.yml, then run: npx stayonlane plan check\n',
    );
    await writeRepoFile(world.leader, PLAN_FILE, PLAN);
  });

  it('refuses words it does not know', async () => {
    expect((await runCli(world.leader, 'plan', 'nope')).code).toBe(2);
    expect((await runCli(world.leader, 'plan', 'check', '--yes')).code).toBe(2);
  });
});

describe('plan apply', () => {
  it('shows the summary, then needs --yes when no one can answer', async () => {
    const result = await runCli(world.leader, 'plan', 'apply');
    expect(result.code).toBe(2);
    expect(result.stdout).toBe(`${SUMMARY}\n`);
    expect(result.stderr).toBe(
      "Error: plan apply asks before it commits, and there's no terminal to ask in.\n" +
        'Fix: npx stayonlane plan apply --yes   (after reading the summary above)\n',
    );
    expect(await lastCommitOnMain()).toBe('setup: skeleton');
  });

  it('applies it with --yes, and says what is next', async () => {
    const result = await runCli(world.leader, 'plan', 'apply', '--yes');
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      `${SUMMARY}\n` +
        'Applied the plan for Campus Eats.\n' +
        'Shared with the team (pushed to main).\n' +
        '\n' +
        // The plan added a teammate, so the leader gets the message to send them.
        'Send each person their own message:\n' +
        '\n' +
        '--- To Riya Sharma ---\n' +
        "Hi Riya Sharma, you're in the Campus Eats team. Two steps:\n" +
        `1. Get the repo: git clone ${world.remote}\n` +
        '2. Open TODO.md in it, find your name, and paste its prompt into your AI.\n' +
        '--- end ---\n' +
        '\n' +
        "See your team's board in your browser:  npx stayonlane ui\n",
    );
    expect(await lastCommitOnMain()).toBe(
      'team: apply plan (1 new member, 2 lanes, 1 contract, 2 tasks)',
    );
    // The same commit lists Riya's first task in TODO.md, where her message points.
    const todo = await gitIn(world.remote, 'show', 'main:TODO.md');
    expect(todo).toContain('## Riya Sharma\n\nYour part: web (src/pages/**)');
    expect(todo).toContain('- Next: T-002 Menu page. List the dishes.');
  });

  it('says how to start once the plan is used up', async () => {
    const result = await runCli(world.leader, 'plan', 'apply', '--yes');
    expect(result.code).toBe(1);
    expect(result.stderr).toBe(
      "Error: there's no plan yet (.team/plan.yml).\n" +
        'Fix: npx stayonlane plan   (it asks about your project and group, then writes the plan for your AI)\n',
    );
  });
});
