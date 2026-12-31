// Freedom on your own part, and a stop before someone else's (docs/SPEC.md
// section 20), end to end: the real hook command gets the JSON each AI tool
// sends before an edit, in a real little team.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { editedFiles } from '../src/cli/edit-hook.js';
import { CLI_PATH, gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;

async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result.stdout;
}

/** Runs the hook the way the tool does, and returns what it answers ("" = go on). */
async function hook(clone: string, tool: string, input: unknown): Promise<string> {
  const child = spawn(process.execPath, [CLI_PATH, 'news', '--hook', tool], { cwd: clone });
  let out = '';
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
  child.stdin.end(JSON.stringify(input));
  const code = await new Promise((resolve) => child.on('close', resolve));
  expect(code).toBe(0);
  return out;
}

const claudeEdit = (clone: string, file: string) => ({
  hook_event_name: 'PreToolUse',
  session_id: 's',
  cwd: clone,
  tool_name: 'Edit',
  tool_input: { file_path: path.join(clone, ...file.split('/')), old_string: 'a', new_string: 'b' },
});

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'lane', 'add', 'home', '--paths', 'src/home/**', '--owner', 'shaurya');
  await cli(L, 'lane', 'add', 'landing', '--paths', 'src/landing/**', '--owner', 'riya');
});

afterAll(async () => {
  await world.cleanup();
});

describe('the stop before an edit', () => {
  it("lets the leader's AI build in every part until its owner has joined", async () => {
    const edit = claudeEdit(world.leader, 'src/landing/index.ts');
    expect(await hook(world.leader, 'claude', edit)).toBe('');
    await cli(world.riya, 'join', 'riya');
    await cli(world.leader, 'sync');
    expect(await hook(world.leader, 'claude', edit)).toContain('"permissionDecision":"deny"');
  });

  it("stops Riya's AI on Shaurya's page, and says what to offer", async () => {
    const answer = JSON.parse(
      await hook(world.riya, 'claude', claudeEdit(world.riya, 'src/home/Hero.tsx')),
    ) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
    expect(answer.hookSpecificOutput.permissionDecision).toBe('deny');
    const reason = answer.hookSpecificOutput.permissionDecisionReason;
    expect(reason).toContain("src/home/Hero.tsx is Shaurya's part (home)");
    expect(reason).toContain('npx stayonlane request home "');
  });

  it("says nothing about her own page, or files that are nobody's", async () => {
    for (const file of ['src/landing/Gallery.tsx', 'README.md']) {
      expect(await hook(world.riya, 'claude', claudeEdit(world.riya, file))).toBe('');
    }
  });

  it('answers Codex and Antigravity in their own words', async () => {
    const codex = await hook(world.riya, 'codex', {
      hook_event_name: 'PreToolUse',
      cwd: world.riya,
      tool_name: 'apply_patch',
      tool_input: {
        command:
          '*** Begin Patch\n*** Update File: src/landing/a.ts\n@@\n-a\n+b\n' +
          '*** Update File: src/home/b.ts\n@@\n-a\n+b\n*** End Patch',
      },
    });
    expect(codex).toContain('"permissionDecision":"deny"');
    expect(codex).toContain('src/home/b.ts');

    const antigravity = (file: string) => ({
      hookEventName: 'PreToolUse',
      workspacePaths: [world.riya],
      toolCall: { name: 'edit_file', args: { Path: path.join(world.riya, file) } },
    });
    expect(JSON.parse(await hook(world.riya, 'antigravity', antigravity('src/home/b.ts')))).toEqual(
      { decision: 'deny', reason: expect.stringContaining("Shaurya's part") as string },
    );
    expect(await hook(world.riya, 'antigravity', antigravity('src/landing/b.ts'))).toBe('{}\n');
  });

  it('lets it through once the owner agreed', async () => {
    expect(await cli(world.riya, 'hooks', 'allow', 'home')).toContain(
      "Your AI may edit Shaurya's part (home) for 2 hours.",
    );
    expect(await hook(world.riya, 'claude', claudeEdit(world.riya, 'src/home/Hero.tsx'))).toBe('');
    expect((await runCli(world.riya, 'hooks', 'allow', 'nope')).code).toBe(2);
  });

  it("reads the notebook's path, and lets a call without a file go on", () => {
    expect(editedFiles('claude', { tool_input: { notebook_path: 'a.ipynb' } })).toEqual([
      'a.ipynb',
    ]);
    expect(editedFiles('codex', { tool_name: 'apply_patch', tool_input: {} })).toEqual([]);
  });
});

describe('something of your own', () => {
  it('starts with a sentence, brings hand edits along, and the team sees it', async () => {
    expect(await cli(world.riya, 'brief')).toContain('start "<what, in a few words>"');
    // Riya was already at it by hand, before anyone made a task.
    await writeRepoFile(world.riya, 'src/landing/Gallery.tsx', 'export {};\n');
    const out = await cli(world.riya, 'start', 'Photo gallery');
    expect(out).toContain('Started T-001 Photo gallery on branch lanes/T-001-photo-gallery.');
    expect(await gitIn(world.riya, 'status', '--porcelain', '-uall')).toContain('Gallery.tsx');
    const task = await gitIn(world.remote, 'show', 'main:.team/tasks/T-001-photo-gallery.md');
    expect(task).toContain('lane: landing\nowner: riya');
    expect(task).toContain('Riya likes how it looks and works');
    expect(await cli(world.riya, 'brief')).toContain('extras your person wants');
  });

  it("isn't for someone else's part, or a mistyped task", async () => {
    const other = await runCli(world.riya, 'start', 'New hero', '--lane', 'home');
    expect(other.code).toBe(1);
    expect(other.stderr).toContain('npx stayonlane request home "New hero"');
    expect((await runCli(world.riya, 'start', 'T-1x')).code).toBe(2);
  });
});
