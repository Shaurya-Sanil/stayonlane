// A right start, end to end (docs/SPEC.md section 19): the plan waits for the
// leader's OK on the board, their words reach their AI, the skeleton comes
// before any message, and the report exists only once the leader asks.
// The board here is a real `ui` server, and its buttons are real requests.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Snapshot } from '../src/core/snapshot-types.js';
import { waitForPlanAnswer } from '../src/core/ops/plan.js';
import { PLAN_FILE } from '../src/core/paths.js';
import { openRepo } from '../src/core/repo.js';
import { startUiServer, TOKEN_HEADER, type UiServer } from '../src/ui/server.js';
import { gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

const PLAN = `version: 1
idea: A food ordering app for our campus canteen.
members:
  - { id: shaurya, name: Shaurya }
  - { id: riya, name: Riya Sharma, github: riya-s }
lanes:
  - id: web
    owners: [riya]
    paths: [src/pages/**]
  - id: api
    owners: [shaurya]
    paths: [server/**]
tasks:
  - ref: menu-page
    title: Menu page
    lane: web
    owner: riya
    goal: List the dishes.
    acceptance: [Shows the dishes]
contracts:
  - name: menu
    provider: api
    consumers: [web]
    summary: GET /menu -> dishes
    body: GET /menu
`;

let world: World;
let board: UiServer;

async function cli(...args: string[]) {
  const result = await runCli(world.leader, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result.stdout;
}

async function snapshot(): Promise<Snapshot> {
  const response = await fetch(`${board.url}api/snapshot`, {
    headers: { [TOKEN_HEADER]: board.token },
  });
  return (await response.json()) as Snapshot;
}

async function press(route: string, body: unknown = {}) {
  const response = await fetch(`${board.url}api/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [TOKEN_HEADER]: board.token },
    body: JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

beforeAll(async () => {
  world = await createWorld();
  await cli('init', '--yes', '--project', 'Campus Eats', '--member', 'shaurya');
  await writeRepoFile(world.leader, PLAN_FILE, PLAN);
  board = await startUiServer({ cwd: world.leader, port: 0 });
});

afterAll(async () => {
  await board.close();
  await world.cleanup();
});

describe('the plan waits for the leader', () => {
  it('shows who builds what on the board', async () => {
    const { plan, start } = await snapshot();
    expect(start).toBe('plan');
    expect(plan).toMatchObject({ ready: true, note: null });
    expect(plan?.people.find(({ id }) => id === 'riya')).toMatchObject({
      name: 'Riya Sharma',
      tasks: [{ title: 'Menu page', goal: 'List the dishes.' }],
      // The leader reads it, so it isn't "you".
      fits: ["Uses this from Shaurya's api: GET /menu -> dishes"],
    });
  });

  it('without an answer, plan review says how to go on', async () => {
    const out = await cli('plan', 'review', '--wait', '0');
    expect(out).toContain('No answer yet.');
    expect(out).toContain('npx stayonlane plan apply --yes');
  });

  it('sends "change something" to their AI, which hears it in brief', async () => {
    expect((await press('plan/change', { text: 'Give Riya the API too' })).status).toBe(200);
    expect((await snapshot()).plan?.note).toBe('Give Riya the API too');
    expect(await cli('brief')).toContain('Give Riya the API too');
  });

  it("won't apply a plan that changed after they read it", async () => {
    const key = (await snapshot()).plan?.key;
    await writeRepoFile(world.leader, PLAN_FILE, PLAN.replace('List the', 'Show the'));
    const { status, text } = await press('plan/approve', { key });
    expect(status).toBe(400);
    expect(text).toContain('the plan changed a moment ago');
  });

  it('"Looks good" applies it, and the waiting AI goes on', async () => {
    const answer = waitForPlanAnswer(await openRepo(world.leader), 60_000);
    const key = (await snapshot()).plan?.key;
    expect((await press('plan/approve', { key })).status).toBe(200);
    expect(await answer).toEqual({ kind: 'approved' });
    expect(await gitIn(world.remote, 'log', '-1', '--format=%s', 'main')).toContain('apply plan');
    // Next is the skeleton, and there's still nothing to send.
    expect(await cli('brief')).toContain('build the skeleton now');
    expect(await snapshot()).toMatchObject({ plan: null, start: 'skeleton' });
    expect((await runCli(world.leader, 'invite')).code).toBe(1);
  });
});

describe('the report', () => {
  it("doesn't exist until the leader asks, and then their AI hears it", async () => {
    expect(await snapshot()).toMatchObject({ written: null, reportAsked: false });
    expect((await press('report')).status).toBe(200);
    expect((await snapshot()).reportAsked).toBe(true);
    expect(await cli('brief')).toContain('stayonlane report write');
  });

  it('tells their AI what to write, and saves it for everyone', async () => {
    const request = await cli('report', 'write');
    expect(request).toContain('.team/report-draft.md');
    expect(request).toContain('Riya Sharma');
    expect(request).not.toContain('@example.com');

    expect((await runCli(world.leader, 'report', 'save')).code).toBe(1); // Nothing written yet.
    await writeRepoFile(world.leader, '.team/report-draft.md', '## What we built\n\nAn app.\n');
    await cli('report', 'save');
    expect(await gitIn(world.remote, 'show', 'main:.team/REPORT.md')).toBe(
      '## What we built\n\nAn app.',
    );
    expect(await snapshot()).toMatchObject({
      written: expect.stringContaining('An app.') as string,
      reportAsked: false,
    });
    expect(await cli('report', '--hand-in')).toContain('An app.');
    await expect(
      readFile(path.join(world.leader, '.team', 'report-draft.md'), 'utf8'),
    ).rejects.toThrow();
  });

  it('is for the leader to make', async () => {
    await runCli(world.riya, 'join', 'riya');
    const result = await runCli(world.riya, 'report', 'write');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('leader');
  });
});
