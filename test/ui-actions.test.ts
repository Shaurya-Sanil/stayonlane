// The page's buttons, end to end (docs/SPEC.md sections 12.3 and 12.4): real
// HTTP to real `ui` servers, in a real little team with a shared remote.
// Every click must make the same commit the CLI would, and every refusal
// must come back as an error plus its fix.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Snapshot } from '../src/core/snapshot-types.js';
import type { ActionResult } from '../src/ui/api-types.js';
import { startUiServer, type UiServer } from '../src/ui/server.js';
import { CLI_PATH, gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;
let leader: UiServer;
let riya: UiServer;

interface Reply {
  status: number;
  body: { result?: ActionResult; snapshot?: Snapshot; error?: string; fix?: string };
}

/** A POST the way the page sends it: JSON, with the page's token. */
async function post(
  server: UiServer,
  path: string,
  body: unknown = {},
  init: { headers?: Record<string, string>; raw?: string } = {},
): Promise<Reply> {
  const response = await fetch(`${server.url}${path.slice(1)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Stayonlane-Token': server.token,
      ...init.headers,
    },
    body: init.raw ?? JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Reply['body'] };
}

/** A POST that must work; returns what the action did and the board after it. */
async function act(server: UiServer, path: string, body: unknown = {}) {
  const reply = await post(server, path, body);
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  return { result: reply.body.result as ActionResult, snapshot: reply.body.snapshot as Snapshot };
}

beforeAll(async () => {
  world = await createWorld();
  const init = await runCli(
    world.leader,
    ...['init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya'],
  );
  expect(init.code, init.stderr).toBe(0);
  leader = await startUiServer({ cwd: world.leader, port: 0 });
});

afterAll(async () => {
  await leader.close();
  await riya?.close();
  await world.cleanup();
});

describe('actions in the ui', () => {
  it('the leader adds a member, a lane and a task, and each one lands on main', async () => {
    const member = await act(leader, '/api/members', { id: 'riya', name: 'Riya' });
    expect(member.result).toEqual({
      message: 'Added riya.',
      details: ['Shared with the team (pushed to main).'],
      warnings: [],
      link: null,
    });
    expect(member.snapshot.members.map((m) => m.id)).toEqual(['riya', 'shaurya']);

    const lane = await act(leader, '/api/lanes', {
      id: 'auth',
      paths: ['src/auth/**'],
      owners: ['riya'],
      notes: 'Use the useAuth() hook.',
    });
    expect(lane.result.message).toBe('Added lane auth.');

    const task = await act(leader, '/api/tasks', {
      title: 'Login page',
      lane: 'auth',
      goal: 'Email and password login.',
      dependsOn: [],
    });
    expect(task.result.message).toBe('Created T-001: .team/tasks/T-001-login-page.md');
    expect(task.snapshot.tasks).toMatchObject([{ id: 'T-001', state: 'todo', owner: null }]);

    // The same commits the CLI makes, on the shared remote's main.
    expect(await gitIn(world.remote, 'log', '--format=%s', '-3', 'main')).toBe(
      ['team: add task Login page', 'team: add lane auth', 'team: add member riya'].join('\n'),
    );
    expect(await gitIn(world.remote, 'show', 'main:src/auth/AGENTS.md')).toContain(
      'Use the useAuth() hook.',
    );
    expect(await gitIn(world.leader, 'status', '--porcelain')).toBe('');
  });

  it('a teammate syncs on her own page and sees the new task', async () => {
    expect((await runCli(world.riya, 'join', 'riya')).code).toBe(0);
    riya = await startUiServer({ cwd: world.riya, port: 0 });
    await act(leader, '/api/tasks', { title: 'Signup page', lane: 'auth' });

    const sync = await act(riya, '/api/sync');
    expect(sync.result.message).toBe('Updated your main (1 commit from your team).');
    expect(sync.snapshot.tasks.map((t) => t.id)).toEqual(['T-001', 'T-002']);
    expect(sync.snapshot.me).toMatchObject({ id: 'riya', role: 'member' });
  });

  it('she starts a task: her folder switches to its branch, and the claim is pushed', async () => {
    const start = await act(riya, '/api/tasks/T-001/start');
    expect(start.result.message).toBe('Started T-001 Login page on branch lanes/T-001-login-page.');
    expect(start.result.details).toContain(
      'Your teammates can see your claim (pushed lanes/T-001-login-page).',
    );
    expect(start.snapshot.branch).toBe('lanes/T-001-login-page');
    expect(start.snapshot.brief?.current?.id).toBe('T-001');
    expect(await gitIn(world.riya, 'branch', '--show-current')).toBe('lanes/T-001-login-page');
    expect(
      await gitIn(world.remote, 'show', 'lanes/T-001-login-page:.team/tasks/T-001-login-page.md'),
    ).toContain('status: in-progress');
  });

  it("assign asks for --force before taking a teammate's started task", async () => {
    await act(leader, '/api/members', { id: 'arjun', name: 'Arjun' });
    const refused = await post(leader, '/api/tasks/T-001/assign', { member: 'arjun' });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe('T-001 is already in progress by riya.');
    expect(refused.body.fix).toContain('--force');

    const assigned = await act(leader, '/api/tasks/T-002/assign', { member: 'riya' });
    expect(assigned.result.message).toBe('Assigned T-002 to riya.');
  });

  it('done insists on committed work, then archives the task and pushes the branch', async () => {
    await writeRepoFile(world.riya, 'src/auth/login.ts', 'export const login = true;\n');
    const dirty = await post(riya, '/api/tasks/T-001/done');
    expect(dirty.status).toBe(400);
    expect(dirty.body.error).toContain("you have changes that aren't committed");

    await gitIn(world.riya, 'add', '-A');
    await gitIn(world.riya, 'commit', '-q', '-m', 'T-001: login form');
    const done = await act(riya, '/api/tasks/T-001/done');
    expect(done.result.message).toBe('Marked T-001 Login page as done (moved to .team/archive/).');
    expect(done.result.details).toEqual([
      'Pushed lanes/T-001-login-page.',
      // The test remote isn't on GitHub, so there's no link to open.
      'Open a pull request from lanes/T-001-login-page into main.',
      "When it's merged, T-001 counts as done for everyone.",
    ]);
    expect(done.snapshot.tasks.find((t) => t.id === 'T-001')?.state).toBe('in-review');
    expect(
      await gitIn(world.remote, 'show', 'lanes/T-001-login-page:.team/archive/T-001-login-page.md'),
    ).toContain('status: done');

    // With force, the leader can still hand it over.
    const forced = await act(leader, '/api/tasks/T-001/assign', { member: 'arjun', force: true });
    expect(forced.result.message).toBe('Assigned T-001 to arjun.');
  });

  it('runs actions one at a time, so two at once both work', async () => {
    const [a, b] = await Promise.all([
      act(leader, '/api/tasks', { title: 'Profile page', lane: 'auth' }),
      act(leader, '/api/tasks', { title: 'Settings page', lane: 'auth' }),
    ]);
    const created = [a.result.message, b.result.message].sort();
    expect(created).toEqual([
      'Created T-003: .team/tasks/T-003-profile-page.md',
      'Created T-004: .team/tasks/T-004-settings-page.md',
    ]);
  });

  it('an idea goes through the inbox and becomes a task that remembers whose it was', async () => {
    // Riya owns one lane, so her idea is for that lane. The leader decides: she asked.
    const idea = await act(riya, '/api/inbox', {
      kind: 'idea',
      title: 'Dark mode toggle',
      details: 'Follow the system setting.',
    });
    expect(idea.result.message).toBe('Asked Shaurya: "Dark mode toggle" (riya-dark-mode-toggle)');
    expect(idea.snapshot.inbox).toEqual([
      {
        id: 'riya-dark-mode-toggle',
        kind: 'idea',
        from: 'riya',
        lane: 'auth',
        title: 'Dark mode toggle',
        details: 'Follow the system setting.',
        talk: null,
        canAccept: false,
        canDecline: true,
      },
    ]);

    const asked = await act(leader, '/api/inbox', {
      kind: 'request',
      lane: 'auth',
      title: 'Password reset',
    });
    expect(asked.result.message).toBe('Asked Riya: "Password reset" (shaurya-password-reset)');
    expect(asked.snapshot.inbox.map((item) => item.id)).toEqual([
      'riya-dark-mode-toggle',
      'shaurya-password-reset',
    ]);

    // Like the CLI, the start of an id is enough.
    const accepted = await act(leader, '/api/inbox/riya-dark/accept');
    expect(accepted.result.message).toBe(
      "Accepted riya-dark-mode-toggle: it's now T-005 (.team/tasks/T-005-dark-mode-toggle.md).",
    );
    expect(accepted.result.details[0]).toBe("Riya builds it; it was Riya's idea.");
    expect(accepted.snapshot.tasks.find((task) => task.id === 'T-005')).toMatchObject({
      owner: 'riya',
      from: 'riya',
      goal: 'Follow the system setting.',
    });
    expect(accepted.snapshot.inbox.map((item) => item.id)).toEqual(['shaurya-password-reset']);
    expect(await gitIn(world.remote, 'log', '--format=%s', '-1', 'main')).toBe(
      'team: accept riya-dark-mode-toggle as T-005',
    );
  });

  it("the owner of a lane says let's talk, and the request stays with her question", async () => {
    const talked = await act(riya, '/api/inbox/shaurya-password-reset/talk', {
      note: 'By email or by phone?',
    });
    expect(talked.result.message).toBe(
      'Told Shaurya you want to talk about "Password reset" first.',
    );
    expect(talked.snapshot.inbox[0]?.talk).toEqual({ by: 'riya', note: 'By email or by phone?' });
  });

  it('the owner of a lane declines a request to it, and the reason is kept in git', async () => {
    const declined = await act(riya, '/api/inbox/shaurya-password-reset/decline', {
      reason: 'Out of scope for the demo.',
    });
    expect(declined.result.message).toBe("Declined shaurya-password-reset: it's out of the inbox.");
    expect(declined.snapshot.inbox).toEqual([]);
    expect(await gitIn(world.remote, 'log', '--format=%B', '-1', 'main')).toBe(
      'team: decline shaurya-password-reset\n\nReason: Out of scope for the demo.',
    );
  });
});

describe('what the action API refuses', () => {
  it("leaders' actions, from a member, with who to ask", async () => {
    const reply = await post(riya, '/api/tasks', { title: 'Sneaky', lane: 'auth' });
    expect(reply).toEqual({
      status: 400,
      body: { error: 'only team leaders can add tasks.', fix: 'ask Shaurya to do it' },
    });
  });

  it('anything that is not a small JSON request from its own page', async () => {
    const noToken = await post(leader, '/api/sync', {}, { headers: { 'X-Stayonlane-Token': '' } });
    expect(noToken.status).toBe(403);

    const form = await post(leader, '/api/sync', {}, { headers: { 'Content-Type': 'text/plain' } });
    expect(form.status).toBe(415);
    expect(form.body.fix).toBe('reload the page that `stayonlane ui` opened');

    const huge = await post(leader, '/api/tasks', { title: 'x'.repeat(70 * 1024), lane: 'auth' });
    expect(huge.status).toBe(413);

    const broken = await post(leader, '/api/tasks', null, { raw: '{"title": ' });
    expect(broken.status).toBe(400);
    expect(broken.body.error).toBe("the request isn't valid JSON.");

    const wrongType = await post(leader, '/api/tasks', { title: 5, lane: 'auth' });
    expect(wrongType.body.error).toBe(
      `the page sent something stayonlane can't read ("title" should be text).`,
    );

    const blank = await post(leader, '/api/tasks/T-002/assign', { member: '  ' });
    expect(blank.body).toEqual({
      error: 'who to assign it to is missing.',
      fix: 'fill in who to assign it to, then try again',
    });

    const unknown = await post(leader, '/api/tasks/T-002/delete');
    expect(unknown.status).toBe(404);
  });

  it('inbox decisions that are not yours, and items that are not there', async () => {
    // The leader owns no lane, so this idea is for no lane yet.
    await act(leader, '/api/inbox', { kind: 'idea', title: 'Team logo' });
    const notHers = await post(riya, '/api/inbox/shaurya-team-logo/accept');
    expect(notHers.body.error).toBe('only Shaurya can accept shaurya-team-logo.');

    const noLane = await post(leader, '/api/inbox/shaurya-team-logo/accept');
    expect(noLane.body.error).toBe("shaurya-team-logo doesn't say which lane it's for.");
    const withLane = await act(leader, '/api/inbox/shaurya-team-logo/accept', { lane: 'auth' });
    expect(withLane.result.details[0]).toBe("Shaurya builds it; it was Shaurya's idea.");

    const missing = await post(leader, '/api/inbox/nope/decline');
    expect(missing.status).toBe(400);
    expect(missing.body.error).toBe(`there's no inbox item "nope".`);

    const wish = await post(riya, '/api/inbox', { kind: 'wish', title: 'More time' });
    expect(wish.body.error).toBe(
      `the page sent something stayonlane can't read ("kind" should be idea or request).`,
    );

    // Only lowercase ids and the two decisions are routes at all.
    expect((await post(leader, '/api/inbox/Team_Logo/accept')).status).toBe(404);
    expect((await post(leader, '/api/inbox/shaurya-team-logo/approve')).status).toBe(404);
  });
});

