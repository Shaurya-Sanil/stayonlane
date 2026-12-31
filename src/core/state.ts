// Per-clone state in <git common dir>/stayonlane/state.json. It lives inside
// .git/, so it's never committed and each person (each clone) has their own.
// (The team news has its own file next to it: news.ts.)

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Repo } from './repo.js';

export interface LocalState {
  /** When `update` last ran here (ISO time), or null if never. The next update starts there. */
  lastUpdateAt: string | null;
  /** What the leader wants changed in the plan, typed on the board, until the AI has it. */
  planNote: string | null;
  /** `plan review` waits for the leader's answer until this time (ISO), or null. */
  reviewUntil: string | null;
  /** When the leader pressed "Create the report" (ISO time), until the report is saved. */
  reportAskedAt: string | null;
  /** Other people's lanes that were agreed on (`hooks allow`): lane id -> until when (ISO). */
  allowed: Record<string, string>;
}

const EMPTY_STATE: LocalState = {
  lastUpdateAt: null,
  planNote: null,
  reviewUntil: null,
  reportAskedAt: null,
  allowed: {},
};

export function statePath(commonDir: string): string {
  return path.join(commonDir, 'stayonlane', 'state.json');
}

/** Reads the state. A missing or damaged file just means "nothing saved yet". */
export async function readState(repo: Repo): Promise<LocalState> {
  try {
    const raw = JSON.parse(await readFile(statePath(repo.commonDir), 'utf8')) as Record<
      string,
      unknown
    >;
    return {
      lastUpdateAt: time(raw.lastUpdateAt),
      planNote: typeof raw.planNote === 'string' ? raw.planNote : null,
      reviewUntil: time(raw.reviewUntil),
      reportAskedAt: time(raw.reportAskedAt),
      allowed: times(raw.allowed),
    };
  } catch {
    return { ...EMPTY_STATE };
  }
}

/** An ISO time, or null for anything else. */
function time(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

function times(value: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(typeof value === 'object' && value !== null ? value : {}).flatMap(
      ([key, until]) => (time(until) === null ? [] : [[key, until as string]]),
    ),
  );
}

/** Saves the given fields and keeps the rest. */
export async function writeState(repo: Repo, changes: Partial<LocalState>): Promise<void> {
  const file = statePath(repo.commonDir);
  const state = { ...(await readState(repo)), ...changes };
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(state, null, 2)}\n`);
}
