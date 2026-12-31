// request, and inbox accept/decline/talk (docs/SPEC.md sections 14.5 and 21).
// Each one is a single team change, like the leader's commands, but anyone
// can propose or request: that's the point.

import { lastFetch } from '../board.js';
import { LanesError } from '../errors.js';
import {
  MAX_TITLE_LENGTH,
  canAccept,
  canDecline,
  deciders,
  findInboxItem,
  inboxPath,
  newInboxId,
  readInbox,
  serializeInboxItem,
  type InboxItem,
} from '../inbox.js';
import { gitEmail } from '../identity.js';
import { changeNews, closeQuestions } from '../news.js';
import { INBOX_DIR, TEAM_FILE } from '../paths.js';
import { atCommit, type Repo } from '../repo.js';
import {
  commitTeamChange,
  type TeamChangeOutcome,
  type TeamChangeRequest,
} from '../team-commit.js';
import { findLane, lanesOf, loadTeam, type Lane, type Member, type Team } from '../team.js';
import { clipText, slugify } from '../text.js';
import { addTask, taskIdsOnBranches } from './leader.js';
import { loadFreshTeam, loadTeamAndMe, mainTarget } from './shared.js';

export interface InboxChange {
  outcome: TeamChangeOutcome;
  /** The team as it was read before the change, for the next-step lines. */
  team: Team;
  /** settings.command */
  command: string;
  /** The item's id (propose, request) or the item that was handled (accept, decline). */
  item: InboxItem;
  /** Who ran it: you. */
  by: string;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// propose and request

export interface ProposeOptions {
  title: string;
  /** Defaults to your lane, if you have exactly one. */
  lane?: string;
  details?: string;
}

/** Anyone suggests work, by default for their own lane. */
export async function propose(repo: Repo, options: ProposeOptions): Promise<InboxChange> {
  const { team, me } = await loadTeamAndMe(repo);
  const title = checkTitle(options.title, 'idea', 'Dark mode toggle');
  let lane = options.lane;
  if (lane === undefined) {
    const mine = lanesOf(team, me.id);
    lane = mine.length === 1 ? mine[0]?.id : undefined;
  }
  if (findLane(team, title) !== undefined) {
    throw new LanesError(
      `what do you need from ${title}?`,
      `${team.config.settings.command} request ${title} "<what>"`,
    );
  }
  return addItem(repo, team, me, {
    kind: 'idea',
    title,
    details: options.details ?? '',
    ...(lane !== undefined && { lane }),
  });
}

export interface RequestOptions {
  lane: string;
  title: string;
  details?: string;
}

/** Asks another lane for a change, instead of editing its files. */
export async function request(repo: Repo, options: RequestOptions): Promise<InboxChange> {
  const { team, me } = await loadTeamAndMe(repo);
  const title = checkTitle(options.title, 'request', 'Add avatar_url to the user API');
  return addItem(repo, team, me, {
    kind: 'request',
    title,
    lane: options.lane,
    details: options.details ?? '',
  });
}

async function addItem(
  repo: Repo,
  team: Team,
  me: Member,
  fields: Omit<InboxItem, 'id' | 'from'>,
): Promise<InboxChange> {
  const warnings: string[] = [];
  let item: InboxItem = { ...fields, id: '', from: me.id };
  const what = fields.kind === 'idea' ? 'idea' : `request to ${fields.lane ?? ''}`;

  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), {
    message: `team: ${what} from ${me.id}: ${fields.title}`,
    slug: `${fields.kind}-${me.id}-${slugify(fields.title, 30)}`,
    async apply(files) {
      warnings.length = 0;
      const current = await loadTeam(files);
      if (fields.lane !== undefined) {
        const lane = requireLane(current, fields.lane);
        if (fields.kind === 'request' && lane.owners.includes(me.id)) {
          warnings.push(
            `you own lane ${lane.id} yourself, so you don't need to ask: it's in the inbox anyway.`,
          );
        }
      }
      const taken = (await files.list(INBOX_DIR)).map((name) => name.replace(/\.md$/, ''));
      item = { ...item, id: newInboxId(me.id, fields.title, taken) };
      files.write(inboxPath(item.id), serializeInboxItem(item));
    },
  });
  return { outcome, team, command: team.config.settings.command, item, by: me.id, warnings };
}

