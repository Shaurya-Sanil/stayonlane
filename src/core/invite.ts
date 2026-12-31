// The invite (docs/SPEC.md sections 6.4 and 18.4): what the leader sends so
// people can join. Each person gets their own message, linking to their part
// of TODO.md, where the prompt for their AI is. Pure functions: the caller
// reads the remote URL and the team.

import { githubRepoPath } from './github.js';
import { TODO_FILE } from './paths.js';
import type { Member, Team } from './team.js';
import { todoAnchors } from './todo.js';

export interface Invite {
  /** One message for the whole group ("find your name"), ready to paste. Plain ASCII. */
  message: string;
  /** What teammates clone, or null when the repo has no remote yet. */
  cloneUrl: string | null;
  /** GitHub's page where the repo's owner gives people access, or null for other hosts. */
  accessUrl: string | null;
}

export interface InviteInput {
  project: string;
  /** The remote's URL as git has it (may hold a password or token), or null. */
  remoteUrl: string | null;
  /** The team's main branch, where TODO.md lives. */
  mainBranch: string;
}

/** The message for one person who hasn't joined yet. */
export interface PersonInvite {
  id: string;
  name: string;
  /** Their GitHub username, so the leader knows whom to give access; null if not known. */
  github: string | null;
  message: string;
}

/** Where people accept GitHub's invite, if the email doesn't come. */
const GITHUB_NOTIFICATIONS = 'https://github.com/notifications';

export function buildInvite(input: InviteInput): Invite {
  const repoPath = input.remoteUrl === null ? null : githubRepoPath(input.remoteUrl);
  return {
    message: [
      `You're in the ${input.project} team on stayonlane. Two steps:`,
      ...steps(input, null),
    ].join('\n'),
    cloneUrl: input.remoteUrl === null ? null : cloneLink(input.remoteUrl),
    accessUrl: repoPath === null ? null : `https://github.com/${repoPath}/settings/access`,
  };
}

/** A message for each teammate who hasn't joined yet (no email linked), in team order. */
export function personInvites(input: InviteInput, team: Team): PersonInvite[] {
  const anchors = todoAnchors(team);
  return notJoined(team).map((member) => ({
    id: member.id,
    name: member.name,
    github: member.github ?? null,
    message: [
      `Hi ${member.name}, you're in the ${input.project} team. Two steps:`,
      ...steps(input, anchors.get(member.id) ?? null),
    ].join('\n'),
  }));
}

/** People who are on the team but haven't run join: join is what links an email. */
export function notJoined(team: Team): Member[] {
  return team.members.filter((member) => member.emails.length === 0);
}

/**
 * The two steps: get access to the repo, then open the to-do list and paste
 * the prompt. On GitHub the list is a link (to the person's part, given an
 * anchor); elsewhere they clone first and open the file.
 */
function steps(input: InviteInput, anchor: string | null): string[] {
  const repoPath = input.remoteUrl === null ? null : githubRepoPath(input.remoteUrl);
  if (repoPath !== null) {
    const todo = `https://github.com/${repoPath}/blob/${input.mainBranch}/${TODO_FILE}`;
    return [
      `1. Accept the invite GitHub emails you (it's also on ${GITHUB_NOTIFICATIONS}).`,
      anchor === null
        ? '2. Open the to-do list, find your name, and paste its prompt into your AI:'
        : '2. Open your part of the to-do list, and paste its prompt into your AI:',
      `   ${anchor === null ? todo : `${todo}#${anchor}`}`,
    ];
  }
  return [
    input.remoteUrl === null
      ? "1. Get the repo from your team leader (it isn't online yet)."
      : `1. Get the repo: git clone ${cloneLink(input.remoteUrl)}`,
    `2. Open ${TODO_FILE} in it, find your name, and paste its prompt into your AI.`,
  ];
}

/**
 * The link teammates can clone, safe to share:
 * - a GitHub remote becomes its https link, because friends rarely have SSH keys set up;
 * - a user name, password or token in an https link is removed (git can keep a
 *   token there, and this message gets pasted into group chats);
 * - anything else (another host over SSH, a folder) is kept as it is.
 */
export function cloneLink(remoteUrl: string): string {
  const url = remoteUrl.trim();
  const repoPath = githubRepoPath(url);
  if (repoPath !== null) {
    return `https://github.com/${repoPath}.git`;
  }
  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      parsed.username = '';
      parsed.password = '';
      return parsed.toString();
    } catch {
      // Not a URL after all: strip anything that looks like "user:secret@".
      return url.replace(/^(https?:\/\/)[^@/]*@/i, '$1');
    }
  }
  return url;
}
