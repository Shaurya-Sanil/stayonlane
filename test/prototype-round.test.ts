// A prototype round with real clones (docs/SPEC.md section 16): the leader
// starts it, Riya's AI builds her prototype only in her folder, the hook
// speaks up when Arjun's AI strays into it, and once hers is merged the
// leader picks it, and every brief says to follow it.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

const execFileAsync = promisify(execFile);
let world: World;

async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

/** Writes files, stages them and commits through the hook; returns what the hook said. */
async function commitFiles(clone: string, message: string, files: Record<string, string>) {
  for (const [file, content] of Object.entries(files)) {
    await writeRepoFile(clone, file, content);
    await gitIn(clone, 'add', file);
  }
  const { stderr } = await execFileAsync('git', ['commit', '-q', '-m', message], { cwd: clone });
  return stderr;
}

const riyaPage = 'prototypes/first-look/riya/index.html';

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
  await cli(L, 'lane', 'add', 'web', '--paths', 'web/**', '--owner', 'riya');
  await cli(L, 'lane', 'add', 'api', '--paths', 'api/**', '--owner', 'arjun');
  await cli(world.riya, 'join', 'riya');
  await cli(world.arjun, 'join', 'arjun');
}, 180_000);

afterAll(async () => {
  await world.cleanup();
});

describe('a prototype round', () => {
  it('only a leader starts one', async () => {
    await cli(world.riya, 'sync');
    const refused = await runCli(world.riya, 'prototype', 'new', 'First look');
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('Error: only team leaders can start prototype rounds.');
  });

  it('the leader starts it: one task per person, in their own lane', async () => {
    const started = await cli(
      world.leader,
      'prototype',
      'new',
      'First look',
      '--brief',
      'Your part, your style.',
    );
    expect(started.stdout).toContain(
      'Started the prototype round "First look" (.team/prototypes/first-look.md).',
    );
    expect(started.stdout).toContain('  T-002 Riya (web): prototypes/first-look/riya/');
    expect(started.stdout).toContain('  T-001 Arjun (api): prototypes/first-look/arjun/');
    expect(started.stdout).toContain('Shared with the team (pushed to main).');

    const main = (file: string) => gitIn(world.remote, 'show', `main:${file}`);
    expect(await main('.team/prototypes/first-look.md')).toContain('members: [arjun, riya]');
    const task = await main('.team/tasks/T-002-prototype-first-look.md');
    expect(task).toContain('lane: web');
    expect(task).toContain('owner: riya');
    expect(task).toContain('prototype: first-look');
  });

  it("Riya's AI sees only its folder, and builds there without a warning", async () => {
    await cli(world.riya, 'sync');
    const started = await cli(world.riya, 'start', 'T-002');
    // start says the same as brief: only the prototype's folder.
    expect(started.stdout).toContain('Next: build it (your files: prototypes/first-look/riya/**).');
    const brief = await cli(world.riya, 'brief');
    expect(brief.stdout).toContain('Your files: prototypes/first-look/riya/**');
    expect(brief.stdout).toContain('Only in prototypes/first-look/riya/, as a page that opens');

    const hook = await commitFiles(world.riya, 'T-002: a first look at the menu', {
      [riyaPage]: '<!doctype html><title>Menu</title><h1>Campus Eats</h1>\n',
      'prototypes/first-look/riya/note.md': 'Big photos and one tap to order.\n',
    });
    expect(hook).toBe('');
  });

  it("the hook speaks up when Arjun's AI changes Riya's prototype", async () => {
    await cli(world.arjun, 'sync');
    await cli(world.arjun, 'start', 'T-001');
    const hook = await commitFiles(world.arjun, 'T-001: borrow her colors', {
      'prototypes/first-look/riya/colors.css': 'body { color: red; }\n',
    });
    expect(hook).toContain('  prototypes/first-look/riya/colors.css (lane prototypes, owner Riya)');
    expect(hook).toContain("or leave it: that's their prototype");
  });

  it('a prototype can be picked only once it is on main', async () => {
    const early = await runCli(
      world.leader,
      'prototype',
      'pick',
      'first-look',
      'riya',
      '--why',
      'Clear',
    );
    expect(early.code).toBe(1);
    expect(early.stderr).toContain(
      `Error: Riya's prototype isn't on main yet (no ${riyaPage}).\nFix: merge their pull request first (T-002), then pick again`,
    );
  });

  it('after the merge, the list shows where each one is', async () => {
    await cli(world.riya, 'done', '--no-pr');
    await cli(world.leader, 'sync');
    // What GitHub's "Merge pull request" button does.
    const branch = 'lanes/T-002-prototype-first-look';
    await gitIn(
      world.leader,
      'merge',
      '--no-ff',
      '-q',
      '-m',
      `Merge ${branch}`,
      `origin/${branch}`,
    );
    await gitIn(world.leader, 'push', '-q', 'origin', 'main');

    const list = await cli(world.leader, 'prototype');
    expect(list.stdout).toContain('First look (first-look): Your part, your style.');
    expect(list.stdout).toContain('  Arjun  T-001  in progress');
    expect(list.stdout).toContain('  Riya   T-002  done  prototypes/first-look/riya/');
    expect(list.stdout).toContain('Not picked yet. Open each index.html, then:');
  });

  it("the leader picks it, and everyone's brief says to follow it", async () => {
    const picked = await cli(
      world.leader,
      'prototype',
      'pick',
      'first-look',
      'riya',
      '--why',
      'Clear, and it works on a phone',
    );
    expect(picked.stdout).toContain("Picked Riya's prototype as the team's direction.");

    // Arjun is still on his task branch: the direction comes from main, so a
    // sync is enough.
    await cli(world.arjun, 'sync');
    expect((await cli(world.arjun, 'brief')).stdout).toContain(
      "Direction (First look): the team picked Riya's prototype, and every part follows it. Before you build, read prototypes/first-look/riya/ and its note.md and match its feel (in a part with no screen, its wording); tell your person how. Why: Clear, and it works on a phone",
    );
    await cli(world.riya, 'sync');
    expect((await cli(world.riya, 'brief')).stdout).toContain(
      'Direction (First look): the team picked your prototype, and every part follows it.',
    );
    await cli(world.leader, 'sync');
    await cli(world.leader, 'check');
  });
});