function checkTitle(raw: string, kind: string, example: string): string {
  // Details can be long; the title is what people read in lists.
  const title = raw.trim().replace(/\s+/g, ' ');
  if (title === '' || title.length > MAX_TITLE_LENGTH) {
    throw new LanesError(
      `the ${kind} should be 1-${MAX_TITLE_LENGTH} characters.`,
      `say it short, e.g. "${example}", and put the rest in --details "..."`,
    );
  }
  return title;
}

// ---------------------------------------------------------------------------
// inbox (the list)

export interface InboxView {
  team: Team;
  /** You, or null if your git email isn't linked yet (the list still works). */
  me: Member | null;
  items: InboxItem[];
  fetchedAt: Date | null;
}

/**
 * The items on main: the newer of your main and the last fetched one, so it
 * works on a task branch too. Offline, like status: sync first for the latest.
 */
export async function loadInbox(repo: Repo): Promise<InboxView> {
  const [{ team, base }, email, fetchedAt] = await Promise.all([
    loadFreshTeam(repo, 'none'),
    gitEmail(repo),
    lastFetch(repo),
  ]);
  const items = base === null ? [] : await readInbox(atCommit(repo, base));
  const me =
    email === null ? null : (team.members.find((member) => member.emails.includes(email)) ?? null);
  return { team, me, items, fetchedAt };
}

// ---------------------------------------------------------------------------
// inbox accept / decline

export interface AcceptOptions {
  /** What the person typed: an id, or the start of one. */
  item: string;
  /** Who builds it. Defaults to whoever proposed an idea; a request stays open. */
  owner?: string;
  /** Needed when an idea has no lane. */
  lane?: string;
}

export interface AcceptResult extends InboxChange {
  taskId: string;
  taskFile: string;
  /** Who builds it, or undefined if it's open for its lane. */
  owner: string | undefined;
  lane: string;
}

/** Turns an item into a task, in one commit: the task is added and the item removed. */
export async function acceptItem(repo: Repo, options: AcceptOptions): Promise<AcceptResult> {
  const { team, me } = await loadTeamAndMe(repo);
  const { command } = team.config.settings;
  const warnings: string[] = [];
  const branchIds = await taskIdsOnBranches(repo, team);
  let accepted: InboxItem | null = null;
  let created = { id: '', file: '' };
  let owner: string | undefined;
  let lane = '';

  const change: TeamChangeRequest = {
    message: 'team: accept an inbox item',
    slug: `accept-${slugify(options.item, 30)}`,
    async apply(files) {
      warnings.length = 0;
      const current = await loadTeam(files);
      const item = findInboxItem(await readInbox(files), options.item, command);
      if (!canAccept(current, me, item)) {
        throw new LanesError(
          `only ${deciders(current, item)} can accept ${item.id}.`,
          `ask them, or decline your own item with: ${command} inbox decline ${item.id}`,
        );
      }
      const chosenLane = options.lane ?? item.lane;
      if (chosenLane === undefined) {
        throw new LanesError(
          `${item.id} doesn't say which lane it's for.`,
          `${command} inbox accept ${item.id} --lane <lane>`,
        );
      }
      // An idea goes to whoever had it: they get to build their own idea.
      owner = options.owner ?? (item.kind === 'idea' ? item.from : undefined);
      lane = chosenLane;
      created = await addTask(
        files,
        branchIds,
        {
          title: item.title,
          lane: chosenLane,
          from: item.from,
          ...(owner !== undefined && { owner }),
          ...(item.details !== '' && { goal: item.details.replace(/\s+/g, ' ') }),
        },
        warnings,
      );
      files.remove(inboxPath(item.id));
      accepted = item;
      // The task id is only known now, and it's worth having in `git log`.
      change.message = `team: accept ${item.id} as ${created.id}`;
    },
  };
  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), change);
  await closeQuestion(repo, required(accepted));
  return {
    outcome,
    team,
    command,
    item: required(accepted),
    by: me.id,
    warnings,
    taskId: created.id,
    taskFile: created.file,
    owner,
    lane,
  };
}

