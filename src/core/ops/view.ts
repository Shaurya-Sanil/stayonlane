// Loads what `brief` and `status` show. Read-only and offline: the team from
// the files on disk, the board from git refs already on this computer. The
// git processes run side by side, because on Windows each one costs ~20 ms
// just to start.

import { loadBoard, type Board } from '../board.js';
import { WITHOUT_LOCKS, git } from '../git.js';
import { gitEmail, resolveMe } from '../identity.js';
import { readInbox, type InboxItem } from '../inbox.js';
import { readNews, type News } from '../news.js';
import { CONTRACTS_DIR, INBOX_DIR, MEMBERS_DIR, TEAM_FILE } from '../paths.js';
import { preload, workingTree, type Repo } from '../repo.js';
import { readState, type LocalState } from '../state.js';
import { loadTeam, type Member, type Team } from '../team.js';

export interface View {
  team: Team;
  /** You, or null if your git email isn't linked (status still works then). */
  me: Member | null;
  email: string | null;
  board: Board;
  state: LocalState;
  /** The team news log, as the last check left it. */
  news: News;
  /** The ideas inbox as it is on disk (empty if a file there doesn't parse: check reports it). */
  inbox: InboxItem[];
}

export async function loadView(repo: Repo): Promise<View> {
  const team = await loadTeam(workingTree(repo));
  const [email, board, state, news, inbox] = await Promise.all([
    gitEmail(repo),
    loadBoard(repo, team.config.settings),
    readState(repo),
    readNews(repo.commonDir),
    readInbox(workingTree(repo)).catch(() => []),
  ]);
  const me = email === null ? null : (team.members.find((m) => m.emails.includes(email)) ?? null);
  return { team, me, email, board, state, news, inbox };
}

/** The team and the inbox on the board's main, or `fallback` if they can't be read there. */
export async function teamOnMain(
  repo: Repo,
  board: Board,
  fallback: Team,
): Promise<{ team: Team; inbox: InboxItem[] }> {
  if (board.mainRev === null) {
    return { team: fallback, inbox: [] };
  }
  try {
    const main = await preload(repo, board.mainRev, [
      TEAM_FILE,
      `${MEMBERS_DIR}/`,
      `${CONTRACTS_DIR}/`,
      `${INBOX_DIR}/`,
    ]);
    return { team: await loadTeam(main), inbox: await readInbox(main).catch(() => []) };
  } catch {
    // A mistake in a file on main (check reports it): the news goes on without it.
    return { team: fallback, inbox: [] };
  }
}

/**
 * The view for the board's page, which stays open while the team works: the
 * team as it is on main, so a new teammate or lane shows up without a sync.
 * If you're editing the team files by hand, it shows your edits instead.
 */
export async function withTeamOnMain(repo: Repo, view: View): Promise<View> {
  const [main, edits] = await Promise.all([
    teamOnMain(repo, view.board, view.team),
    git(repo.root, ['status', '--porcelain', '--', TEAM_FILE, MEMBERS_DIR, CONTRACTS_DIR], {
      env: WITHOUT_LOCKS,
    }),
  ]);
  const team = edits.stdout.trim() === '' ? main.team : view.team;
  const me = team.members.find((m) => view.email !== null && m.emails.includes(view.email)) ?? null;
  return { ...view, team, me, inbox: main.inbox };
}

/** You, or the friendly "run join" error. */
export function requireMe(view: View): Member {
  return view.me ?? resolveMe(view.team, view.email);
}
