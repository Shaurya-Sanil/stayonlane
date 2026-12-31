// The way back of "ask and answer" (docs/SPEC.md section 21.3): what others
// answered to the things you asked for. It's read from git's history of the
// inbox files, not by comparing two moments: an item that was asked and
// answered between two checks was never there in either of them.

import { git, readBlobs } from '../git.js';
import { parseInboxItem, type InboxItem } from '../inbox.js';
import type { NewsLine } from '../news.js';
import { INBOX_DIR } from '../paths.js';
import type { Repo } from '../repo.js';
import { displayName, type Member, type Team } from '../team.js';
import type { Board } from '../board.js';

export interface Answers {
  lines: NewsLine[];
  /** Tasks that came from a yes: the answer says it, so no "new task" line too. */
  taskIds: Set<string>;
}

/** What others did to your items on main between two commits, oldest first. */
export async function describeAnswers(
  repo: Repo,
  team: Team,
  me: Member | null,
  board: Board,
  since: string | null,
): Promise<Answers> {
  const taskIds = new Set<string>();
  if (me === null || since === null || board.mainRev === null || since === board.mainRev) {
    return { lines: [], taskIds };
  }
  const changes = await inboxChanges(repo, me, `${since}..${board.mainRev}`);
  // Removed: the item as it was just before. Changed: as it is after.
  const specOf = ({ commit, removed, file }: InboxFileChange) =>
    `${commit}${removed ? '^' : ''}:${file}`;
  const blobs = await readBlobs(repo.root, changes.map(specOf));

  // Only the last answer to each item: "let's talk" and then "yes" is a yes.
  const last = new Map<string, NewsLine>();
  for (const change of changes) {
    const item = readItem(blobs.get(specOf(change)), change.file);
    if (item === null || item.from !== me.id) {
      continue; // "riya-2-..." also starts with "riya-".
    }
    const who = team.members.find((member) => member.emails.includes(change.email));
    const name = who?.name ?? 'A teammate';
    const taskId = change.removed ? /\bas (T-\d{3,})\b/.exec(change.message)?.[1] : undefined;
    if (taskId !== undefined) {
      taskIds.add(taskId);
      last.set(item.id, yes(name, item, taskId, team, me, board));
    } else if (change.removed) {
      last.set(item.id, no(name, item, change.message));
    } else if (item.talk !== undefined) {
      last.set(item.id, talk(name, item, item.talk.note));
    }
  }
  return { lines: [...last.values()], taskIds };
}

const answer = (text: string, how: string): NewsLine => ({ text, how, kind: 'answer' });

function yes(name: string, item: InboxItem, taskId: string, team: Team, me: Member, board: Board) {
  const owner = board.tasks.find(({ task }) => task.id === taskId)?.task.owner;
  const { command } = team.config.settings;
  if (owner === me.id) {
    return answer(
      `${name} said yes to "${item.title}": it's your task ${taskId}.`,
      `Start it now, or when what you're on is finished: ${command} start ${taskId}`,
    );
  }
  const builder =
    owner === undefined ? 'waits for someone to start it' : `is for ${displayName(team, owner)}`;
  return answer(
    `${name} said yes to "${item.title}": it's ${taskId} and ${builder}.`,
    'Leave it to them, and go on with your own part.',
  );
}

function no(name: string, item: InboxItem, message: string) {
  const reason = /^Reason: (.+)/ms.exec(message)?.[1]?.replace(/\s+/g, ' ').trim();
  return answer(
    `${name} said no to "${item.title}"${reason ? `: "${reason}"` : '.'}`,
    "Don't build it. Offer your person something else for their own part if they want.",
  );
}

function talk(name: string, item: InboxItem, note: string) {
  return answer(
    `${name} wants to talk about "${item.title}" first${note !== '' ? `: "${note}"` : '.'}`,
    `Your person should message ${name}. Go on with something else until there's a yes.`,
  );
}

interface InboxFileChange {
  commit: string;
  /** Who made the commit, lowercase. */
  email: string;
  message: string;
  file: string;
  removed: boolean;
}

/** Commits by others that changed or removed one of your items, oldest first. */
async function inboxChanges(repo: Repo, me: Member, range: string): Promise<InboxFileChange[]> {
  const { stdout } = await git(
    repo.root,
    [
      'log',
      '--reverse',
      '--no-merges',
      '--no-renames',
      '--name-status',
      '--diff-filter=MD',
      '--format=%x00%H%x01%ae%x01%B%x01',
      range,
      '--',
      `:(glob)${INBOX_DIR}/${me.id}-*.md`,
    ],
    { allowFailure: true },
  );
  return stdout
    .split('\0')
    .slice(1)
    .flatMap((block) => {
      const [commit = '', author = '', message = '', files = ''] = block.split('\u0001');
      const email = author.trim().toLowerCase();
      if (me.emails.includes(email)) {
        return []; // You took it back yourself.
      }
      return files
        .split('\n')
        .filter((line) => line.includes('\t'))
        .map((line) => {
          const [status = '', file = ''] = line.split('\t');
          return { commit, email, message, file, removed: status === 'D' };
        });
    });
}

function readItem(text: string | null | undefined, file: string): InboxItem | null {
  try {
    return text ? parseInboxItem(text, file.slice(`${INBOX_DIR}/`.length)) : null;
  } catch {
    return null; // Someone broke the file by hand: `check` reports that.
  }
}
