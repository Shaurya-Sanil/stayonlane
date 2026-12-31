// Checking for team news (docs/SPEC.md section 17): download what's new,
// compare the board with how it was at the last check, and add what changed
// to the news log. The board's page, the AI hooks and `sync` all use this.
//
// A check only downloads. Unlike `sync`, it never moves main, never touches a
// file and never pushes, so it can run by itself while someone is working.

import { loadBoard, type Board } from '../board.js';
import { describeRoundChanges, describeTaskChanges } from '../changes.js';
import {
  describeClash,
  describeOthersClash,
  findSameFiles,
  type OthersClash,
  type SameFiles,
  type YourClash,
} from '../clashes.js';
import { fetchInBackground } from '../download.js';
import { git } from '../git.js';
import { gitEmail } from '../identity.js';
import { questionFor, waitsForYou, type InboxItem } from '../inbox.js';
import {
  addEntries,
  changeNews,
  checkedRecently,
  clashKey,
  closeQuestions,
  readNews,
  type News,
  type NewsLine,
  type Seen,
} from '../news.js';
import { ARCHIVE_DIR, PROTOTYPES_DIR, TASKS_DIR, TEAM_DIR } from '../paths.js';
import { remoteUrl, workingTree, type Repo } from '../repo.js';
import { loadTeam, type Member, type Team } from '../team.js';
import { describeAnswers } from './answers.js';
import { describeFileChanges, mainFileChanges } from './team-files.js';
import { teamOnMain } from './view.js';

export interface CheckOptions {
  /** Skip the check if someone did one less than this long ago. */
  maxAgeMs: number;
  /** How long to wait for the download (it may go on by itself after that). */
  fetchWaitMs: number;
  /** How long to wait when another check is running. 0: leave it to that one. */
  lockWaitMs?: number;
  /** Try the download even if the last one failed a moment ago (someone asked for it). */
  tryOffline?: boolean;
}

/** After a failed download, wait this long before trying again: offline is slow to notice. */
const OFFLINE_PAUSE_MS = 3 * 60_000;

/**
 * Checks for news, unless that just happened. Returns the log as it is now.
 * Being offline isn't an error here: the check then covers what's on this
 * computer (`offlineUntil` says the last download failed).
 */
export async function checkForNews(repo: Repo, options: CheckOptions): Promise<News> {
  const current = await readNews(repo.commonDir);
  if (checkedRecently(current, options.maxAgeMs, new Date())) {
    return current;
  }
  const checked = await changeNews(repo.commonDir, options.lockWaitMs ?? 0, async (news) => {
    // Someone else may have checked while we waited for the lock.
    if (!checkedRecently(news, options.maxAgeMs, new Date())) {
      if (news.seen === null) {
        // The first check in this clone: remember how things are before the
        // download, so it can already say what the download brought.
        await recordChanges(repo, news);
      }
      await download(repo, news, options);
      await recordChanges(repo, news);
    }
    return news;
  });
  return checked ?? readNews(repo.commonDir);
}

async function download(repo: Repo, news: News, options: CheckOptions): Promise<void> {
  const now = Date.now();
  const paused = news.offlineUntil !== null && now < Date.parse(news.offlineUntil);
  if (paused && options.tryOffline !== true) {
    return;
  }
  const { remote } = (await loadTeam(workingTree(repo))).config.settings;
  if ((await remoteUrl(repo, remote)) === null) {
    return;
  }
  const result = await fetchInBackground(repo, remote, options.fetchWaitMs);
  news.offlineUntil = result === 'failed' ? new Date(now + OFFLINE_PAUSE_MS).toISOString() : null;
}

/**
 * Compares the board with the last check and adds what changed to the log
 * (inside changeNews). The first time in a clone there's nothing to compare
 * with: it only remembers how things are now.
 */
export async function recordChanges(repo: Repo, news: News): Promise<void> {
  const now = new Date();
  const { team, me, board, inbox } = await loadTeamNow(repo);
  const sameFiles = await findSameFiles(repo, team, board, me?.id ?? null);
  // Only a leader merges other people's work, so only they hear about others.
  const others = me?.role === 'leader' ? sameFiles.others : [];
  const { seen } = news;
  const told = seen?.clashes ?? [];
  const lines = [
    ...describeNewClashes(sameFiles.yours, told),
    ...describeOthersClashes(others, told),
    ...(seen === null ? [] : await describeChanges(repo, seen, { team, me, board, inbox })),
  ];
  addEntries(news, lines, now);
  const waiting = new Set(
    inbox.filter((item) => me !== null && waitsForYou(team, me, item)).map(({ id }) => id),
  );
  closeQuestions(news, (item) => !waiting.has(item));
  news.seen = remember(board, inbox, { ...sameFiles, others }, seen);
  news.checkedAt = now.toISOString();
}

