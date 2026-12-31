// The board that opens by itself (docs/SPEC.md section 19.3). In two trials
// nobody knew there was a board, because someone had to know the command. So
// `plan review` and `join` start the server in the background and open the
// page. It's one per clone, and it stops by itself when nobody uses it.
//
// The running server leaves its address and secret token in .git/stayonlane/
// ui.json: never committed, and only on this computer.

import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Repo } from '../core/repo.js';
import { packageVersion } from '../core/version.js';
import { TOKEN_HEADER } from './server.js';

export interface BoardInfo {
  url: string;
  token: string;
  version: string;
}

export interface RunningBoard {
  url: string;
  /** Someone has the page in front of them right now: no need for a second tab. */
  pageOpen: boolean;
}

/** How long a new server gets to answer. It takes about a second. */
const START_WAIT_MS = 10_000;
/** The open page asks every 10 seconds, so a page seen this recently is still open. */
const PAGE_IS_OPEN_MS = 15_000;

function infoPath(repo: Repo): string {
  return path.join(repo.commonDir, 'stayonlane', 'ui.json');
}

/** Called by the server itself once it listens. */
export async function saveBoardInfo(repo: Repo, info: Omit<BoardInfo, 'version'>): Promise<void> {
  const file = infoPath(repo);
  await mkdir(path.dirname(file), { recursive: true });
  // 0600: the token lets a program on this computer press the page's buttons.
  await writeFile(file, JSON.stringify({ ...info, version: packageVersion() }), { mode: 0o600 });
}

/** Called when the server stops, unless a newer one has taken over the file. */
export async function forgetBoardInfo(repo: Repo, url: string): Promise<void> {
  if ((await readInfo(repo))?.url === url) {
    await rm(infoPath(repo), { force: true });
  }
}

async function readInfo(repo: Repo): Promise<BoardInfo | null> {
  try {
    const raw = JSON.parse(await readFile(infoPath(repo), 'utf8')) as Partial<BoardInfo>;
    // Only ever talk to this computer, whatever the file says.
    return typeof raw.url === 'string' &&
      /^http:\/\/127\.0\.0\.1:\d+\/$/.test(raw.url) &&
      typeof raw.token === 'string'
      ? { url: raw.url, token: raw.token, version: String(raw.version) }
      : null;
  } catch {
    return null;
  }
}

/** The board that's running for this clone, or null. */
export async function findBoard(repo: Repo): Promise<(RunningBoard & BoardInfo) | null> {
  const info = await readInfo(repo);
  if (info === null) {
    return null;
  }
  try {
    const response = await fetch(`${info.url}api/health`, {
      headers: { [TOKEN_HEADER]: info.token },
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) {
      return null; // Another program has the port now.
    }
    const { pageSeenMsAgo } = (await response.json()) as { pageSeenMsAgo: number | null };
    return { ...info, pageOpen: pageSeenMsAgo !== null && pageSeenMsAgo < PAGE_IS_OPEN_MS };
  } catch {
    return null;
  }
}

/** Stops this clone's board. False if none was running. */
export async function stopBoard(repo: Repo): Promise<boolean> {
  const board = await findBoard(repo);
  if (board === null) {
    return false;
  }
  await fetch(`${board.url}api/stop`, {
    method: 'POST',
    headers: { [TOKEN_HEADER]: board.token },
    signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined);
  return true;
}

/**
 * The board for this clone, started if needed. Null if it couldn't start (a
 * sandboxed AI tool may not allow it): then the person runs `ui` themselves.
 */
export async function ensureBoard(repo: Repo, cliPath: string): Promise<RunningBoard | null> {
  const running = await findBoard(repo);
  if (running !== null) {
    if (running.version === packageVersion()) {
      return running;
    }
    await stopBoard(repo); // From before an update: the new one takes over.
  }
  try {
    const child = spawn(
      process.execPath,
      [cliPath, 'ui', '--no-open', '--background', '--folder', repo.root],
      {
        // Not in the project: Windows won't delete a folder that a program works in.
        cwd: os.homedir(),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    child.on('error', () => undefined);
    child.unref();
  } catch {
    return null;
  }
  const giveUpAt = Date.now() + START_WAIT_MS;
  while (Date.now() < giveUpAt) {
    await sleep(150);
    const board = await findBoard(repo);
    if (board !== null) {
      return board;
    }
  }
  return null;
}
