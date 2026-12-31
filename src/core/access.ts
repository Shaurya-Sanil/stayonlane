// Can git reach the team's repo, as the right person? (docs/SPEC.md section 19.1)
//
// In a trial, a hidden GitHub sign-in window kept an AI waiting for nine
// minutes, and then git turned out to be signed in as the wrong account. So
// when nobody is at the keyboard git never opens a window (see git.ts), and
// this file turns its error into what a person can do about it.

import { firstLine, git } from './git.js';
import { githubRepoPath } from './github.js';
import { remoteUrl, type Repo } from './repo.js';

const NOT_SIGNED_IN =
  /could not read (username|password)|authentication failed|interactivity has been disabled|terminal prompts disabled|permission denied \(publickey/i;

/** What git's error says about your login, in plain words, or null if it's about something else. */
export function loginProblem(stderr: string): string | null {
  const denied = /permission to \S+ denied to ([\w-]+)/i.exec(stderr)?.[1];
  if (denied !== undefined) {
    return `git is signed in as ${denied}, who can't push to this repo`;
  }
  if (NOT_SIGNED_IN.test(stderr)) {
    return "git isn't signed in to this repo's host";
  }
  if (/repository not found/i.test(stderr)) {
    return "the account git is signed in with can't see this repo, or it doesn't exist";
  }
  return null;
}

/** The short reason for a failed download or push: the login problem, else git's first line. */
export function remoteProblem(stderr: string): string {
  return loginProblem(stderr) ?? firstLine(stderr);
}

/** True for a reason that came from loginProblem: signing in fixes it, waiting doesn't. */
export function isLoginReason(reason: string): boolean {
  return reason.includes('signed in');
}

/** How to sign in, for a "Fix:" line. The window only opens for a person in their own terminal. */
export function signInFix(url: string | null = null): string {
  const path = (url === null ? null : githubRepoPath(url)) ?? '<owner>/<repo>';
  return (
    'in your own terminal, run "git push -u origin HEAD" and sign in when the window opens. ' +
    'Two GitHub accounts on this computer? Say which one first: ' +
    `git remote set-url origin https://<your GitHub username>@github.com/${path}.git`
  );
}

export type Access =
  | { kind: 'ok' }
  | { kind: 'no-remote' }
  /** Signed out, or signed in as someone who can't push. */
  | { kind: 'login'; reason: string; fix: string }
  /** No internet, or the host is down. */
  | { kind: 'offline'; reason: string };

/**
 * Asks the remote whether you may push, without pushing anything: --dry-run
 * goes through the sign-in and stops there. The branch name is never created.
 */
export async function checkAccess(repo: Repo, remote: string): Promise<Access> {
  const url = await remoteUrl(repo, remote);
  if (url === null) {
    return { kind: 'no-remote' };
  }
  const result = await git(
    repo.root,
    // --no-verify: nothing is pushed, so the repo's own pre-push checks have nothing to check.
    [
      'push',
      '--dry-run',
      '--no-verify',
      '--quiet',
      remote,
      'HEAD:refs/heads/stayonlane-access-check',
    ],
    { allowFailure: true },
  );
  if (result.code === 0) {
    return { kind: 'ok' };
  }
  const reason = loginProblem(result.stderr);
  return reason === null
    ? { kind: 'offline', reason: firstLine(result.stderr) }
    : { kind: 'login', reason, fix: signInFix(url) };
}
