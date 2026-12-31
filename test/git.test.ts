import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readBlobs } from '../src/core/git.js';
import { gitEmail, resolveMe } from '../src/core/identity.js';
import { atCommit, listRefs, openRepo, workingTree } from '../src/core/repo.js';
import type { Team } from '../src/core/team.js';
import { gitIn, makeRepo, makeTempDir, removeDir, writeRepoFile } from './helpers/sandbox.js';

const riya = { name: 'Riya', email: 'Riya@Example.com' };
let dir: string;

beforeEach(async () => {
  dir = await makeTempDir();
});

afterEach(async () => {
  await removeDir(dir);
});

describe('openRepo', () => {
  it('works in a brand-new repo with no commits', async () => {
    const repoDir = await makeRepo(path.join(dir, 'app'), riya);
    const repo = await openRepo(repoDir);
    expect(repo.branch).toBe('main');
    expect(repo.root).toBe(path.resolve(repoDir));
    expect(repo.commonDir).toBe(path.resolve(repoDir, '.git'));
  });

  it('finds the root from a subfolder', async () => {
    const repoDir = await makeRepo(path.join(dir, 'app'), riya, { firstCommit: true });
    await writeRepoFile(repoDir, 'src/deep/file.ts', 'x');
    const repo = await openRepo(path.join(repoDir, 'src', 'deep'));
    expect(repo.root).toBe(path.resolve(repoDir));
    expect(repo.branch).toBe('main');
  });

  it('reports a detached HEAD as no branch', async () => {
    const repoDir = await makeRepo(path.join(dir, 'app'), riya, { firstCommit: true });
    await gitIn(repoDir, 'checkout', '-q', '--detach');
    expect((await openRepo(repoDir)).branch).toBeNull();
  });

  it('explains when the folder is not a repo', async () => {
    await expect(openRepo(dir)).rejects.toThrow(/isn't inside a git repository/);
  });
});

describe('reading files', () => {
  it('reads many files from commits in one go, including missing ones', async () => {
    const repoDir = await makeRepo(path.join(dir, 'app'), riya, { firstCommit: true });
    await writeRepoFile(repoDir, 'docs/my notes.md', 'héllo\n');
    await gitIn(repoDir, 'add', '-A');
    await gitIn(repoDir, 'commit', '-q', '-m', 'notes');

    const blobs = await readBlobs(repoDir, [
      'HEAD:docs/my notes.md',
      'HEAD:nope.md',
      'HEAD:README.md',
    ]);
    expect(blobs.get('HEAD:docs/my notes.md')).toBe('héllo\n');
    expect(blobs.get('HEAD:nope.md')).toBeNull();
    expect(blobs.get('HEAD:README.md')).toBe('# Demo\n');
  });

  it('lists and reads folders at a commit and on disk', async () => {
    const repoDir = await makeRepo(path.join(dir, 'app'), riya, { firstCommit: true });
    await writeRepoFile(repoDir, '.team/tasks/T-001-a.md', 'a');
    await writeRepoFile(repoDir, '.team/tasks/T-002-b.md', 'b');
    await gitIn(repoDir, 'add', '-A');
    await gitIn(repoDir, 'commit', '-q', '-m', 'tasks');
    const repo = await openRepo(repoDir);

    const committed = atCommit(repo, 'HEAD');
    expect(await committed.list('.team/tasks')).toEqual(['T-001-a.md', 'T-002-b.md']);
    expect(await committed.read('.team/tasks/T-002-b.md')).toBe('b');
    expect(await committed.read('.team/missing.md')).toBeNull();
    expect(await committed.list('.team/nothing')).toEqual([]);

    const disk = workingTree(repo);
    expect((await disk.list('.team/tasks')).sort()).toEqual(['T-001-a.md', 'T-002-b.md']);
    expect(await disk.read('.team/missing.md')).toBeNull();
  });

  it('lists refs in one call', async () => {
    const repoDir = await makeRepo(path.join(dir, 'app'), riya, { firstCommit: true });
    await gitIn(repoDir, 'branch', 'lanes/T-001-a');
    const refs = await listRefs(await openRepo(repoDir), ['refs/heads/lanes/']);
    expect(refs.map((ref) => ref.name)).toEqual(['refs/heads/lanes/T-001-a']);
  });

  it("reads each ref's commit time and message in the same call", async () => {
    const repoDir = await makeRepo(path.join(dir, 'app'), riya, { firstCommit: true });
    const message = 'T-001: add the login form,  with spaces';
    await gitIn(repoDir, 'commit', '-q', '--allow-empty', '--no-verify', '-m', message);
    await gitIn(repoDir, 'branch', 'lanes/T-001-a');
    const [ref] = await listRefs(await openRepo(repoDir), ['refs/heads/lanes/']);
    expect(ref?.subject).toBe(message);
    expect(ref?.committedAt).toBeInstanceOf(Date);
  });
});

describe('identity', () => {
  const team: Team = {
    config: {
      version: 1,
      project: 'Demo',
      lanes: [],
      shared: [],
      settings: {
        mainBranch: 'main',
        remote: 'origin',
        strict: false,
        command: 'npx stayonlane',
        agents: [],
        budgets: {},
        quietAfterHours: 72,
        size: null,
        merge: 'leader',
      },
    },
    members: [{ id: 'riya', name: 'Riya', role: 'member', emails: ['riya@example.com'] }],
    contracts: [],
  };

  it('reads the git email in lowercase and finds the member', async () => {
    const repo = await openRepo(await makeRepo(path.join(dir, 'app'), riya));
    const email = await gitEmail(repo);
    expect(email).toBe('riya@example.com');
    expect(resolveMe(team, email).id).toBe('riya');
  });

  it('tells you how to set an email when git has none', async () => {
    const repoDir = path.join(dir, 'app');
    await makeRepo(repoDir, riya);
    await gitIn(repoDir, 'config', '--unset', 'user.email');
    const email = await gitEmail(await openRepo(repoDir));
    expect(email).toBeNull();
    expect(() => resolveMe(team, email)).toThrow(/doesn't know your email/);
  });

  it('tells you to join when the email is unknown', () => {
    expect(() => resolveMe(team, 'someone@else.com')).toThrow(/isn't linked to a team member/);
  });
});