export interface DeclineOptions {
  item: string;
  /** Goes in the commit message, so the person who proposed it can read why. */
  reason?: string;
}

/** Removes an item. The reason, if any, goes in the commit message. */
export async function declineItem(repo: Repo, options: DeclineOptions): Promise<InboxChange> {
  const { team, me } = await loadTeamAndMe(repo);
  const { command } = team.config.settings;
  const reason = options.reason?.trim() ?? '';
  let declined: InboxItem | null = null;

  const change: TeamChangeRequest = {
    message: 'team: decline an inbox item',
    slug: `decline-${slugify(options.item, 30)}`,
    async apply(files) {
      const current = await loadTeam(files);
      const item = findInboxItem(await readInbox(files), options.item, command);
      if (!canDecline(current, me, item)) {
        throw new LanesError(
          `only ${deciders(current, item)} (or ${item.from}, who made it) can decline ${item.id}.`,
          'ask one of them',
        );
      }
      files.remove(inboxPath(item.id));
      declined = item;
      change.message = `team: decline ${item.id}${reason !== '' ? `\n\nReason: ${reason}` : ''}`;
    },
  };
  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), change);
  await closeQuestion(repo, required(declined));
  return { outcome, team, command, item: required(declined), by: me.id, warnings: [] };
}

export interface TalkOptions {
  item: string;
  /** What to talk about, so they can think about it before you do. */
  note?: string;
}

/**
 * "Let's talk": no yes and no no yet. The item stays, with who wants to talk
 * and about what, and the person who asked hears it.
 */
export async function talkAboutItem(repo: Repo, options: TalkOptions): Promise<InboxChange> {
  const { team, me } = await loadTeamAndMe(repo);
  const { command } = team.config.settings;
  const note = clipText((options.note ?? '').trim().replace(/\s+/g, ' '), MAX_TALK_LENGTH);
  let talked: InboxItem | null = null;

  const change: TeamChangeRequest = {
    message: 'team: talk about an inbox item',
    slug: `talk-${slugify(options.item, 30)}`,
    async apply(files) {
      const current = await loadTeam(files);
      const item = findInboxItem(await readInbox(files), options.item, command);
      if (!canAccept(current, me, item)) {
        throw new LanesError(
          `only ${deciders(current, item)} can answer ${item.id}.`,
          'you can just message them',
        );
      }
      talked = { ...item, talk: { by: me.id, note } };
      files.write(inboxPath(item.id), serializeInboxItem(talked));
      change.message = `team: let's talk about ${item.id}`;
    },
  };
  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), change);
  await closeQuestion(repo, required(talked));
  return { outcome, team, command, item: required(talked), by: me.id, warnings: [] };
}

/** Long enough for a question, short enough for one line of news. */
const MAX_TALK_LENGTH = 200;

// ---------------------------------------------------------------------------
// Helpers

/** You answered it here, so your AI in this clone doesn't ask you anymore. */
async function closeQuestion(repo: Repo, item: InboxItem): Promise<void> {
  await changeNews(repo.commonDir, 2_000, (news) => closeQuestions(news, (id) => id === item.id));
}

function requireLane(team: Team, laneId: string): Lane {
  const lane = findLane(team, laneId);
  if (lane === undefined) {
    const ids = team.config.lanes.map((candidate) => candidate.id);
    throw new LanesError(
      `there's no lane called "${laneId}".`,
      ids.length > 0 ? `use one of: ${ids.join(', ')}` : `the leader adds lanes in ${TEAM_FILE}`,
    );
  }
  return lane;
}

/** `apply` always sets the item before a commit is made; this tells TypeScript so. */
function required(item: InboxItem | null): InboxItem {
  if (item === null) {
    throw new LanesError('nothing was changed.', 'run the command again');
  }
  return item;
}
