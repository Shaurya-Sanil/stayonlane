// Sharing (docs/SPEC.md section 22), end to end: one branch per person, an
// answer for every requirement, one clean commit on main, and a branch that
// goes on from there. `ci` runs here as GitHub runs it, in a clone of its own.

import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { finishTask } from '../src/core/ops/done.js';
import { openRepo } from '../src/core/repo.js';
import { gitIn, runCli, runCliWithEnv, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;
let github: string;

async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

async function commit(clone: string, file: string, text: string, message: string) {
  await writeRepoFile(clone, file, text);
  await gitIn(clone, 'add', '-A');
  await gitIn(clone, 'commit', '-q', '-m', message);
}

/** What GitHub does after a push to `branch`: a fresh checkout, then `ci`. */
async function runCheck(branch: string) {
  await gitIn(github, 'fetch', '-q', 'origin');
  await gitIn(github, 'switch', '-q', '-C', branch, `origin/${branch}`);
  const result = await runCliWithEnv(
    github,
    { GITHUB_ACTIONS: 'true', GITHUB_REF_NAME: branch, GITHUB_STEP_SUMMARY: '' },
    'ci',
  );
  expect(result.code, result.stdout + result.stderr).toBe(0);
  return result.stdout;
}

const onMain = (...args: string[]) => gitIn(world.remote, 'log', 'main', ...args);

beforeAll(async () => {
  world = await createWorld();
  github = path.join(path.dirname(world.remote), 'github runner');
  await gitIn(path.dirname(world.remote), 'clone', '-q', world.remote, github);
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'lane', 'add', 'home', '--paths', 'src/home/**', '--owner', 'shaurya');
  await cli(L, 'lane', 'add', 'landing', '--paths', 'src/landing/**', '--owner', 'riya');
  await cli(world.riya, 'join', 'riya');
  await cli(world.riya, 'start', 'Photo gallery');
});

afterAll(async () => {
  await world.cleanup();
});

describe('done', () => {
  it('asks how each requirement was met, and changes nothing until it knows', async () => {
    await commit(world.riya, 'src/landing/gallery.ts', 'export const photos = 1;\n', 'T-001: grid');
    const asked = await runCli(world.riya, 'done');
    expect(asked.code).toBe(1);
    expect(asked.stderr).toContain('Error: say how T-001 Photo gallery meets each requirement:');
    expect(asked.stderr).toContain('  1. Riya likes how it looks and works');
    expect(await gitIn(world.riya, 'log', '-1', '--format=%s')).toBe('T-001: grid');
  });

  it("refuses an answer to a requirement that isn't there", async () => {
    const wrong = await runCli(world.riya, 'done', '--met', '4: yes');
    expect(wrong.stderr).toContain('T-001 has no requirement 4: it has 1 to 1.');
    const unclear = await runCli(world.riya, 'done', '--met', 'yes');
    expect(unclear.stderr).toContain(`--met "yes" should be the requirement's number, then how.`);
  });

  it('shares with something missing, and says so', async () => {
    const done = await cli(
      world.riya,
      'done',
      '--no-pr',
      '--missing',
      '1: she wants bigger photos',
    );
    expect(done.stdout).toContain('Marked T-001 Photo gallery as done.');
    expect(done.stdout).toContain(
      'Missing, and the board says so: Riya likes how it looks and works (she wants bigger photos)',
    );
  });
});

