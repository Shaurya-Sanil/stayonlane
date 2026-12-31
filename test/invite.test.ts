// The invite (docs/SPEC.md sections 6.4 and 18.4): what a leader sends each person.
// It gets pasted into group chats, so it must never carry a password or token.

import { describe, expect, it } from 'vitest';
import { repoPageUrl } from '../src/core/github.js';
import { buildInvite, cloneLink, personInvites } from '../src/core/invite.js';
import { DEFAULT_SETTINGS, type Team } from '../src/core/team.js';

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
    lanes: [],
    shared: [],
    settings: { ...DEFAULT_SETTINGS },
  },
  members: [
    { id: 'shaurya', name: 'Shaurya', role: 'leader', emails: ['s@example.com'] },
    { id: 'riya', name: 'Riya Sharma', role: 'member', emails: [], github: 'riya-s' },
    { id: 'arjun', name: 'Arjun', role: 'member', emails: [] },
  ],
  contracts: [],
};

const ON_GITHUB = {
  project: 'Campus Eats',
  remoteUrl: 'https://riya:ghp_secret123@github.com/campus/campus-eats.git',
  mainBranch: 'main',
};

describe('buildInvite', () => {
  it('sends the group to the to-do list, and says where to give access', () => {
    const invite = buildInvite(ON_GITHUB);
    expect(invite.message).toBe(
      [
        "You're in the Campus Eats team on stayonlane. Two steps:",
        "1. Accept the invite GitHub emails you (it's also on https://github.com/notifications).",
        '2. Open the to-do list, find your name, and paste its prompt into your AI:',
        '   https://github.com/campus/campus-eats/blob/main/TODO.md',
      ].join('\n'),
    );
    expect(invite.message).not.toContain('secret');
    expect(invite.message).toMatch(/^[\x20-\x7e\n]*$/); // Plain ASCII, like all CLI text.
    expect(invite.cloneUrl).toBe('https://github.com/campus/campus-eats.git');
    expect(invite.accessUrl).toBe('https://github.com/campus/campus-eats/settings/access');
  });

  it("says the repo isn't online yet when there's no remote", () => {
    const invite = buildInvite({ project: 'Demo', remoteUrl: null, mainBranch: 'main' });
    expect(invite.cloneUrl).toBeNull();
    expect(invite.accessUrl).toBeNull();
    expect(invite.message).toContain(
      "1. Get the repo from your team leader (it isn't online yet).",
    );
    expect(invite.message).toContain('2. Open TODO.md in it, find your name');
  });

  it('clones first on other hosts, with no GitHub access page', () => {
    const invite = buildInvite({
      project: 'Demo',
      remoteUrl: 'git@gitlab.com:campus/menu.git',
      mainBranch: 'main',
    });
    expect(invite.accessUrl).toBeNull();
    expect(invite.message).toContain('1. Get the repo: git clone git@gitlab.com:campus/menu.git');
  });
});

describe('personInvites', () => {
  it("gives each person who hasn't joined a message with their part of the list", () => {
    const people = personInvites({ ...ON_GITHUB, mainBranch: 'trunk' }, team);
    // Shaurya joined (his email is linked), so only Riya and Arjun get one.
    expect(people.map((person) => [person.id, person.github])).toEqual([
      ['riya', 'riya-s'],
      ['arjun', null],
    ]);
    expect(people[0]?.message).toBe(
      [
        "Hi Riya Sharma, you're in the Campus Eats team. Two steps:",
        "1. Accept the invite GitHub emails you (it's also on https://github.com/notifications).",
        '2. Open your part of the to-do list, and paste its prompt into your AI:',
        '   https://github.com/campus/campus-eats/blob/trunk/TODO.md#riya-sharma',
      ].join('\n'),
    );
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
