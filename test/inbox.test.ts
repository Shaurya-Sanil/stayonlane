// The ideas inbox (docs/SPEC.md section 14.5): anyone proposes or requests,
// leaders and lane owners accept, and the task remembers whose idea it was.
// Three teammates, real commits, a bare repo playing GitHub.

import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import {
  findInboxItem,
  newInboxId,
  parseInboxItem,
  serializeInboxItem,
  type InboxItem,
} from '../src/core/inbox.js';
import { gitIn, runCli } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

describe('inbox item files', () => {
  const item: InboxItem = {
    id: 'riya-dark-mode-toggle',
    kind: 'idea',
    from: 'riya',
    lane: 'web',
    title: 'Dark mode toggle',
    details: 'A switch in the header that remembers the choice.',
  };

  it('writes the format from SPEC section 14.5, and reads it back', () => {
    const text = serializeInboxItem(item);
    expect(text).toBe(
      [
        '---',
        'kind: idea',
        'from: riya',
        'lane: web',
        'title: Dark mode toggle',
        '---',
        'A switch in the header that remembers the choice.',
        '',
      ].join('\n'),
    );
    expect(parseInboxItem(text, 'riya-dark-mode-toggle.md')).toEqual(item);
  });

  it('explains a kind it does not know', () => {
    expect(() =>
      parseInboxItem('---\nkind: wish\nfrom: riya\ntitle: x\n---\n', 'riya-x.md'),
    ).toThrow('.team/inbox/riya-x.md: kind "wish" isn\'t one of idea, request.');
  });

  it('names items after their author and title, never reusing a name', () => {
    expect(newInboxId('riya', 'Dark mode toggle!', [])).toBe('riya-dark-mode-toggle');
    expect(newInboxId('riya', 'Dark mode toggle', ['riya-dark-mode-toggle'])).toBe(
      'riya-dark-mode-toggle-2',
    );
  });

  it('finds an item by its id or a unique start of it', () => {
    const other = { ...item, id: 'riya-dark-theme-colors' };
    const items = [item, other];
    expect(findInboxItem(items, 'riya-dark-mode-toggle.md', 'npx stayonlane')).toBe(item);
    expect(findInboxItem(items, 'riya-dark-m', 'npx stayonlane')).toBe(item);
    expect(() => findInboxItem(items, 'riya-dark', 'npx stayonlane')).toThrow(
      '"riya-dark" matches more than one item: riya-dark-mode-toggle, riya-dark-theme-colors.',
    );
    expect(() => findInboxItem(items, 'nope', 'npx stayonlane')).toThrow(
      'there\'s no inbox item "nope".',
    );
  });
});

let world: World;

async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

/** The newest commit message on the remote's main. */
async function lastTeamCommit(): Promise<string> {
  return gitIn(world.remote, 'log', '-1', '--format=%B', 'main');
}

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
  await cli(L, 'lane', 'add', 'auth', '--paths', 'src/auth/**', '--owner', 'riya');
  await cli(L, 'lane', 'add', 'ui', '--paths', 'src/ui/**', '--owner', 'arjun');
  await cli(world.riya, 'join', 'riya', '--no-hooks');
  await cli(world.arjun, 'join', 'arjun', '--no-hooks');
}, 300_000);

afterAll(async () => {
  await world.cleanup();
});