describe('the check on GitHub', () => {
  it('puts it on main as one commit, in the name of who built it', async () => {
    const before = Number(await onMain('--format=%H').then((log) => log.split('\n').length));
    expect(await runCheck('lanes/riya')).toContain('Put T-001 on main as one commit.');
    expect((await onMain('--format=%H')).split('\n')).toHaveLength(before + 1);
    expect(await onMain('-1', '--format=%an: %s')).toBe('Riya: T-001: Photo gallery');
    expect(await onMain('-1', '--format=%b')).toContain(
      '- Riya likes how it looks and works: missing, she wants bigger photos',
    );
    expect(await gitIn(world.remote, 'show', 'main:TODO.md')).toContain('- Done: T-001');
  });

  it('lets her go on with the same line, on the same branch, without a conflict', async () => {
    // She went on before she heard that it's merged.
    await commit(world.riya, 'src/landing/gallery.ts', 'export const photos = 2;\n', 'T-001: big');
    // Meanwhile Shaurya's part changed too.
    await cli(world.leader, 'sync');
    await cli(world.leader, 'start', 'Welcome text');
    await commit(world.leader, 'src/home/hero.ts', 'export const hi = 1;\n', 'T-002: hi');
    await cli(world.leader, 'done', '--no-pr', '--met', '1: he does');
    await runCheck('lanes/shaurya');

    const sync = await cli(world.riya, 'sync');
    expect(sync.stderr).toBe('');
    expect(sync.stdout).toContain("Your copy has the team's latest work now");
    expect(await gitIn(world.riya, 'show', 'HEAD:src/landing/gallery.ts')).toContain('photos = 2');
    expect(await gitIn(world.riya, 'show', 'HEAD:src/home/hero.ts')).toContain('hi = 1');
  });

  it('answers what was missing later: only that is new on main', async () => {
    await cli(world.riya, 'done', 'T-001', '--no-pr', '--met', '1: she likes the big photos');
    await runCheck('lanes/riya');
    const [latest] = (await onMain('-1', '--name-only', '--format=')).split('\n\n');
    expect(latest?.split('\n').sort()).toEqual([
      '.team/archive/T-001-photo-gallery.md',
      'src/landing/gallery.ts',
    ]);
    expect(
      await gitIn(world.remote, 'show', 'main:.team/archive/T-001-photo-gallery.md'),
    ).toContain('- Riya likes how it looks and works\n  Met: she likes the big photos');
  });

  it('a push with nothing finished is checked, and stays off main', async () => {
    await cli(world.riya, 'start', 'Contact form');
    await commit(world.riya, 'src/landing/contact.ts', 'export {};\n', 'T-003: form');
    await gitIn(world.riya, 'push', '-q');
    const head = await onMain('-1', '--format=%H');
    expect(await runCheck('lanes/riya')).toContain('It merges when you run done.');
    expect(await onMain('-1', '--format=%H')).toBe(head);
  });

  it('counts her work once in the report, though it is on her branch and on main', async () => {
    await cli(world.leader, 'sync');
    const { stdout } = await cli(world.leader, 'report');
    // Two shares, and the commit for the contact form that isn't shared yet.
    expect(stdout).toMatch(/Riya \(riya\), lanes: landing\n.*\n {2}Commits: 3 \(3 in own lanes\)/);
  });
});

describe('waiting for the merge', () => {
  it('sees it on main, then brings everyone else’s work into her copy', async () => {
    // Pretend the test's remote is on GitHub: git still talks to the folder.
    const url = 'https://github.com/demo/demo.git';
    await gitIn(world.riya, 'config', `url.${world.remote}.insteadOf`, url);
    await gitIn(world.riya, 'remote', 'set-url', 'origin', url);
    const answers = new Map([[1, { met: true, text: 'she tried it' }]]);
    const sharing = finishTask(await openRepo(world.riya), {
      answers,
      openPr: true,
      waitMs: 90_000,
    });
    // GitHub's part, once her branch is there.
    await expect
      .poll(() => gitIn(world.remote, 'log', '-1', '--format=%s', 'lanes/riya'), {
        timeout: 60_000,
        interval: 500,
      })
      .toBe('T-003: done');
    await runCheck('lanes/riya');
    const done = await sharing;
    expect(done.pr.kind).toBe('skipped');
    expect(done.merged).toBe(true);
    // Her branch is main now, plus nothing: the next task starts from the newest version.
    expect(await gitIn(world.riya, 'diff', '--name-only', 'origin/main', 'HEAD')).toBe('');
  });
});
