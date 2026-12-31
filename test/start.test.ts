// The less common paths through `start`: a leader handing a started task to
// someone else, uncommitted changes coming along, and starting offline.
// (The everyday path is covered by the team simulation.)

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

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
  await cli(L, 'lane', 'add', 'ui', '--paths', 'src/ui/**', '--owner', 'arjun');
  await cli(L, 'task', 'new', 'Navbar', '--lane', 'ui', '--owner', 'arjun');
  await cli(L, 'task', 'new', 'Footer', '--lane', 'ui');
  await cli(world.riya, 'join', 'riya');
  await cli(world.arjun, 'join', 'arjun');
});

afterAll(async () => {
  await world.cleanup();
});

describe('start', () => {
  it('lets the leader hand a started task to someone else', async () => {
    await cli(world.arjun, 'start', 'T-001');

    // The leader's assign sees Arjun's fresh claim, and needs --force.
    const refused = await runCli(world.leader, 'assign', 'T-001', 'riya');
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('T-001 is already in progress by arjun.');
    await cli(world.leader, 'assign', 'T-001', 'riya', '--force');

    // Riya has unsaved work on main; it comes along to her branch.
    await writeRepoFile(world.riya, 'README.md', '# Demo, edited\n');
    const taken = await cli(world.riya, 'start', 'T-001');
    expect(taken.stdout).toContain(
      'Took over T-001 Navbar (your leader assigned it to you) on branch lanes/riya.',
    );
    expect(taken.stdout).toContain('Your uncommitted changes came along to lanes/riya.');
    expect(taken.stderr).toContain("T-001 is in lane ui, which isn't one of yours");
    expect(await gitIn(world.riya, 'status', '--porcelain')).toBe('M README.md');

    // Arjun's branch stays his; she hears where his work is, and how to get it.
    expect(taken.stderr).toContain('to continue from it: git merge origin/lanes/arjun');
    expect(await gitIn(world.remote, 'log', '--format=%s', 'lanes/riya', '-1')).toBe(
      'T-001: start (taking over from arjun)',
    );
    await cli(world.arjun, 'sync');
    expect((await cli(world.arjun, 'brief')).stdout).not.toContain(
      'T-001 Navbar [in-progress]\n  ',
    );
  });

  it('works offline, and says the claim is only local', async () => {
    await gitIn(world.riya, 'commit', '-q', '-am', 'T-001: readme');
    await gitIn(world.riya, 'remote', 'set-url', 'origin', `${world.remote}-unreachable`);
    try {
      const offline = await cli(world.riya, 'start', 'T-002');
      expect(offline.stdout).toContain('Started T-002 Footer on branch lanes/riya.');
      expect(offline.stderr).toContain("couldn't check teammates' latest claims");
      expect(offline.stderr).toContain('your claim is saved on this computer only');
      expect(offline.stderr).toContain('Fix: git push -u origin lanes/riya');
    } finally {
      await gitIn(world.riya, 'remote', 'set-url', 'origin', world.remote);
    }
  });

  it('explains a mistyped task id', async () => {
    const result = await runCli(world.riya, 'start', 'T-1x');
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`Error: "T-1x" isn't a task id.`);

    const missing = await runCli(world.riya, 'start', 'T-099');
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("Error: there's no task T-099.");
  });
});
