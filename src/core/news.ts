// The team news: what teammates did, kept in this clone until everyone who
// needs it has heard it (docs/SPEC.md section 17).
//
// It's a small log in <git common dir>/stayonlane/news.json, so it's never
// committed. Whoever checks for news (the board, an AI's hook, `sync`) adds
// new lines to it. Each reader only remembers how far it has read, so one
// reader never uses up news that another one hasn't seen.
//
// The AI hooks load this file after every edit: keep its imports to node: ones.

import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { TaskState } from './snapshot-types.js';

export interface NewsEntry {
  /** 1, 2, 3...: never reused, so "read up to 7" keeps its meaning. */
  n: number;
  /** When this clone found out (ISO time). */
  at: string;
  text: string;
  kind: NewsKind;
}

/**
 * clash: you and a teammate changed the same file.
 * merge: for a leader, two teammates changed the same file. Nothing to stop
 * editing, but good to know before merging both.
 * change: something started, finished, was added or decided.
 * work: a teammate pushed more commits on their task. Nice to know, but not
 * worth interrupting an AI for: it waits for the next prompt.
 * ask: you pressed a button on the board that is work for your AI (asks.ts).
 */
export type NewsKind = 'clash' | 'merge' | 'change' | 'work' | 'ask';

/** The board as it was at the last check: what the next check compares with. */
export interface Seen {
  mainRev: string | null;
  tasks: { id: string; owner: string | null; state: TaskState; lastCommit: string | null }[];
  rounds: { slug: string; picked: string | null }[];
  inbox: string[];
  /** Same-file warnings already given (clashKey), so each is said once. */
  clashes: string[];
  /**
   * Per unfinished task of a teammate, the files it changes: what the quick
   * look after an edit compares with. An older version didn't save it.
   */
  theirFiles?: Record<string, string[]>;
}

/** Names one file that two tasks both change. */
export function clashKey(task: string, otherTask: string, file: string): string {
  return `${task} ${otherTask} ${file}`;
}

export interface News {
  /** When someone last checked (ISO time), or null if never. */
  checkedAt: string | null;
  /** The last download failed: don't try again before this time. */
  offlineUntil: string | null;
  seen: Seen | null;
  /** Oldest first. */
  entries: NewsEntry[];
  /** Per reader: the last entry it has read, and when it read. */
  readers: Record<string, { upTo: number; at: string }>;
}

/** `sync` and `news` in a terminal. The AI hooks use their session's id instead. */
export const TERMINAL = 'terminal';

const MAX_ENTRIES = 50;
const MAX_READERS = 20;

function newsPath(commonDir: string): string {
  return path.join(commonDir, 'stayonlane', 'news.json');
}

function empty(): News {
  return { checkedAt: null, offlineUntil: null, seen: null, entries: [], readers: {} };
}

/** Reads the log. A missing or damaged file means "no news yet". */
export async function readNews(commonDir: string): Promise<News> {
  try {
    const raw = JSON.parse(await readFile(newsPath(commonDir), 'utf8')) as Partial<News>;
    return {
      ...empty(),
      ...raw,
      entries: Array.isArray(raw.entries) ? raw.entries : [],
      readers: typeof raw.readers === 'object' && raw.readers !== null ? raw.readers : {},
    };
  } catch {
    return empty();
  }
}

/**
 * Changes the log. Several hooks can run at the same moment (an AI making
 * three edits at once), so only one may change it at a time: `change` runs
 * while we hold a lock file, with the log as it is right then. If someone
 * else holds it for longer than `waitMs`, nothing happens and this returns
 * null. No news gets lost: it's still there the next time.
 */
export async function changeNews<T>(
  commonDir: string,
  waitMs: number,
  change: (news: News) => Promise<T> | T,
): Promise<T | null> {
  const file = newsPath(commonDir);
  const lock = `${file}.lock`;
  await mkdir(path.dirname(file), { recursive: true });
  if (!(await takeLock(lock, waitMs))) {
    return null;
  }
  try {
    const news = await readNews(commonDir);
    const result = await change(news);
    await writeFile(file, `${JSON.stringify(news, null, 2)}\n`);
    return result;
  } finally {
    await rm(lock, { force: true });
  }
}

/** A check takes seconds; a lock this old was left behind by one that was stopped. */
const LOCK_IS_STALE_MS = 60_000;

async function takeLock(lock: string, waitMs: number): Promise<boolean> {
  const giveUpAt = Date.now() + waitMs;
  for (;;) {
    try {
      // "wx" fails if the file exists: making it and checking for it is one step.
      await (await open(lock, 'wx')).close();
      return true;
    } catch {
      const age = await stat(lock).then(
        (info) => Date.now() - info.mtimeMs,
        () => 0,
      );
      if (age > LOCK_IS_STALE_MS) {
        await rm(lock, { force: true });
        continue;
      }
    }
    if (Date.now() >= giveUpAt) {
      return false;
    }
    await sleep(100);
  }
}

/** Adds lines to the log (inside changeNews), and drops the oldest ones. */
export function addEntries(news: News, lines: Pick<NewsEntry, 'text' | 'kind'>[], now: Date): void {
  let n = news.entries.at(-1)?.n ?? 0;
  for (const line of lines) {
    n++;
    news.entries.push({ n, at: now.toISOString(), ...line });
  }
  news.entries = news.entries.slice(-MAX_ENTRIES);
}

const DAY_MS = 24 * 60 * 60_000;

/**
 * What came in during the last day, for `brief`: it's read at the start of a
 * session, when nobody knows what the last one heard. Only the changes: brief
 * says itself who is working on what, and which files clash right now.
 */
export function recentNews(news: News, now: Date): string[] {
  return news.entries
    .filter((entry) => entry.kind === 'change' && now.getTime() - Date.parse(entry.at) < DAY_MS)
    .map((entry) => entry.text);
}

/** What `reader` hasn't heard yet, oldest first. */
export function unreadBy(news: News, reader: string): NewsEntry[] {
  const upTo = news.readers[reader]?.upTo ?? startFor(news, reader);
  return news.entries.filter((entry) => entry.n > upTo);
}

/**
 * Where a new reader starts. A new AI session goes on where this clone's
 * last reader stopped: it shouldn't hear last week again, but it should hear
 * what came in since. A terminal starts from the beginning of the log.
 */
function startFor(news: News, reader: string): number {
  return reader === TERMINAL
    ? 0
    : Math.max(0, ...Object.values(news.readers).map(({ upTo }) => upTo));
}

/** Remembers that `reader` has heard everything in the log (inside changeNews). */
export function markRead(news: News, reader: string, now: Date): void {
  news.readers[reader] = { upTo: news.entries.at(-1)?.n ?? 0, at: now.toISOString() };
  // Every AI session is a reader, so forget the ones that haven't read for longest.
  const newest = Object.entries(news.readers)
    .sort(([, a], [, b]) => b.at.localeCompare(a.at))
    .slice(0, MAX_READERS);
  news.readers = Object.fromEntries(newest);
}

/** True if someone checked in the last `maxAgeMs`, so another check can wait. */
export function checkedRecently(news: News, maxAgeMs: number, now: Date): boolean {
  if (news.checkedAt === null) {
    return false;
  }
  const age = now.getTime() - Date.parse(news.checkedAt);
  // A time in the future (the clock was changed) doesn't count.
  return age >= 0 && age < maxAgeMs;
}
