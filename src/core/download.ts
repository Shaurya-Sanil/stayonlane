// Downloading from the remote (`git fetch`). Two kinds:
//
// - fetchRefs: a command needs it now (sync, start, a team change), so it
//   waits for git and reports what went wrong.
// - fetchInBackground: the automatic check for news (docs/SPEC.md section 17).
//   It may never keep anyone waiting or ask for a password.
//
// Both only download. They never touch your files, your branches or main.

import { spawn } from 'node:child_process';
import { utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { git, type GitResult } from './git.js';
import type { Repo } from './repo.js';

/**
 * git writes .git/FETCH_HEAD even when a fetch fails, and that file's time is
 * how we know how old our data is (board.ts, lastFetch). Offline, the board
 * would then say "synced just now". So git leaves the file alone, and we set
 * its time ourselves once a download has really worked.
 */
const LEAVE_FETCH_HEAD = '--no-write-fetch-head';

/** Two downloads at once can both want to move the same branch: one of them gets this error. */
const LOCK_CLASH = /cannot lock ref|unable to create .*\.lock/i;

/** Runs `git fetch <args>` and waits for it. Never throws for a failed download. */
export async function fetchRefs(repo: Repo, args: string[]): Promise<GitResult> {
  const fetch = () =>
    git(repo.root, ['fetch', '--quiet', LEAVE_FETCH_HEAD, ...args], { allowFailure: true });
  let result = await fetch();
  if (result.code !== 0 && LOCK_CLASH.test(result.stderr)) {
    // The automatic check was downloading at the same moment. It's done in a second.
    await sleep(700);
    result = await fetch();
  }
  if (result.code === 0) {
    await markFetched(repo);
  }
  return result;
}

/** Remembers that a download just worked, as the time of FETCH_HEAD. */
export async function markFetched(repo: Repo): Promise<void> {
  const file = path.join(repo.commonDir, 'FETCH_HEAD');
  const now = new Date();
  // The first download in this clone: there's no file to touch yet.
  await utimes(file, now, now).catch(() => writeFile(file, '').catch(() => undefined));
}

export type BackgroundFetch =
  | 'done'
  | 'failed'
  /** Slow network: it goes on by itself, and the next check sees what it brought. */
  | 'still-running';

/**
 * Downloads every branch, but waits at most `waitMs` for it. We never kill a
 * slow download: stopping git halfway can leave a lock file behind that blocks
 * the next one. It runs on its own instead (detached), and gives up by itself
 * when nothing arrives for 20 seconds.
 */
export function fetchInBackground(
  repo: Repo,
  remote: string,
  waitMs: number,
): Promise<BackgroundFetch> {
  return new Promise((resolve) => {
    const child = spawn(
      'git',
      [
        '-c',
        'http.lowSpeedLimit=1',
        '-c',
        'http.lowSpeedTime=20',
        'fetch',
        '--quiet',
        LEAVE_FETCH_HEAD,
        '--prune',
        remote,
      ],
      {
        cwd: repo.root,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        // Nobody is there to answer a login question: fail instead of asking.
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
      },
    );
    const timer = setTimeout(() => {
      child.unref(); // Our own process may end while git goes on.
      resolve('still-running');
    }, waitMs);
    child.on('error', () => {
      clearTimeout(timer);
      resolve('failed');
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        void markFetched(repo).then(() => resolve('done'));
      } else {
        resolve('failed');
      }
    });
  });
}
