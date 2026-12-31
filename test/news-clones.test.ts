// The team news (docs/SPEC.md section 17) between real clones: what teammates
// did reaches each person's AI by itself, through the hook its tool runs.

import { spawn } from 'node:child_process';
import { readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { News } from '../src/core/news.js';
import { findCommonDir } from '../src/core/repo.js';
import {
  CLI_PATH,
  gitIn,
  makeTempDir,
  removeDir,
  runCli,
  writeRepoFile,
} from './helpers/sandbox.js';
import { createWorld, lastCheckLongAgo, type World } from './helpers/team-world.js';

describe('news between clones', () => {
  let world: World;

  beforeAll(async () => {
    world = await createWorld();
    const L = world.leader;
    await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
    await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
    await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
    await cli(L, 'lane', 'add', 'api', '--paths', 'api/**', '--owner', 'riya');
    await cli(L, 'lane', 'add', 'ui', '--paths', 'ui/**', '--owner', 'arjun');
    await cli(L, 'task', 'new', 'Signup API', '--lane', 'api', '--owner', 'riya');
    await cli(L, 'task', 'new', 'Signup page', '--lane', 'ui', '--owner', 'arjun');
    await cli(world.riya, 'join', 'riya');
    await cli(world.arjun, 'join', 'arjun');
    await cli(world.riya, 'start', 'T-001');
    await cli(world.arjun, 'start', 'T-002');
    // Everyone's AI has been told how things stand.
    await hook(world.riya, 'claude', 'riya-1');
    await hook(world.arjun, 'codex', 'arjun-1');
  });

  afterAll(async () => {
    await world.cleanup();
  });

  it("tells a running AI what a teammate finished, without a sync, and doesn't touch its files", async () => {
    await commitFile(world.arjun, 'ui/signup.tsx', 'export {};\n', 'T-002: signup form');
    await gitIn(world.arjun, 'push', '-q');
    const before = await gitIn(world.riya, 'rev-parse', 'HEAD', 'main');

    // Just more work: not worth interrupting, but told at the next prompt.
    await lastCheckLongAgo(world.riya);
    expect(await hook(world.riya, 'claude', 'riya-1', 'PostToolUse')).toBe('');
    expect(await hook(world.riya, 'claude', 'riya-1')).toContain(
      '- Arjun pushed work on T-002 Signup page: "signup form"',
    );

    await cli(world.arjun, 'done');
    await lastCheckLongAgo(world.riya);
    // A helper of the AI doesn't use the news up.
    expect(await hook(world.riya, 'claude', 'riya-1', 'PostToolUse', { agent_id: 'h' })).toBe('');
    const midTask = await hook(world.riya, 'claude', 'riya-1', 'PostToolUse');
    expect(midTask).toContain('- T-002 Signup page is in review (Arjun)');
    expect(await hook(world.riya, 'claude', 'riya-1')).toBe('');

    expect(await gitIn(world.riya, 'rev-parse', 'HEAD', 'main')).toBe(before);
    expect(await gitIn(world.riya, 'status', '--porcelain')).toBe('');
  });

  it('warns both AIs about a file they both changed, even before the commit', async () => {
    await writeRepoFile(world.riya, 'ui/signup.tsx', '// Riya was here\n');
    await lastCheckLongAgo(world.riya);
    const riya = await hook(world.riya, 'claude', 'riya-1', 'PostToolUse');
    expect(riya).toContain(
      'SAME FILE: you (T-001) and Arjun (T-002 Signup page) both changed ui/signup.tsx.',
    );
    expect(riya).toContain('Stop editing the file named after SAME FILE');
    // Said once, but brief keeps saying it while it's true.
    await lastCheckLongAgo(world.riya);
    expect(await hook(world.riya, 'claude', 'riya-1')).toBe('');
    expect((await cli(world.riya, 'brief')).stdout).toContain('SAME FILE: you (T-001) and Arjun');

    await commitFile(world.riya, 'ui/signup.tsx', '// Riya was here\n', 'T-001: tweak the form');
    await gitIn(world.riya, 'push', '-q');
    await lastCheckLongAgo(world.arjun);
    expect(await hook(world.arjun, 'codex', 'arjun-1', 'PostToolUse')).toContain(
      'SAME FILE: you (T-002) and Riya (T-001 Signup API) both changed ui/signup.tsx.',
    );
  });

  it('warns right at the edit, without waiting for the next check or downloading', async () => {
    // Riya's AI already knows from the last check that Arjun is changing this file.
    await commitFile(world.arjun, 'ui/theme.css', 'body {}\n', 'T-002: theme');
    await gitIn(world.arjun, 'push', '-q');
    await lastCheckLongAgo(world.riya);
    expect(await hook(world.riya, 'claude', 'riya-1')).toContain('Arjun pushed work on T-002');
    await gitIn(world.riya, 'remote', 'set-url', 'origin', `${world.remote}-unreachable`);
    try {
      const checkedAt = await lastCheck(world.riya);
      expect(await hook(world.riya, 'claude', 'riya-1', 'PostToolUse')).toBe('');

      await writeRepoFile(world.riya, 'ui/theme.css', '// Riya too\n');
      // Several edits at once: one of them tells the AI, once.
      const answers = await Promise.all(
        [1, 2, 3].map(() => hook(world.riya, 'claude', 'riya-1', 'PostToolUse')),
      );
      const [warning, ...rest] = answers.filter((answer) => answer !== '');
      expect(warning).toContain(
        'SAME FILE: you (T-001) and Arjun (T-002 Signup page) both changed ui/theme.css.',
      );
      expect(rest).toEqual([]);
      expect(await hook(world.riya, 'claude', 'riya-1', 'PostToolUse')).toBe('');
      // The next real check doesn't wait any longer because of this.
      expect(await lastCheck(world.riya)).toBe(checkedAt);
    } finally {
      await gitIn(world.riya, 'remote', 'set-url', 'origin', world.remote);
      await rm(path.join(world.riya, 'ui/theme.css'));
    }
  });

  it('tells the leader which tasks clash, before they merge them', async () => {
    const warning =
      'BEFORE YOU MERGE: Riya (T-001 Signup API) and Arjun (T-002 Signup page) both changed ui/signup.tsx.';
    expect(await hook(world.leader, 'claude', 'leader-1')).toContain(warning);
    // Said once, but brief keeps saying it while it's true.
    await lastCheckLongAgo(world.leader);
    expect(await hook(world.leader, 'claude', 'leader-1')).toBe('');
    expect((await cli(world.leader, 'brief')).stdout.split('BEFORE YOU MERGE')).toHaveLength(2);
    // The two themselves get SAME FILE instead, and nobody else hears it.
    expect((await cli(world.riya, 'brief')).stdout).not.toContain('BEFORE YOU MERGE');
  });

  it("tells people about others' changes, never about their own", async () => {
    await cli(world.leader, 'sync');
    await cli(world.leader, 'task', 'new', 'Logout', '--lane', 'api', '--owner', 'riya');
    await cli(world.arjun, 'request', 'api', 'Send the user id too');
    await lastCheckLongAgo(world.riya);
    const riya = await hook(world.riya, 'claude', 'riya-1');
    expect(riya).toContain('- new task T-003 Logout for you');
    expect(riya).toContain("Ask your person now: Yes, No or Let's talk?");
    expect(riya).toContain('- Arjun asks for your part api: "Send the user id too"');

    // On a fast computer the leader's sync was under 5 seconds ago, and news reuses that check.
    await lastCheckLongAgo(world.leader);
    const leader = (await cli(world.leader, 'news')).stdout;
    expect(leader).toContain('Arjun asks for the part api: "Send the user id too"');
    expect(leader).not.toContain('T-003');
    await lastCheckLongAgo(world.arjun);
    expect(await hook(world.arjun, 'codex', 'arjun-1')).not.toContain('Send the user id');
  });

  it('already tells what the very first check downloaded', async () => {
    const late = path.join(world.dir, 'late');
    await gitIn(world.dir, 'clone', '-q', world.remote, late);
    await gitIn(late, 'config', 'user.email', 'arjun@example.com');
    await cli(world.leader, 'task', 'new', 'Theme', '--lane', 'ui', '--owner', 'arjun');
    expect(await hook(late, 'codex', 'first')).toContain('new task T-004 Theme for you');
  });

  it('a second sync no longer wipes what the first one found', async () => {
    const first = await cli(world.riya, 'sync');
    expect(first.stdout).toContain('T-002 Signup page is in review (Arjun)');
    expect((await cli(world.riya, 'sync')).stdout).toContain('Nothing new from your team.');
    expect((await cli(world.riya, 'brief')).stdout).toMatch(
      /News from your team: .*T-002 Signup page is in review \(Arjun\)/,
    );
  });

  it("offline, it says nothing wrong and doesn't pretend the board is fresh", async () => {
    await hook(world.riya, 'claude', 'riya-1'); // Hears what's left from the tests above.
    await gitIn(world.riya, 'remote', 'set-url', 'origin', `${world.remote}-unreachable`);
    try {
      const fetched = path.join(world.riya, '.git', 'FETCH_HEAD');
      const before = (await stat(fetched)).mtimeMs;
      await lastCheckLongAgo(world.riya);
      expect(await hook(world.riya, 'claude', 'riya-1')).toBe('');
      expect((await cli(world.riya, 'news')).stdout).toContain("Couldn't download");
      expect((await runCli(world.riya, 'sync')).code).toBe(1);
      expect((await stat(fetched)).mtimeMs).toBe(before);
    } finally {
      await gitIn(world.riya, 'remote', 'set-url', 'origin', world.remote);
    }
  });

  it('stays silent outside a team, and in a folder that is no repo', async () => {
    const dir = await makeTempDir();
    try {
      expect(await findCommonDir(dir)).toBeNull();
      expect(await hook(dir, 'claude', 'x')).toBe('');
      await gitIn(dir, 'init', '-q');
      expect(await hook(dir, 'claude', 'x')).toBe('');
      expect(await hook(dir, 'antigravity', 'x')).toBe('{}');
    } finally {
      await removeDir(dir);
    }
  });

  it('finds the shared .git folder from a subfolder and from a worktree', async () => {
    const tree = path.join(world.dir, 'second tree');
    await gitIn(world.riya, 'worktree', 'add', '-q', '--detach', tree);
    const shared = path.join(world.riya, '.git');
    expect(await findCommonDir(path.join(world.riya, 'ui'))).toBe(shared);
    expect(await findCommonDir(tree)).toBe(shared);
  });
});

/** Runs the CLI and fails with its own error output if it fails. */
async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

async function commitFile(clone: string, file: string, text: string, message: string) {
  await writeRepoFile(clone, file, text);
  await gitIn(clone, 'add', '-A');
  await gitIn(clone, 'commit', '-q', '-m', message);
}

/** When this clone last checked for news. */
async function lastCheck(clone: string): Promise<string | null> {
  const file = path.join(clone, '.git', 'stayonlane', 'news.json');
  return (JSON.parse(await readFile(file, 'utf8')) as News).checkedAt;
}

/** What the AI reads when its tool runs our hook ("" = nothing), with line breaks. */
async function hook(
  clone: string,
  tool: string,
  session: string,
  event = 'UserPromptSubmit',
  extra: object = {},
): Promise<string> {
  const input = { session_id: session, cwd: clone, hook_event_name: event, ...extra };
  const child = spawn(process.execPath, [CLI_PATH, 'news', '--hook', tool], { cwd: clone });
  let out = '';
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
  child.stdin.end(JSON.stringify(input));
  const code = await new Promise((resolve) => child.on('close', resolve));
  expect(code).toBe(0); // Whatever happens, it never gets in the AI's way.
  return out.trim().replace(/\\n/g, '\n').replace(/\\"/g, '"');
}