// The steps build on each other, like a real afternoon: run them in order.
describe('propose, request, inbox', () => {
  it('tells everyone the AGENTS.md way to ask, instead of editing', async () => {
    const result = await gitIn(world.leader, 'show', 'main:AGENTS.md');
    expect(result).toContain('offer to ask: `npx stayonlane request <lane> "<what>"`.');
    expect(result).toContain('Ask the leader: `npx stayonlane request "<what>"`.');
  });

  it('starts empty, with how to add something', async () => {
    const { stdout } = await cli(world.arjun, 'inbox');
    expect(stdout).toContain('The inbox is empty (');
    expect(stdout).toContain('Have an idea? npx stayonlane request "<idea>"');
  });

  it('lets anyone propose an idea, for their own lane by default', async () => {
    const { stdout } = await cli(
      world.riya,
      'request',
      'Remember me checkbox',
      '--details',
      'Stay logged in\nfor 30 days.',
    );
    expect(stdout).toContain('Asked Shaurya: "Remember me checkbox" (riya-remember-me-checkbox)');
    expect(stdout).toContain('Shared with the team (pushed to main).');
    expect(stdout).toContain('The answer comes back by itself.');
    expect(await lastTeamCommit()).toBe('team: idea from riya: Remember me checkbox');
    const file = await gitIn(world.remote, 'show', 'main:.team/inbox/riya-remember-me-checkbox.md');
    expect(file).toBe(
      [
        '---',
        'kind: idea',
        'from: riya',
        'lane: auth',
        'title: Remember me checkbox',
        '---',
        'Stay logged in',
        'for 30 days.',
      ].join('\n'),
    );
  });

  it('lets anyone ask another lane for a change, instead of editing it', async () => {
    const { stdout } = await cli(
      world.arjun,
      'request',
      'auth',
      'Add',
      'avatar_url',
      'to the user API',
      '--details',
      'The navbar shows the picture.',
    );
    expect(stdout).toContain(
      'Asked Shaurya or Riya: "Add avatar_url to the user API" (arjun-add-avatar-url-to-the-user-api)',
    );
    expect(await lastTeamCommit()).toBe(
      'team: request to auth from arjun: Add avatar_url to the user API',
    );
  });

  it('explains a lane that does not exist', async () => {
    const result = await runCli(world.arjun, 'request', 'payments', 'Refunds');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('Error: there\'s no lane called "payments".');
    expect(result.stderr).toContain('Fix: use one of: auth, ui');
    // Only a lane, and not what for.
    const only = await runCli(world.arjun, 'request', 'auth');
    expect(only.stderr).toContain('Fix: npx stayonlane request auth "<what>"');
  });

  it('lists the items, and marks the ones you can decide', async () => {
    await gitIn(world.riya, 'pull', '-q');
    const riya = await cli(world.riya, 'inbox');
    expect(riya.stdout).toMatch(/^Inbox: 2 items \(as of last fetch: .*\)\n\n/);
    expect(riya.stdout).toContain(
      [
        'arjun-add-avatar-url-to-the-user-api: Add avatar_url to the user API',
        '  request from Arjun to lane auth; you can accept or decline it',
        '  The navbar shows the picture.',
        'riya-remember-me-checkbox: Remember me checkbox',
        '  idea from Riya, for lane auth; waiting for Shaurya',
        '  Stay logged in for 30 days.',
        '',
        'Next: npx stayonlane inbox accept <item>   (it becomes a task; add --owner <id> to choose who builds it)',
        'Or: npx stayonlane inbox decline <item> --reason "<why>"',
        'Or talk first: npx stayonlane inbox talk <item> "<what about>"',
      ].join('\n'),
    );

    // Arjun decides neither; he's told who does, and gets no Next line.
    const arjun = await cli(world.arjun, 'inbox');
    expect(arjun.stdout).toContain(
      '  request from Arjun to lane auth; waiting for Shaurya or Riya',
    );
    expect(arjun.stdout).toContain('  idea from Riya, for lane auth; Shaurya decides');
    expect(arjun.stdout).not.toContain('Next:');
  });

  it("puts a line in the brief of whoever decides, and nobody else's", async () => {
    const riya = await cli(world.riya, 'brief');
    expect(riya.stdout).toContain("ASK YOUR PERSON (Yes, No or Let's talk?)");
    expect(riya.stdout).toContain(
      '- Arjun asks for your part auth: "Add avatar_url to the user API" ("The navbar shows the picture.")\n' +
        '  Yes: npx stayonlane inbox accept arjun-add-avatar-url-to-the-user-api | No: ',
    );
    // Her own idea isn't a question for her: the leader decides.
    expect(riya.stdout).not.toContain('Remember me checkbox');
    const arjun = await cli(world.arjun, 'brief');
    expect(arjun.stdout).not.toContain('ASK YOUR PERSON');
  });

  it('refuses to let someone else accept an item', async () => {
    const result = await runCli(world.arjun, 'inbox', 'accept', 'riya-remember');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('Error: only Shaurya can accept riya-remember-me-checkbox.');
    // Not her own either: she asked, so someone else says yes.
    const own = await runCli(world.riya, 'inbox', 'accept', 'riya-remember');
    expect(own.stderr).toContain('Error: only Shaurya can accept riya-remember-me-checkbox.');
  });

  it('turns an idea into a task for whoever had it, and credits them', async () => {
    // The leader types only the start of the id.
    const { stdout } = await cli(world.leader, 'inbox', 'accept', 'riya-rem');
    expect(stdout).toContain(
      "Accepted riya-remember-me-checkbox: it's now T-001 (.team/tasks/T-001-remember-me-checkbox.md).",
    );
    expect(stdout).toContain("Riya builds it; it was Riya's idea.");
    expect(await lastTeamCommit()).toBe('team: accept riya-remember-me-checkbox as T-001');
    const task = await gitIn(
      world.remote,
      'show',
      'main:.team/tasks/T-001-remember-me-checkbox.md',
    );
    expect(task).toContain(
      'owner: riya\nstatus: todo\nfrom: riya\n---\nGoal: Stay logged in for 30 days.',
    );
    // The item left the inbox in the same commit.
    const files = await gitIn(world.remote, 'ls-tree', '-r', '--name-only', 'main', '.team/inbox');
    expect(files).toBe('.team/inbox/arjun-add-avatar-url-to-the-user-api.md');
  });

  it('turns a request into an open task in that lane, when its owner accepts', async () => {
    const { stdout } = await cli(world.riya, 'inbox', 'accept', 'arjun-add');
    expect(stdout).toContain("Accepted arjun-add-avatar-url-to-the-user-api: it's now T-002");
    expect(stdout).toContain("It's open for lane auth to start; it came from Arjun.");
    const task = await gitIn(
      world.remote,
      'show',
      'main:.team/tasks/T-002-add-avatar-url-to-the-user-api.md',
    );
    expect(task).not.toContain('owner:');
    expect(task).toContain('lane: auth\nstatus: todo\nfrom: arjun');
  });

  it('asks for a lane when an idea has none, and lets people decline with a reason', async () => {
    // The leader owns no lane, so the idea has none.
    // `propose` is the old name of `request`: an older AGENTS.md still says it.
    await cli(world.leader, 'propose', 'Write the README');
    const accept = await runCli(world.leader, 'inbox', 'accept', 'shaurya-write');
    expect(accept.code).toBe(1);
    expect(accept.stderr).toContain(
      "Error: shaurya-write-the-readme doesn't say which lane it's for.",
    );
    expect(accept.stderr).toContain(
      'Fix: npx stayonlane inbox accept shaurya-write-the-readme --lane <lane>',
    );

    const decline = await cli(
      world.leader,
      'inbox',
      'decline',
      'shaurya-write-the-readme',
      '--reason',
      'Arjun already wrote one.',
    );
    expect(decline.stdout).toContain("Declined shaurya-write-the-readme: it's out of the inbox.");
    expect(await lastTeamCommit()).toBe(
      'team: decline shaurya-write-the-readme\n\nReason: Arjun already wrote one.',
    );
  });

  it('shows whose ideas became tasks in the report', async () => {
    await gitIn(world.leader, 'pull', '-q');
    const { stdout } = await cli(world.leader, 'report');
    expect(stdout).toContain(
      'Arjun (arjun), lanes: ui\n  Tasks: none yet\n  Commits: none yet\n  Ideas: 1 became a task',
    );
    // T-001 is Riya's; T-002 (Arjun's request) is open for her lane.
    expect(stdout).toContain(
      'Riya (riya), lanes: auth\n  Tasks: 1 to do\n  Commits: none yet\n  Ideas: 1 became a task',
    );

    const part = await cli(world.leader, 'report', '--member', 'arjun');
    expect(part.stdout).toContain(
      'Your ideas that became tasks\n  T-002 Add avatar_url to the user API (todo)',
    );
  });
});
