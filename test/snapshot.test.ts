// The web UI's data (docs/SPEC.md section 12.1), read from a real little
// team: the same board `status` shows and the same brief `brief` prints,
// as JSON, without anyone's email.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRepo } from '../src/core/repo.js';
import { loadSnapshot } from '../src/core/snapshot.js';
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
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya', '--github', 'riya-s');
  await cli(L, 'lane', 'add', 'auth', '--paths', 'src/auth/**', '--owner', 'riya');
  // Contracts come from the plan; here we write one the way it would.
  await writeRepoFile(
    L,
    '.team/contracts/api-auth.md',
    [
      '---',
      'name: api-auth',
      'provider: auth',
      'consumers: [web]',
      'summary: POST /api/login -> { token }',
      '---',
      '',
    ].join('\n'),
  );
  await gitIn(L, 'add', '-A');
  await gitIn(L, 'commit', '-q', '-m', 'team: add contract api-auth');
  await gitIn(L, 'push', '-q');
  await cli(
    L,
    'task',
    'new',
    'Login page',
    '--lane',
    'auth',
    '--owner',
    'riya',
    '--goal',
    'A form.',
  );
  await cli(L, 'task', 'new', 'Signup', '--lane', 'auth');
  await cli(world.riya, 'join', 'riya');
  await cli(world.riya, 'start', 'T-001');
});

afterAll(async () => {
  await world.cleanup();
});

describe('snapshot', () => {
  it('has the board, the team and your brief', async () => {
    const snapshot = await loadSnapshot(await openRepo(world.riya), 'local');

    expect(snapshot).toMatchObject({
      version: 1,
      project: 'Demo',
      mode: 'local',
      me: { id: 'riya', name: 'Riya', role: 'member' },
      branch: 'lanes/T-001-login-page',
      lanes: [{ id: 'auth', owners: ['riya'], paths: ['src/auth/**'], notes: null }],
      command: 'npx stayonlane',
    });
    expect(snapshot.tasks).toEqual([
      {
        id: 'T-001',
        title: 'Login page',
        lane: 'auth',
        owner: 'riya',
        state: 'in-progress',
        branch: 'lanes/T-001-login-page',
        file: '.team/tasks/T-001-login-page.md',
        goal: 'A form.',
        acceptance: ['TODO: how we know it works'],
        dependsOn: [],
        contracts: [],
        // Riya's branch got its claim commit moments ago.
        lastCommitAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as unknown as string,
        lastCommitSubject: 'T-001: start',
        quiet: false,
        from: null,
      },
      expect.objectContaining({
        id: 'T-002',
        owner: null,
        state: 'todo',
        lastCommitAt: null,
        lastCommitSubject: null,
      }),
    ]);
    expect(snapshot.progress).toEqual({
      done: 0,
      total: 2,
      lanes: [{ lane: 'auth', done: 0, total: 2 }],
    });
    expect(snapshot.members).toContainEqual({
      id: 'riya',
      name: 'Riya',
      role: 'member',
      github: 'riya-s',
      lanes: ['auth'],
      joined: true,
    });
    expect(snapshot.contracts).toEqual([
      {
        name: 'api-auth',
        provider: 'auth',
        consumers: ['web'],
        summary: 'POST /api/login -> { token }',
      },
    ]);
    expect(snapshot.inbox).toEqual([]);
    expect(snapshot.report?.members.map((member) => member.id)).toEqual(['riya', 'shaurya']);
    expect(snapshot.brief?.current?.id).toBe('T-001');
    expect(snapshot.fetchedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    // Everyone in this team has joined, so there's nobody to invite.
    expect(snapshot.invite).toEqual({
      people: [],
      withoutWork: [],
      blocked: null,
      accessUrl: null,
    });
    expect(snapshot).toMatchObject({ plan: null, written: null, reportAsked: false });
  });

  it("never contains anyone's email", async () => {
    const snapshot = await loadSnapshot(await openRepo(world.riya), 'local');
    expect(JSON.stringify(snapshot)).not.toContain('@example.com');
  });

  it('has no "you" in the report', async () => {
    const snapshot = await loadSnapshot(await openRepo(world.riya), 'report');

    expect(snapshot).toMatchObject({
      mode: 'report',
      me: null,
      brief: null,
      branch: null,
      invite: null,
    });
    expect(snapshot.tasks.map((task) => task.state)).toEqual(['in-progress', 'todo']);
  });

  it('reads the inbox from main, and keeps unknown emails out of the report', async () => {
    // Riya is on her task branch; her idea goes to main.
    await cli(world.riya, 'propose', 'Dark mode', '--details', 'Follow the system setting.');
    // A commit from an email that isn't on the team, pushed to her branch.
    await writeRepoFile(world.riya, 'src/auth/login.ts', 'export const login = true;\n');
    await gitIn(world.riya, 'add', '-A');
    await gitIn(
      world.riya,
      '-c',
      'user.email=stranger@example.org',
      'commit',
      '-q',
      '-m',
      'T-001: form',
    );
    await gitIn(world.riya, 'push', '-q');

    const local = await loadSnapshot(await openRepo(world.riya), 'local');
    expect(local.inbox).toEqual([
      {
        id: 'riya-dark-mode',
        kind: 'idea',
        from: 'riya',
        lane: 'auth',
        title: 'Dark mode',
        details: 'Follow the system setting.',
        talk: null,
        canAccept: false,
        canDecline: true,
      },
    ]);
    expect(local.report?.members.find((member) => member.id === 'riya')?.ideas).toEqual({
      accepted: 0,
      waiting: 1,
    });
    // The leader needs to see who that is, so they can add them.
    expect(local.report?.unknownAuthors).toEqual([{ email: 'stranger@example.org', commits: 1 }]);

    const site = await loadSnapshot(await openRepo(world.riya), 'report');
    expect(site.inbox[0]).toMatchObject({
      id: 'riya-dark-mode',
      canAccept: false,
      canDecline: false,
    });
    expect(site.report?.unknownAuthors).toEqual([]);
    expect(JSON.stringify(site)).not.toMatch(/@example\.(com|org)/);
  });
});
