// The commit hook and `check` (docs/SPEC.md sections 14.2 and 14.3), with
// real commits in the team world: Arjun's AI edits Riya's lane, and the hook
// says so before it's too late to undo cheaply.

import { execFile } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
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

/** git commit, without throwing when the hook refuses it. */
async function commit(clone: string, ...args: string[]): Promise<{ code: number; stderr: string }> {
  try {
    const { stderr } = await execFileAsync('git', ['commit', '-q', ...args], { cwd: clone });
    return { code: 0, stderr };
  } catch (error) {
    const failed = error as { code?: number; stderr?: string };
    return { code: failed.code ?? -1, stderr: failed.stderr ?? '' };
  }
}

/** Writes a file in Arjun's clone, stages it and commits it with `message`. */
async function arjunCommits(file: string, message: string) {
  await writeRepoFile(world.arjun, file, `// ${message}\n`);
  await gitIn(world.arjun, 'add', file);
  return commit(world.arjun, '-m', message);
}

const hookFile = (clone: string) => path.join(clone, '.git', 'hooks', 'commit-msg');

async function setStrict(clone: string, strict: boolean) {
  const file = path.join(clone, '.team', 'team.yml');
  const text = await readFile(file, 'utf8');
  await writeFile(file, text.replace(/strict: (true|false)/, `strict: ${String(strict)}`));
}

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
  await cli(L, 'lane', 'add', 'auth', '--paths', 'src/auth/**', '--owner', 'riya');
  await cli(L, 'lane', 'add', 'ui', '--paths', 'src/ui/**', '--owner', 'arjun');
  await cli(L, 'task', 'new', 'Navbar', '--lane', 'ui', '--owner', 'arjun');
  await cli(world.riya, 'join', 'riya');
}, 180_000);

afterAll(async () => {
  await world.cleanup();
});