describe('joining from the page', () => {
  it('links your git email, installs the lane check and team news, and the page knows you', async () => {
    // Arjun cloned the repo after the leader set it up, and opens `ui` before joining.
    await gitIn(world.arjun, 'pull', '-q');
    const arjun = await startUiServer({ cwd: world.arjun, port: 0, cliPath: CLI_PATH });
    try {
      const refused = await post(arjun, '/api/join', {});
      expect(refused.status).toBe(400);
      expect(refused.body.error).toBe(
        'pick who you are, or type your name if you are not on the list.',
      );

      const join = await act(arjun, '/api/join', { member: 'arjun' });
      expect(join.result.message).toBe(
        "Welcome, Arjun! This computer's git email is now linked to you.",
      );
      expect(join.result.details).toEqual([
        'Shared with the team (pushed to main).',
        "Installed the lane check: before each commit, it warns if you change someone else's lane.",
        'Your AI gets team news by itself now, in Claude Code, Codex and Antigravity.',
        'Your AI tool may ask once if you trust this folder or this hook: say yes. In Codex, type /hooks to approve it.',
      ]);
      expect(join.result.warnings).toEqual([]);
      expect(join.snapshot.me).toMatchObject({ id: 'arjun' });
      expect(join.snapshot.members.find((m) => m.id === 'arjun')?.joined).toBe(true);
      expect(await gitIn(world.remote, 'log', '--format=%s', '-1', 'main')).toBe(
        "team: link arjun's email",
      );
      const hook = path.resolve(
        world.arjun,
        await gitIn(world.arjun, 'rev-parse', '--git-path', 'hooks/commit-msg'),
      );
      expect(await readFile(hook, 'utf8')).toContain('stayonlane:hook');
      for (const file of [
        '.claude/settings.local.json',
        '.codex/hooks.json',
        '.agents/hooks.json',
      ]) {
        expect(await readFile(path.join(world.arjun, file), 'utf8')).toContain('news --hook');
      }
      // Personal files: they never show up as something to commit.
      expect(await gitIn(world.arjun, 'status', '--porcelain')).toBe('');
    } finally {
      await arjun.close();
    }
  });
});
