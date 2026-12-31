// What git's error says about your login (docs/SPEC.md section 19.1). The
// messages are real ones, from git and GitHub.

import { describe, expect, it } from 'vitest';
import { isLoginReason, loginProblem, signInFix } from '../src/core/access.js';

describe('loginProblem', () => {
  it('knows the wrong account from no account', () => {
    expect(
      loginProblem('remote: Permission to campus/eats.git denied to riya-s.\nfatal: 403'),
    ).toBe("git is signed in as riya-s, who can't push to this repo");
    expect(
      loginProblem(
        "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
      ),
    ).toBe("git isn't signed in to this repo's host");
    expect(loginProblem('remote: Repository not found.')).toContain("can't see this repo");
  });

  it('leaves other problems alone: signing in would not fix them', () => {
    expect(loginProblem('fatal: Could not resolve host: github.com')).toBeNull();
    expect(isLoginReason('Could not resolve host: github.com')).toBe(false);
  });

  it('gives a fix with this repo in it', () => {
    expect(signInFix('https://github.com/campus/eats.git')).toContain(
      '@github.com/campus/eats.git',
    );
  });
});
