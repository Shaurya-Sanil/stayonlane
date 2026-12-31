// Setting up Claude Code, Codex and Antigravity (docs/SPEC.md section 17.2):
// our hook goes in, everything else in people's settings stays as it was.

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  describeAiHooks,
  installAiHooks,
  repointAiHooks,
  uninstallAiHooks,
} from '../src/core/ops/ai-hooks.js';
import { openRepo, type Repo } from '../src/core/repo.js';
import {
  CLI_PATH,
  gitIn,
  makeRepo,
  makeTempDir,
  removeDir,
  writeRepoFile,
} from './helpers/sandbox.js';

let dir: string;
let repo: Repo;

beforeEach(async () => {
  dir = await makeTempDir();
  repo = await openRepo(await makeRepo(dir, { name: 'Riya', email: 'riya@example.com' }));
});

afterEach(async () => {
  await removeDir(dir);
});

const CLAUDE = '.claude/settings.local.json';
const read = (file: string) => readFile(path.join(dir, file), 'utf8');
const json = async (file: string) => JSON.parse(await read(file)) as Record<string, unknown>;

describe('AI hooks', () => {
  it('sets up all three tools in files that git ignores, and removes them without a trace', async () => {
    const hooks = await installAiHooks(repo, CLI_PATH);
    expect(hooks.map(({ tool, result }) => [tool, result])).toEqual([
      ['claude', 'installed'],
      ['codex', 'installed'],
      ['antigravity', 'installed'],
    ]);
    expect(describeAiHooks(hooks, 'npx stayonlane')).toEqual({
      ready: 'Claude Code, Codex and Antigravity',
      problems: [],
    });
    const command = `node "${CLI_PATH.split(path.sep).join('/')}" news --hook`;
    const hook = (tool: string) => ({
      type: 'command',
      command: `${command} ${tool}`,
      timeout: 20,
    });
    expect(await json('.codex/hooks.json')).toEqual({
      hooks: {
        SessionStart: [{ hooks: [hook('codex')] }],
        UserPromptSubmit: [{ hooks: [hook('codex')] }],
        PreToolUse: [{ matcher: 'Edit|Write|NotebookEdit|apply_patch', hooks: [hook('codex')] }],
        PostToolUse: [
          {
            matcher: 'Edit|Write|NotebookEdit|apply_patch|Bash|PowerShell',
            hooks: [hook('codex')],
          },
        ],
      },
    });
    expect(await json('.agents/hooks.json')).toEqual({
      'stayonlane-news': {
        PreInvocation: [hook('antigravity')],
        PreToolUse: [{ matcher: 'write_file|edit_file', hooks: [hook('antigravity')] }],
      },
    });
    expect(await gitIn(dir, 'status', '--porcelain')).toBe('');
    // Again: nothing to do, and nothing twice.
    const again = await installAiHooks(repo, CLI_PATH);
    expect(again.every(({ result }) => result === 'unchanged')).toBe(true);

    await uninstallAiHooks(repo);
    expect(existsSync(path.join(dir, CLAUDE))).toBe(false);
    expect(await read('.git/info/exclude')).not.toContain('stayonlane');
  });

  it("keeps people's own settings and hooks", async () => {
    const own = {
      permissions: { allow: ['Bash(npm test)'] },
      hooks: { PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'lint' }] }] },
    };
    await writeRepoFile(dir, CLAUDE, JSON.stringify(own));
    await installAiHooks(repo, CLI_PATH);
    const installed = await json(CLAUDE);
    expect(installed.permissions).toEqual(own.permissions);
    expect((installed.hooks as typeof own.hooks).PostToolUse).toHaveLength(2);
    await uninstallAiHooks(repo);
    expect(await json(CLAUDE)).toEqual(own);
  });

  it('leaves a file alone that the team committed, or that is broken, and says so', async () => {
    await writeRepoFile(dir, '.codex/hooks.json', '{}\n');
    await gitIn(dir, 'add', '-A');
    await writeRepoFile(dir, CLAUDE, '{ broken');
    const report = describeAiHooks(await installAiHooks(repo, CLI_PATH), 'npx stayonlane');
    expect(report.ready).toBe('Antigravity');
    expect(report.problems.map(({ fix }) => fix)).toEqual([
      'fix that file, then run: npx stayonlane hooks install',
      'add a hook to that file that runs: npx stayonlane news --hook codex',
    ]);
    expect(await read(CLAUDE)).toBe('{ broken');
    expect(await read('.codex/hooks.json')).toBe('{}\n');
  });

  it('points at this stayonlane when the old one is gone, and never installs by itself', async () => {
    await repointAiHooks(repo, CLI_PATH);
    expect(existsSync(path.join(dir, CLAUDE))).toBe(false);

    await installAiHooks(repo, path.join(dir, 'gone', 'main.js'));
    await repointAiHooks(repo, CLI_PATH);
    expect(await read(CLAUDE)).toContain(CLI_PATH.split(path.sep).join('/'));
    expect(await read(CLAUDE)).not.toContain('gone');

    // Hooks from an older version had the news but no stop before an edit: they get it too.
    const old = (await read(CLAUDE)).replace('"PreToolUse"', '"Stop"');
    await writeRepoFile(dir, CLAUDE, old);
    await repointAiHooks(repo, CLI_PATH);
    expect(await read(CLAUDE)).toContain('"PreToolUse"');
  });
});
