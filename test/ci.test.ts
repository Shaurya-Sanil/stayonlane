// Checks on push (docs/SPEC.md section 18.6): `ci` as GitHub runs it, in a
// real little team. Riya's work passes, a slip into Shaurya's lane fails, and
// once she runs done, ci merges her task into main with TODO.md up to date.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workflowText } from '../src/core/workflow.js';
import { DEFAULT_SETTINGS } from '../src/core/team.js';
import { gitIn, runCli, runCliWithEnv, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;

async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

/** ci as a person would run it, even when these tests run on GitHub themselves. */
const ci = (clone: string) =>
  runCliWithEnv(clone, { GITHUB_ACTIONS: '', GITHUB_REF_NAME: '', GITHUB_STEP_SUMMARY: '' }, 'ci');

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'lane', 'add', 'web', '--paths', 'src/web/**', '--owner', 'riya');
  await cli(L, 'lane', 'add', 'api', '--paths', 'server/**', '--owner', 'shaurya');
  await cli(L, 'task', 'new', 'Home page', '--lane', 'web', '--owner', 'riya');
  await cli(world.riya, 'join', 'riya');
  await cli(world.riya, 'start', 'T-001');
}, 180_000);

afterAll(async () => {
  await world.cleanup();
});

describe('ci on a task branch', () => {
  it('passes work in your own lane, and waits for done to merge it', async () => {
    await writeRepoFile(world.riya, 'src/web/home.ts', 'export {};\n');
    await gitIn(world.riya, 'add', '-A');
    await gitIn(world.riya, 'commit', '-q', '-m', 'T-001: home page');
    const result = await ci(world.riya);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      [
        "Passed: every file is in Riya's lanes, shared, or in no lane.",
        "Passed: in .team/, only T-001's own task file changed.",
        'Passed: it merges into main cleanly.',
        'Skipped: the build (no "build" script in package.json).',
        'Checked: all good. It merges when you run done.',
        '',
      ].join('\n'),
    );
  });

  it("fails on a file in someone else's lane, and says how to undo it", async () => {
    await writeRepoFile(world.riya, 'server/menu.ts', 'export {};\n');
    await gitIn(world.riya, 'add', '-A');
    await gitIn(world.riya, 'commit', '-q', '-m', 'T-001: a little server fix');
    const result = await ci(world.riya);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain(
      "Failed: T-001 changes files in someone else's lane:\n  server/menu.ts (lane api, owner Shaurya)\n" +
        'Fix: git checkout origin/main -- server/menu.ts && git commit -m "T-001: leave api to its owner"',
    );
    expect(result.stdout).toContain("T-001 isn't merged: fix what failed, commit and push.");
    // Undo it the way the fix says.
    await gitIn(world.riya, 'rm', '-q', 'server/menu.ts');
    await gitIn(world.riya, 'commit', '-q', '-m', 'T-001: leave api to its owner');
  });

  it('merges a finished task into main, with TODO.md up to date', async () => {
    await cli(world.riya, 'done', '--no-pr');
    const result = await ci(world.riya);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Merged T-001 into main.');
    expect(await gitIn(world.remote, 'log', '-1', '--format=%s', 'main')).toBe(
      'Merge T-001: Home page',
    );
    // A real merge: main's last commit has two parents, and Riya's work is in it.
    const parents = await gitIn(world.remote, 'log', '-1', '--format=%P', 'main');
    expect(parents.trim().split(' ')).toHaveLength(2);
    expect(await gitIn(world.remote, 'show', 'main:src/web/home.ts')).toBe('export {};');
    const todo = await gitIn(world.remote, 'show', 'main:TODO.md');
    expect(todo).toContain('- Done: T-001');
  });
});

describe('ci on main', () => {
  it('leaves TODO.md alone when it is up to date', async () => {
    await gitIn(world.leader, 'pull', '-q');
    const result = await ci(world.leader);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('Passed: TODO.md is up to date.\nNothing to do.\n');
  });
});

describe('the workflow file', () => {
  it('is on main for a team with a size, and runs ci from npm', async () => {
    const file = await gitIn(world.remote, 'show', 'main:.github/workflows/stayonlane.yml');
    expect(file).toContain("    branches: ['lanes/**', 'main']");
    expect(file).toContain('  contents: write');
    expect(file).toMatch(/- run: npx --yes stayonlane@(\d+\.\d+|beta) ci/);
  });

  it('builds stayonlane first when the team runs it from its own checkout', () => {
    const text = workflowText(
      { ...DEFAULT_SETTINGS, size: 'normal', command: 'node dist/cli/main.js' },
      '0.3.1',
    );
    expect(text).toContain(
      '      - run: npm ci\n      - run: npm run build\n      - run: node dist/cli/main.js ci\n',
    );
    expect(workflowText({ ...DEFAULT_SETTINGS, size: 'quick' }, '0.3.1')).toContain(
      'stayonlane@0.3 ci',
    );
    expect(workflowText({ ...DEFAULT_SETTINGS, size: 'quick' }, '0.3.0-beta.0')).toContain(
      'stayonlane@beta ci',
    );
  });
});