/** How long to wait when another check is running. It may be the one that tells about it. */
const SAME_FILE_WAIT_MS = 3_000;

/**
 * An AI just edited a file that a teammate seems to be changing too
 * (possibleClashes): look properly right away instead of at the next check,
 * so it hears about it before it commits. This doesn't download anything.
 */
export async function checkSameFiles(repo: Repo, possible: string[]): Promise<void> {
  await changeNews(repo.commonDir, SAME_FILE_WAIT_MS, async (news) => {
    if (news.seen === null || possible.every((key) => news.seen?.clashes.includes(key))) {
      return; // Another edit at the same moment was first.
    }
    const { checkedAt } = news;
    await recordChanges(repo, news);
    // Nothing was downloaded, so the next real check shouldn't wait longer.
    news.checkedAt = checkedAt;
    // If it was no clash after all, don't look again at every edit.
    news.seen.clashes = [...new Set([...news.seen.clashes, ...possible])];
  });
}

// ---------------------------------------------------------------------------
// The team as it is right now

interface TeamNow {
  team: Team;
  me: Member | null;
  board: Board;
  inbox: InboxItem[];
}

/**
 * The team, the board and the inbox from the newest main we know. Not from
 * the files on disk: on a task branch those are as old as the branch, so a
 * new teammate or lane would be missing.
 */
async function loadTeamNow(repo: Repo): Promise<TeamNow> {
  const onDisk = await loadTeam(workingTree(repo));
  const [board, email] = await Promise.all([
    loadBoard(repo, onDisk.config.settings),
    gitEmail(repo),
  ]);
  const { team, inbox } = await teamOnMain(repo, board, onDisk);
  const me = email === null ? null : (team.members.find((m) => m.emails.includes(email)) ?? null);
  return { team, me, board, inbox };
}

// ---------------------------------------------------------------------------
// What changed since the last check

const change = (text: string): NewsLine => ({ text, kind: 'change' });

async function describeChanges(
  repo: Repo,
  seen: Seen,
  { team, me, board, inbox }: TeamNow,
): Promise<NewsLine[]> {
  const [files, answers] = await Promise.all([
    mainFileChanges(repo, seen.mainRev, board.mainRev).catch(() => []),
    describeAnswers(repo, team, me, board, seen.mainRev),
  ]);
  // Your own team changes aren't news to you.
  const byOthers =
    files.length === 0 ? new Set<string>() : await changedByOthers(repo, seen, board, me);
  const before = {
    tasks: seen.tasks.map(({ id, owner, state }) => ({
      task: { id, ...(owner !== null && { owner }) },
      state,
    })),
    rounds: seen.rounds.map(({ slug, picked }) => ({ slug, ...(picked !== null && { picked }) })),
  };
  const rounds = board.rounds.filter(({ slug }) => byOthers.has(`${PROTOTYPES_DIR}/${slug}.md`));
  return [
    ...(
      await describeFileChanges(
        repo,
        files.filter((file) => byOthers.has(file.path)),
        seen.mainRev,
        board.mainRev,
      )
    ).map(change),
    ...describeRoundChanges(before, { ...board, rounds }, me, team).map(change),
    ...describeTaskChanges(
      before,
      board,
      me,
      team,
      (entry) => answers.taskIds.has(entry.task.id) || isYourDoing(entry, seen, byOthers, me),
    ).map(change),
    ...describeQuestions(team, me, inbox, seen),
    ...answers.lines,
    ...describeProgress(team, me, board, seen),
  ];
}

/** The team files on main that someone else changed since the last check. */
async function changedByOthers(
  repo: Repo,
  seen: Seen,
  board: Board,
  me: Member | null,
): Promise<Set<string>> {
  // Each commit: \0, its author's email, then the files it touched.
  const { stdout } = await git(
    repo.root,
    [
      'log',
      '--no-merges',
      '--no-renames',
      '--name-only',
      '--format=%x00%ae',
      `${seen.mainRev}..${board.mainRev}`,
      '--',
      `${TEAM_DIR}/`,
    ],
    { allowFailure: true },
  );
  const files = new Set<string>();
  for (const block of stdout.split('\0').slice(1)) {
    const [email = '', ...names] = block.split('\n');
    if (me === null || !me.emails.includes(email.trim().toLowerCase())) {
      names.filter((name) => name !== '').forEach((name) => files.add(name));
    }
  }
  return files;
}

