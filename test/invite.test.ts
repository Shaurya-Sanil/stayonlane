// The invite (docs/SPEC.md sections 6.4 and 19.2): what a leader sends each person.
// It gets pasted into group chats, so it must never carry a password or token.

import { describe, expect, it } from 'vitest';
import { repoPageUrl } from '../src/core/github.js';
import { accessPage, cloneLink, hasWork, notJoined, personInvite } from '../src/core/invite.js';
import { stageOf } from '../src/core/start-stage.js';
import { DEFAULT_SETTINGS, type Member, type Team } from '../src/core/team.js';
import type { MainTasks } from '../src/core/todo.js';

describe('cloneLink', () => {
  it('turns any GitHub remote into its https link', () => {
    expect(cloneLink('git@github.com:campus/campus-eats.git')).toBe(
      'https://github.com/campus/campus-eats.git',
    );
    expect(cloneLink('ssh://git@github.com/campus/campus-eats')).toBe(
      'https://github.com/campus/campus-eats.git',
    );
    expect(cloneLink('https://github.com/campus/campus-eats')).toBe(
      'https://github.com/campus/campus-eats.git',
    );
  });

  it('removes a token or password from the link', () => {
    expect(cloneLink('https://riya:ghp_secret123@github.com/campus/campus-eats.git')).toBe(
      'https://github.com/campus/campus-eats.git',
    );
    expect(cloneLink('https://oauth2:glpat-secret@gitlab.com/campus/campus-eats.git')).toBe(
      'https://gitlab.com/campus/campus-eats.git',
    );
  });

  it('keeps other hosts and folders as they are', () => {
    expect(cloneLink('git@gitlab.com:campus/campus-eats.git')).toBe(
      'git@gitlab.com:campus/campus-eats.git',
    );
    expect(cloneLink('C:/projects/remote.git')).toBe('C:/projects/remote.git');
  });
});

const team: Team = {
  config: {
    version: 1,
    project: 'Campus Eats',
    lanes: [
      { id: 'web', paths: ['src/pages/**', 'src/components/**'], owners: ['riya'], rules: [] },
      { id: 'api', paths: ['server/**'], owners: ['shaurya'], rules: [] },
    ],
    shared: [],
    settings: { ...DEFAULT_SETTINGS },
  },
  members: [
    { id: 'shaurya', name: 'Shaurya', role: 'leader', emails: ['s@example.com'] },
    { id: 'riya', name: 'Riya Sharma', role: 'member', emails: [], github: 'riya-s' },
    { id: 'arjun', name: 'Arjun', role: 'member', emails: [] },
  ],
  contracts: [
    { name: 'menu', provider: 'api', consumers: ['web'], summary: 'GET /menu -> dishes' },
  ],
};

const tasks: MainTasks = {
  open: [
    {
      id: 'T-001',
      title: 'Menu page',
      lane: 'web',
      owner: 'riya',
      status: 'todo',
      dependsOn: [],
      contracts: [],
      body: 'Goal: Students see what the canteen has today.\n',
    },
  ],
  done: [],
};

const input = {
  team,
  tasks,
  about: 'An app to order canteen food.\n\nA long second paragraph.',
  remoteUrl: 'https://riya:ghp_secret123@github.com/campus/campus-eats.git',
};

function member(id: string): Member {
  const found = team.members.find((one) => one.id === id);
  if (!found) {
    throw new Error(`no member ${id}`);
  }
  return found;
}

describe('personInvite', () => {
  const riya = personInvite(input, member('riya'));

  it('says what we build, their part, how it fits, and holds the prompt', () => {
    expect(riya).toMatchObject({ id: 'riya', name: 'Riya Sharma', github: 'riya-s' });
    expect(riya.message).toContain(
      "Hi Riya Sharma, you're in the Campus Eats team! We're building: An app to order canteen food.\n",
    );
    expect(riya.message).toContain('Your part: web (src/pages, src/components)');
    expect(riya.message).toContain('- Menu page: Students see what the canteen has today.');
    expect(riya.message).toContain("- You use this from Shaurya's api: GET /menu -> dishes");
    expect(riya.message).toContain('Also building: Shaurya (api)');
    expect(riya.message).toContain('https://github.com/campus/campus-eats.git');
    expect(riya.message).toContain('npx stayonlane join riya');
    expect(riya.message).toMatch(/^[\x20-\x7e\n]*$/); // Plain ASCII, like all CLI text.
  });

  it('never carries a token from the remote', () => {
    expect(riya.message).not.toContain('secret');
  });

  it("has no GitHub steps on another host, where they don't apply", () => {
    const { message } = personInvite(
      { ...input, remoteUrl: 'git@gitlab.com:campus/menu.git' },
      member('riya'),
    );
    expect(message).toContain('git@gitlab.com:campus/menu.git');
    expect(message).not.toContain("Accept GitHub's invite");
  });
});

describe('who gets one', () => {
  it("is people who haven't joined and have something to build", () => {
    expect(notJoined(team).map(({ id }) => id)).toEqual(['riya', 'arjun']);
    expect(hasWork(team, tasks, member('riya'))).toBe(true);
    expect(hasWork(team, tasks, member('arjun'))).toBe(false);
  });

  it('knows the page where the leader gives access', () => {
    expect(accessPage(input.remoteUrl)).toBe(
      'https://github.com/campus/campus-eats/settings/access',
    );
    expect(accessPage('git@gitlab.com:campus/menu.git')).toBeNull();
  });
});

describe('stageOf: the order of a start', () => {
  const folders = new Set(['src', 'src/pages', 'src/components', 'server']);

  it('is the plan, then the skeleton, then ready', () => {
    const empty = { ...team, config: { ...team.config, lanes: [] } };
    expect(stageOf(empty, { open: [], done: [] }, new Set())).toEqual({ kind: 'plan' });
    expect(stageOf(team, tasks, new Set())).toEqual({
      kind: 'skeleton',
      missing: ['src/pages', 'server'],
    });
    expect(stageOf(team, tasks, folders)).toEqual({ kind: 'ready' });
  });
});

describe('repoPageUrl', () => {
  it('is the page on GitHub, and never carries a token from the remote', () => {
    const page = 'https://github.com/campus/campus-eats';
    expect(repoPageUrl('https://riya:secret@github.com/campus/campus-eats.git')).toBe(page);
    expect(repoPageUrl('git@github.com:campus/campus-eats.git')).toBe(page);
    expect(repoPageUrl('git@gitlab.com:campus/menu.git')).toBeNull();
    expect(repoPageUrl(null)).toBeNull();
  });
});