describe('the commit hook', () => {
  it('join installs it, and says how to remove it', async () => {
    const joined = await cli(world.arjun, 'join', 'arjun');
    expect(joined.stdout).toContain(
      "Installed the lane check: before each commit, it warns if you change someone else's lane.",
    );
    expect(joined.stdout).toContain('Remove it with: npx stayonlane hooks uninstall');
    expect(await readFile(hookFile(world.arjun), 'utf8')).toContain('# stayonlane:hook');
  });

  it('stays quiet for a commit in your own lane', async () => {
    await cli(world.arjun, 'start', 'T-001');
    const result = await arjunCommits('src/ui/Navbar.tsx', 'T-001: navbar');
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
  });

  it("warns when a commit changes someone else's lane, and the commit still happens", async () => {
    const before = await gitIn(world.arjun, 'rev-parse', 'HEAD');
    const result = await arjunCommits('src/auth/Login.tsx', 'T-001: fix the login button too');
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(
      "Warning: this commit changes files in someone else's lane:\n" +
        '  src/auth/Login.tsx (lane auth, owner Riya)\n' +
        'Fix: git restore --staged src/auth/Login.tsx   (keeps your edits, leaves them out of this commit), ' +
        'or ask the owner: npx stayonlane request auth "<what you need>"',
    );
    expect(await gitIn(world.arjun, 'rev-parse', 'HEAD')).not.toBe(before);
  });

  it('reminds you about the task id', async () => {
    const result = await arjunCommits('src/ui/Footer.tsx', 'footer');
    expect(result.stderr).toContain(
      "Warning: the commit message doesn't start with a task id.\nFix: start it with the task you're on, like: T-012: <what you did>",
    );
  });

  it('asks for a note when a shared file changes', async () => {
    // This team has no shared files yet; the hook reads team.yml from the working tree.
    const teamFile = path.join(world.arjun, '.team', 'team.yml');
    const team = await readFile(teamFile, 'utf8');
    await writeFile(teamFile, team.replace(/^shared: .*$/m, 'shared: [package.json]'));

    const quiet = await arjunCommits('package.json', 'T-001: add a script\n\nshared: package.json');
    expect(quiet.stderr).toBe('');
    const noted = await arjunCommits('package.json', 'T-001: another script');
    expect(noted.stderr).toContain(
      'Warning: this commit changes shared files without a note: package.json.',
    );
    await writeFile(teamFile, team);
  });

  it('warns when a member edits files only leaders change', async () => {
    const result = await arjunCommits('.team/RULES.md', 'T-001: my own rules');
    expect(result.stderr).toContain('Warning: only leaders change .team/RULES.md.');
    expect(result.stderr).toContain('npx stayonlane request "<what>"');
  });

  it("lets a leader's skeleton lay out every lane, but not a member's", async () => {
    // A branch of its own, so the leader's main stays as the remote's.
    const L = world.leader;
    await gitIn(L, 'switch', '-q', '-c', 'skeleton-try');
    await writeRepoFile(L, 'src/auth/index.ts', 'export {};\n');
    await writeRepoFile(L, 'src/ui/index.ts', 'export {};\n');
    await gitIn(L, 'add', 'src');
    const leader = await commit(L, '-m', 'setup: skeleton');
    await gitIn(L, 'switch', '-q', 'main');
    expect(leader.code).toBe(0);
    expect(leader.stderr).toBe('');

    const member = await arjunCommits('src/auth/Setup.tsx', 'setup: a little more');
    expect(member.stderr).toContain("this commit changes files in someone else's lane");
  });

  it('refuses the commit with strict: true', async () => {
    await setStrict(world.arjun, true);
    const before = await gitIn(world.arjun, 'rev-parse', 'HEAD');
    const result = await arjunCommits('src/auth/Signup.tsx', 'T-001: signup');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(
      "Error: commit blocked: this commit changes files in someone else's lane:\n" +
        '  src/auth/Signup.tsx (lane auth, owner Riya)',
    );
    expect(await gitIn(world.arjun, 'rev-parse', 'HEAD')).toBe(before);
    await gitIn(world.arjun, 'restore', '--staged', 'src/auth/Signup.tsx');
    await rm(path.join(world.arjun, 'src', 'auth', 'Signup.tsx'));
    await setStrict(world.arjun, false);
  });

  it("leaves merges alone, even with strict: true: they bring in other people's work", async () => {
    await setStrict(world.arjun, true);
    await gitIn(world.arjun, 'switch', '-q', '-c', 'riyas-work');
    await writeRepoFile(world.arjun, 'src/auth/Reset.tsx', '// reset\n');
    await gitIn(world.arjun, 'add', 'src/auth/Reset.tsx');
    await gitIn(world.arjun, 'commit', '-q', '--no-verify', '-m', 'T-009: reset');
    await gitIn(world.arjun, 'switch', '-q', 'lanes/arjun');

    const merge = await execFileAsync(
      'git',
      ['merge', '--no-ff', '-q', '-m', 'Merge riyas-work', 'riyas-work'],
      { cwd: world.arjun },
    );
    expect(merge.stderr).toBe('');
    await setStrict(world.arjun, false);
  });

  it('never blocks a commit when stayonlane has gone missing, and sync points it back', async () => {
    const original = await readFile(hookFile(world.arjun), 'utf8');
    await writeFile(
      hookFile(world.arjun),
      original.replace(/^cli=.*$/m, "cli='/nowhere/stayonlane/dist/cli/main.js'"),
    );
    const result = await arjunCommits('src/auth/Gone.tsx', 'T-001: while it was gone');
    expect(result).toEqual({ code: 0, stderr: '' });

    await cli(world.arjun, 'sync');
    expect(await readFile(hookFile(world.arjun), 'utf8')).toBe(original);
  });

  it("never touches someone else's hook", async () => {
    await cli(world.riya, 'hooks', 'uninstall');
    await writeFile(hookFile(world.riya), '#!/bin/sh\necho "my own hook"\n');

    const refused = await runCli(world.riya, 'hooks', 'install');
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain(
      "Error: you already have a commit-msg hook (.git/hooks/commit-msg), so stayonlane didn't touch it.",
    );
    expect(refused.stderr).toContain('check --commit "$1" || true');
    expect((await cli(world.riya, 'hooks', 'uninstall')).stdout).toContain(
      "isn't stayonlane's hook, so it was left alone.",
    );
    expect(await readFile(hookFile(world.riya), 'utf8')).toContain('my own hook');
  });

  it('replaces its own hook from before the rename (stayinlane)', async () => {
    await rm(hookFile(world.riya));
    await writeFile(
      hookFile(world.riya),
      '#!/bin/sh\n# stayinlane:hook (generated)\ncli=/old/main.js\nexit 0\n',
    );
    await cli(world.riya, 'hooks', 'install');
    const hook = await readFile(hookFile(world.riya), 'utf8');
    expect(hook).toContain('# stayonlane:hook');
    // Only the mark: the path to the CLI can contain anything (on CI, the repo's folder name).
    expect(hook).not.toContain('# stayinlane:hook');
  });
});

describe('check', () => {
  it("finds the branch's files in someone else's lane, as a warning", async () => {
    const result = await cli(world.arjun, 'check');
    expect(result.stdout).toContain(
      'Checked .team/, the generated files and your branch lanes/arjun.',
    );
    expect(result.stderr).toContain(
      "Warning: your branch changes files in someone else's lane:\n" +
        '  src/auth/Gone.tsx (lane auth, owner Riya)',
    );
    expect(result.stdout).toMatch(/OK: no errors \(\d warnings? above\)\./);
  });

  it('turns that into an error with strict: true', async () => {
    await setStrict(world.arjun, true);
    const result = await runCli(world.arjun, 'check');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Error: your branch changes files in someone else's lane:");
    await setStrict(world.arjun, false);
  });

  it('reports generated files that are out of date', async () => {
    await writeRepoFile(world.leader, 'AGENTS.md', '# hand-edited\n');
    const result = await runCli(world.leader, 'check');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('Error: 1 generated file(s) are out of date: AGENTS.md.');
    expect(result.stderr).toContain('Fix: npx stayonlane generate');
    await gitIn(world.leader, 'checkout', '--', 'AGENTS.md');
    expect((await cli(world.leader, 'check')).stdout).toContain('OK: no problems.');
  });

  it('done warns about files in other lanes, so the pull request can say so', async () => {
    const result = await cli(world.arjun, 'done', '--no-pr');
    expect(result.stderr).toContain(
      "Warning: this branch changes files in someone else's lane:\n" +
        '  src/auth/Gone.tsx (lane auth, owner Riya)',
    );
    expect(result.stderr).toContain('Say so in the pull request, so Riya can review those files.');
  });
});