/** Whether a task changed because of something you (or your AI) did yourself. */
function isYourDoing(
  { task, state, fileName }: Board['tasks'][number],
  seen: Seen,
  byOthers: Set<string>,
  me: Member | null,
): boolean {
  if (me === null) {
    return false;
  }
  const before = seen.tasks.find(({ id }) => id === task.id);
  const planChangedByOthers =
    byOthers.has(`${TASKS_DIR}/${fileName}`) || byOthers.has(`${ARCHIVE_DIR}/${fileName}`);
  // You added it, or you gave it to someone.
  if (before === undefined || (before.state === state && before.owner !== (task.owner ?? null))) {
    return !planChangedByOthers;
  }
  // You started or finished it. But "done" is news: someone merged it.
  return task.owner === me.id && state !== 'done';
}

/** New ideas and requests that wait for your yes or no. */
function describeQuestions(
  team: Team,
  me: Member | null,
  inbox: InboxItem[],
  seen: Seen,
): NewsLine[] {
  if (me === null) {
    return [];
  }
  return inbox
    .filter((item) => !seen.inbox.includes(item.id) && waitsForYou(team, me, item))
    .map((item) => ({ ...questionFor(team, me, item), kind: 'question', item: item.id }));
}

/** Commits `start` and `done` make: the task's new state already says it. */
const BOOKKEEPING = /^T-\d{3,}: (start|done)\b/;

/** Teammates who pushed more work on a task that was already going on. */
function describeProgress(team: Team, me: Member | null, board: Board, seen: Seen): NewsLine[] {
  const lines: NewsLine[] = [];
  for (const { task, state, lastCommitAt, lastCommitSubject } of board.tasks) {
    const before = seen.tasks.find(({ id }) => id === task.id);
    const subject = lastCommitSubject ?? '';
    if (
      before === undefined ||
      before.state !== state ||
      (state !== 'in-progress' && state !== 'in-review') ||
      task.owner === undefined ||
      task.owner === me?.id ||
      before.lastCommit === commitKey(lastCommitAt, lastCommitSubject) ||
      BOOKKEEPING.test(subject)
    ) {
      continue;
    }
    const name = team.members.find((member) => member.id === task.owner)?.name ?? task.owner;
    const what = subject.replace(/^T-\d{3,}: /, '');
    lines.push({
      text: `${name} pushed work on ${task.id} ${task.title}: "${what}"`,
      kind: 'work',
    });
  }
  return lines;
}

function describeNewClashes(clashes: YourClash[], told: string[]): NewsLine[] {
  return clashes
    .map((clash) => ({
      ...clash,
      files: clash.files.filter(
        (file) => !told.includes(clashKey(clash.yourTask, clash.theirTask, file)),
      ),
    }))
    .filter((clash) => clash.files.length > 0)
    .map((clash) => ({
      text: `SAME FILE: ${describeClash(clash)}. Agree who changes it before you edit it more`,
      kind: 'clash',
    }));
}

/** For a leader, who'd meet the conflict when merging both. */
function describeOthersClashes(clashes: OthersClash[], told: string[]): NewsLine[] {
  return clashes
    .map((clash) => ({
      ...clash,
      files: clash.files.filter((file) => !told.includes(othersKey(clash, file))),
    }))
    .filter((clash) => clash.files.length > 0)
    .map((clash) => ({
      text: `BEFORE YOU MERGE: ${describeOthersClash(clash)}. Let them agree first how it fits together`,
      kind: 'merge',
    }));
}

const othersKey = ({ tasks: [first, second] }: OthersClash, file: string) =>
  clashKey(first.id, second.id, file);

const commitKey = (at: Date | null, subject: string | null) =>
  at === null ? null : `${at.toISOString()} ${subject ?? ''}`;

/** What the next check compares with. */
function remember(
  board: Board,
  inbox: InboxItem[],
  { yours, others, theirFiles }: SameFiles,
  seen: Seen | null,
): Seen {
  // A clash you were told about stays "told" while both tasks are open, even
  // if it's gone for a moment (you're on another branch): no repeats.
  const open = new Set(
    board.tasks
      .filter(({ state }) => state === 'in-progress' || state === 'in-review')
      .map(({ task }) => task.id),
  );
  const stillOpen = (seen?.clashes ?? []).filter((key) =>
    key.split(' ', 2).every((id) => open.has(id)),
  );
  return {
    mainRev: board.mainRev,
    tasks: board.tasks.map(({ task, state, lastCommitAt, lastCommitSubject }) => ({
      id: task.id,
      owner: task.owner ?? null,
      state,
      lastCommit: commitKey(lastCommitAt, lastCommitSubject),
    })),
    rounds: board.rounds.map(({ slug, picked }) => ({ slug, picked: picked ?? null })),
    inbox: inbox.map(({ id }) => id),
    clashes: [
      ...new Set([
        ...stillOpen,
        ...yours.flatMap(({ yourTask, theirTask, files }) =>
          files.map((file) => clashKey(yourTask, theirTask, file)),
        ),
        ...others.flatMap((clash) => clash.files.map((file) => othersKey(clash, file))),
      ]),
    ],
    theirFiles,
  };
}
