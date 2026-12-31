// Plain git help (docs/SPEC.md section 14.6): the places where people new to
// git get stuck, each ending in an Error or a Warning with commands to copy.
// A real little team: Riya works on her own branch while the leader changes
// main under her.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;

/** Runs the CLI and fails with its own error output if it fails. */
async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

/** The leader commits one file straight to main and pushes it. */
async function leaderChanges(file: string, content: string) {
  await gitIn(world.leader, 'pull', '-q', '--ff-only');
  await writeRepoFile(world.leader, file, content);
  await gitIn(world.leader, 'add', '-A');
  await gitIn(world.leader, 'commit', '-q', '--no-verify', '-m', `change ${file}`);
  await gitIn(world.leader, 'push', '-q');
}

/** Riya commits one file on the branch she's on. */
async function riyaCommits(file: string, content: string) {
  await writeRepoFile(world.riya, file, content);
  await gitIn(world.riya, 'add', '-A');
  await gitIn(world.riya, 'commit', '-q', '--no-verify', '-m', `T-001: ${file}`);
}

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'lane', 'add', 'auth', '--paths', 'src/auth/**', '--owner', 'riya');
  await leaderChanges('src/auth/login.ts', 'export const login = 1;\n');
  await cli(L, 'task', 'new', 'Login page', '--lane', 'auth', '--owner', 'riya');
  await cli(L, 'task', 'new', 'Signup page', '--lane', 'auth', '--owner', 'riya');
  await cli(L, 'task', 'new', 'Logout button', '--lane', 'auth', '--owner', 'riya');
  await cli(L, 'task', 'new', 'Reset page', '--lane', 'auth', '--owner', 'riya');
  await cli(world.riya, 'join', 'riya');
  await cli(world.riya, 'start', 'T-001');
});

afterAll(async () => {
  await world.cleanup();
});

describe('your branch and main', () => {
  it('main moving on is normal: sync brings it into your branch', async () => {
    await leaderChanges('docs/notes.md', 'Notes\n');
    const sync = await cli(world.riya, 'sync');
    expect(sync.stdout).toContain("Your copy has the team's latest work now (1 new commit).");
  });

  it('sync names the files that would conflict, and how to merge main in', async () => {
    await leaderChanges('src/auth/login.ts', 'export const login = "leader";\n');
    await riyaCommits('src/auth/login.ts', 'export const login = "riya";\n');

    const sync = await cli(world.riya, 'sync');
    expect(sync.stderr).toContain(
      "Warning: you and a teammate both changed src/auth/login.ts, so the team's latest work isn't in your copy yet.",
    );
    expect(sync.stderr).toContain(
      'Fix: git merge origin/main, fix those files, then: git add -A && git commit --no-edit',
    );
  });

  it('a half-done merge stops start, done and sync, with how to finish or undo it', async () => {
    // What Riya would type after reading the fix above: the merge stops at the conflict.
    await expect(gitIn(world.riya, 'merge', '-q', 'origin/main')).rejects.toThrow();

    const done = await runCli(world.riya, 'done');
    expect(done.code).toBe(1);
    expect(done.stderr).toContain(
      "Error: a merge isn't finished yet: src/auth/login.ts still has conflicts.",
    );
    expect(done.stderr).toContain(
      'Fix: in each file, keep the right lines and delete the <<<<<<< ======= >>>>>>> markers; ' +
        'then git add -A && git commit --no-edit   (or undo it: git merge --abort), ' +
        'then run: npx stayonlane done',
    );
    // Nothing was committed: the conflict markers stay out of git.
    expect(await gitIn(world.riya, 'log', '-1', '--format=%s')).toBe('T-001: src/auth/login.ts');

    const start = await runCli(world.riya, 'start', 'T-002');
    expect(start.code).toBe(1);
    expect(start.stderr).toContain('then run: npx stayonlane start T-002');
    const sync = await runCli(world.riya, 'sync');
    expect(sync.code).toBe(1);
    expect(sync.stderr).toContain("Error: a merge isn't finished yet");

    // Once the file is fixed, the error says only what's left: the commit.
    await writeRepoFile(world.riya, 'src/auth/login.ts', 'export const login = "both";\n');
    await gitIn(world.riya, 'add', '-A');
    const staged = await runCli(world.riya, 'done');
    expect(staged.stderr).toContain("Error: a merge isn't finished yet.");
    expect(staged.stderr).toContain('Fix: git add -A && git commit --no-edit');
  });

  it('after the merge, done goes through with no warning about main', async () => {
    await gitIn(world.riya, 'commit', '-q', '--no-verify', '--no-edit');
    const done = await cli(world.riya, 'done', '--no-pr');
    expect(done.stdout).toContain('Marked T-001 Login page as done');
    expect(done.stderr).not.toContain('would conflict');
  });

  it('done warns when the pull request would conflict, with what to run after', async () => {
    await cli(world.riya, 'start', 'T-002');
    await riyaCommits('src/auth/signup.ts', 'export const signup = "riya";\n');
    await leaderChanges('src/auth/signup.ts', 'export const signup = "leader";\n');
    await gitIn(world.riya, 'fetch', '-q');

    const done = await cli(world.riya, 'done', '--no-pr');
    expect(done.stderr).toContain('your branch would conflict with it in: src/auth/signup.ts.');
    expect(done.stderr).toContain(
      'git add -A && git commit --no-edit; then run: npx stayonlane done T-002',
    );
  });

  it('done warns when nothing was built', async () => {
    // Everything she built so far gets to main.
    await gitIn(world.riya, 'merge', '-q', '-X', 'ours', '--no-edit', 'origin/main');
    await gitIn(world.riya, 'push', '-q', 'origin', 'HEAD:main');
    await cli(world.riya, 'start', 'T-003');
    const empty = await cli(world.riya, 'done', '--no-pr');
    expect(empty.stderr).toContain('there are no changes in here besides the task itself.');

    await cli(world.riya, 'start', 'T-004');
    await writeRepoFile(world.riya, 'src/auth/reset.ts', 'export const reset = 1;\n');
    await gitIn(world.riya, 'add', '-A');
    await gitIn(world.riya, 'commit', '-q', '--no-verify', '-m', 'T-004: start screen for reset');
    const work = await cli(world.riya, 'done', '--no-pr');
    expect(work.stdout).toContain('Marked T-004 Reset page as done');
    expect(work.stderr).not.toContain('besides the task itself');
  });

  it('a detached HEAD is called what it is', async () => {
    await gitIn(world.riya, 'switch', '-q', '--detach');
    const done = await runCli(world.riya, 'done');
    expect(done.stderr).toContain(`you're not on any branch (git calls this a "detached HEAD").`);
    expect(done.stderr).toContain('Fix: npx stayonlane start <task>');
  });
});
