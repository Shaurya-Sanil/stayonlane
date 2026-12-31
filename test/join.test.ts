// Joining (docs/SPEC.md sections 6.1 and 6.4): the invite the leader sends,
// and someone who isn't on the member list adding themselves while joining.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { guessMember, joinTeam } from '../src/core/ops/join.js';
import { openRepo } from '../src/core/repo.js';
import { loadSnapshot } from '../src/core/snapshot.js';
import { gitIn, runCli } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;

async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

beforeAll(async () => {
  world = await createWorld();
  await cli(world.leader, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya');
  await cli(world.leader, 'member', 'add', 'riya', '--name', 'Riya');
});

afterAll(async () => {
  await world.cleanup();
});

describe('invite', () => {
  it('prints a message for each person who has not joined, and warns they have no work', async () => {
    const { stdout, stderr } = await cli(world.leader, 'invite');
    expect(stdout).toBe(
      [
        'Send each person their own message:',
        '',
        '--- To Riya ---',
        "Hi Riya, you're in the Demo team. Two steps:",
        `1. Get the repo: git clone ${world.remote}`,
        '2. Open TODO.md in it, find your name, and paste its prompt into your AI.',
        '--- end ---',
        '',
        '',
      ].join('\n'),
    );
    // Not on GitHub, so there's no access page to link. Riya has no task yet.
    expect(stderr).toBe(
      "Warning: nobody else has a task yet, so they'd join to nothing.\nFix: npx stayonlane plan\n",
    );
  });

  it('keeps TODO.md up to date with every team change', async () => {
    await cli(world.leader, 'lane', 'add', 'web', '--paths', 'src/web/**', '--owner', 'riya');
    await cli(world.leader, 'task', 'new', 'Home page', '--lane', 'web', '--owner', 'riya');
    const todo = await gitIn(world.remote, 'show', 'main:TODO.md');
    expect(todo).toContain('People: [Riya](#riya) | [Shaurya](#shaurya)');
    expect(todo).toContain('## Riya\n\nYour part: web (src/web/**)');
    expect(todo).toContain('- Next: T-001 Home page');
    // Now Riya has work, so the warning is gone.
    const { stderr } = await cli(world.leader, 'invite');
    expect(stderr).toBe('');
  });

  it('is in the init steps', async () => {
    const help = await cli(world.leader, '--help');
    expect(help.stdout).toContain('invite');
  });
});

describe('join', () => {
  it('adds you when you pick "I\'m not on the list"', async () => {
    const result = await joinTeam(await openRepo(world.arjun), {
      choose: async (members) => {
        // Riya, who hasn't joined, comes before Shaurya, who has.
        expect(members.map((member) => member.id)).toEqual(['riya', 'shaurya']);
        return { name: 'Arjun Mehta' };
      },
    });
    expect(result).toMatchObject({ kind: 'created', member: { id: 'arjun-mehta' } });

    // The leader sees it after catching up, like any team change.
    await cli(world.leader, 'sync');
    const snapshot = await loadSnapshot(await openRepo(world.leader), 'local');
    expect(snapshot.members.map((member) => [member.id, member.joined])).toEqual([
      ['arjun-mehta', true],
      ['riya', false],
      ['shaurya', true],
    ]);
  });
});

describe('guessMember', () => {
  const member = (id: string, name: string, joined = false) => ({
    id,
    name,
    role: 'member' as const,
    emails: joined ? [`${id}@example.com`] : [],
  });
  const team = [
    member('shaurya', 'Shaurya', true),
    member('riya', 'Riya Sharma'),
    member('riya-k', 'Riya Kapoor'),
    member('arjun', 'Arjun Mehta'),
  ];

  it('suggests whoever your git name is, among those not joined', () => {
    expect(guessMember(team, '  riya   SHARMA ')?.id).toBe('riya');
    expect(guessMember(team, 'Arjun')?.id).toBe('arjun');
  });

  it('suggests no one when it could be two people, or someone already joined', () => {
    expect(guessMember(team, 'Riya')).toBeNull();
    expect(guessMember(team, 'Shaurya')).toBeNull();
    expect(guessMember(team, '')).toBeNull();
  });
});
