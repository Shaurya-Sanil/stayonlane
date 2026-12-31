// The board that opens by itself (docs/SPEC.md section 19.3), with the real
// background process, but no browser window (STAYONLANE_BROWSER=server).

import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRepo } from '../src/core/repo.js';
import { ensureBoard, findBoard, stopBoard } from '../src/ui/board-process.js';
import { CLI_PATH, runCli } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;

beforeAll(async () => {
  world = await createWorld();
  await runCli(world.leader, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya');
});

afterAll(async () => {
  // Never leave a server running, whatever failed. The clean-up also proves
  // that it doesn't hold on to the project folder.
  await stopBoard(await openRepo(world.leader));
  await world.cleanup();
});

describe('the background board', () => {
  it('starts once, is found again, and stops', async () => {
    const repo = await openRepo(world.leader);
    expect(await findBoard(repo)).toBeNull();

    const board = await ensureBoard(repo, CLI_PATH);
    expect(board?.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(board?.pageOpen).toBe(false);
    expect((await ensureBoard(repo, CLI_PATH))?.url).toBe(board?.url);

    // Its page works, and a request without the secret token doesn't.
    expect((await fetch(board?.url ?? '')).status).toBe(200);
    expect((await fetch(`${board?.url}api/health`)).status).toBe(403);

    const stopped = await runCli(world.leader, 'ui', '--stop');
    expect(stopped.stdout).toBe('Stopped the board.\n');
    await expect.poll(() => findBoard(repo), { timeout: 5_000 }).toBeNull();
  });

  it('really ends when it is stopped, instead of staying in memory', async () => {
    const repo = await openRepo(world.leader);
    const args = ['ui', '--no-open', '--background', '--folder', world.leader];
    const program = spawn(process.execPath, [CLI_PATH, ...args], { stdio: 'ignore' });
    try {
      await expect.poll(() => findBoard(repo), { timeout: 30_000 }).not.toBeNull();
      await stopBoard(repo);
      await expect.poll(() => program.exitCode, { timeout: 15_000 }).toBe(0);
    } finally {
      program.kill();
    }
  });
});
