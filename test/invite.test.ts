// The invite (docs/SPEC.md section 6.4): the message a leader sends the group.
// It gets pasted into group chats, so it must never carry a password or token.

import { describe, expect, it } from 'vitest';
import { repoPageUrl } from '../src/core/github.js';
import { buildInvite, cloneFolder, cloneLink } from '../src/core/invite.js';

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

describe('cloneFolder', () => {
  it('is the folder git clone makes', () => {
    expect(cloneFolder('https://github.com/campus/campus-eats.git')).toBe('campus-eats');
    expect(cloneFolder('git@gitlab.com:campus/menu')).toBe('menu');
    expect(cloneFolder('C:\\projects\\remote.git\\')).toBe('remote');
  });
});

describe('buildInvite', () => {
  it('says how to install, get the repo and join, and where to give access', () => {
    const invite = buildInvite({
      project: 'Campus Eats',
      command: 'npx stayonlane',
      remoteUrl: 'https://riya:ghp_secret123@github.com/campus/campus-eats.git',
    });
    expect(invite.message).toBe(
      [
        "You're in the Campus Eats team on stayonlane. To join (about 5 minutes):",
        '1. Install Node.js 22.20 or newer (https://nodejs.org) and git.',
        '2. Get the repo:   git clone https://github.com/campus/campus-eats.git',
        '3. Join the team:  cd campus-eats   then   npx stayonlane join',
        "It shows your part and your first task. To see the team's board:  npx stayonlane ui",
      ].join('\n'),
    );
    expect(invite.message).not.toContain('secret');
    expect(invite.message).toMatch(/^[\x20-\x7e\n]*$/); // Plain ASCII, like all CLI text.
    expect(invite.cloneUrl).toBe('https://github.com/campus/campus-eats.git');
    expect(invite.accessUrl).toBe('https://github.com/campus/campus-eats/settings/access');
  });

  it("says the repo isn't online yet when there's no remote", () => {
    const invite = buildInvite({ project: 'Demo', command: 'npx stayonlane', remoteUrl: null });
    expect(invite.cloneUrl).toBeNull();
    expect(invite.accessUrl).toBeNull();
    expect(invite.message).toContain("Get the repo from your team leader (it isn't online yet).");
    expect(invite.message).toContain("in the repo's folder, run  npx stayonlane join");
  });

  it('has no GitHub access page for other hosts', () => {
    const invite = buildInvite({
      project: 'Demo',
      command: 'npx stayonlane',
      remoteUrl: 'git@gitlab.com:campus/menu.git',
    });
    expect(invite.accessUrl).toBeNull();
    expect(invite.message).toContain('git clone git@gitlab.com:campus/menu.git');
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
