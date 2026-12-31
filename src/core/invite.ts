// The invite (docs/SPEC.md sections 6.4 and 19.2): what the leader sends each
// person. It says what they're building, how it fits with the others' parts,
// and holds the prompt for their AI, so one message is all they need. Pure
// functions: the caller reads the repo, and decides whether it's time to send.

import { readTaskBody } from './brief.js';
import { githubRepoPath } from './github.js';
import type { Task } from './tasks.js';
import { displayName, lanesOf, type Lane, type Member, type Team } from './team.js';
import { personPrompt, todoGithubPath, type MainTasks } from './todo.js';

/** The message for one person who hasn't joined yet. */
export interface PersonInvite {
  id: string;
  name: string;
  /** Their GitHub username, so the leader knows whom to give access; null if not known. */
  github: string | null;
  message: string;
}

export interface InviteInput {
  team: Team;
  tasks: MainTasks;
  /** What the project is, from PROJECT.md, or null. */
  about: string | null;
  /** The remote's URL as git has it (may hold a password or token), or null. */
  remoteUrl: string | null;
}

/** Where people accept GitHub's invite, if the email doesn't come. */
const GITHUB_NOTIFICATIONS = 'https://github.com/notifications';

/** GitHub's page where the repo's owner gives people access, or null for other hosts. */
export function accessPage(remoteUrl: string | null): string | null {
  const repoPath = remoteUrl === null ? null : githubRepoPath(remoteUrl);
  return repoPath === null ? null : `https://github.com/${repoPath}/settings/access`;
}

/** People who are on the team but haven't run join: join is what links an email. */
export function notJoined(team: Team): Member[] {
  return team.members.filter((member) => member.emails.length === 0);
}

/** True if there's something for them to build: a task of theirs, or a free one in their lane. */
export function hasWork(team: Team, tasks: MainTasks, member: Member): boolean {
  const lanes = lanesOf(team, member.id).map((lane) => lane.id);
  return tasks.open.some(
    (task) => task.owner === member.id || (task.owner === undefined && lanes.includes(task.lane)),
  );
}

export function personInvite(input: InviteInput, member: Member): PersonInvite {
  return {
    id: member.id,
    name: member.name,
    github: member.github ?? null,
    message: messageFor(input, member),
  };
}

function messageFor(input: InviteInput, member: Member): string {
  const { team, remoteUrl } = input;
  const { project } = team.config;
  const repoPath = remoteUrl === null ? null : githubRepoPath(remoteUrl);
  // A long PROJECT.md isn't for a chat message: its first paragraph says what it is.
  const about =
    input.about
      ?.split(/\n\s*\n/)[0]
      ?.replace(/\s+/g, ' ')
      .trim() ?? '';
  const steps =
    repoPath === null
      ? ['Paste this into your AI, in an empty folder:']
      : [
          `1. Accept GitHub's invite: it's in your email, and on ${GITHUB_NOTIFICATIONS}`,
          '2. Paste this into your AI, in an empty folder:',
        ];
  return [
    `Hi ${member.name}, you're in the ${project} team!${about === '' ? '' : ` We're building: ${about}`}`,
    '',
    ...partLines(input, member),
    "It's your part: make it look and work the way you want, and add your own ideas.",
    'The starting code is there already, so you can begin right away.',
    '',
    ...steps,
    '',
    ...personPrompt(team, member, cloneSource(remoteUrl)),
  ].join('\n');
}

/** What git clone needs: lowercase like TODO.md on GitHub, the safe link anywhere else. */
function cloneSource(remoteUrl: string | null): string | null {
  const path = todoGithubPath(remoteUrl);
  if (path !== null) {
    return `https://github.com/${path}.git`;
  }
  return remoteUrl === null ? null : cloneLink(remoteUrl);
}

/** What this person builds, how it meets the others' parts, and who builds what. */
function partLines({ team, tasks }: InviteInput, member: Member): string[] {
  const lanes = lanesOf(team, member.id);
  const mine = tasks.open.filter((task) => task.owner === member.id);
  const free = tasks.open.filter(
    (task) => task.owner === undefined && lanes.some((lane) => lane.id === task.lane),
  );
  const lines =
    lanes.length === 0 ? [] : [`Your part: ${lanes.map((lane) => laneWords(lane)).join('; ')}`];
  lines.push(...(mine.length > 0 ? mine : free).map(taskLine));
  const fits = fitLines(team, lanes, true);
  if (fits.length > 0) {
    lines.push('', 'How it fits with the others:', ...fits);
  }
  const others = team.config.lanes.filter(
    (lane) => lane.owners.length > 0 && !lane.owners.includes(member.id),
  );
  if (others.length > 0) {
    const who = others.map((lane) => `${ownerNames(team, lane)} (${lane.id})`);
    lines.push('', `Also building: ${who.join(', ')}`);
  }
  return [...lines, ''];
}

/** "site (src/app, src/components/site)": folders, not globs, for people. */
export function laneWords(lane: Lane): string {
  return `${lane.id} (${lane.paths.map((glob) => glob.replace(/\/\*\*?$/, '')).join(', ')})`;
}

function taskLine(task: Task): string {
  const { goal } = readTaskBody(task.body);
  // `task new` without a goal leaves a TODO there: not something to send a friend.
  const written = goal !== null && !goal.startsWith('TODO:');
  return `- ${task.title}${written ? `: ${goal}` : ''}`;
}

/**
 * Where these lanes meet other people's, from the contracts, seen from their
 * side. `you`: it's them reading it (a message), not the leader (the plan).
 */
export function fitLines(team: Team, lanes: Lane[], you: boolean): string[] {
  const [make, use] = you ? ['You make', 'You use'] : ['Makes', 'Uses'];
  const mine = new Set(lanes.map((lane) => lane.id));
  const names = (ids: string[]) =>
    ids
      .map((id) => team.config.lanes.find((lane) => lane.id === id))
      .map((lane) =>
        lane === undefined ? 'another part' : `${ownerNames(team, lane)}'s ${lane.id}`,
      )
      .join(' and ');
  return team.contracts.flatMap((contract) => {
    const what = contract.summary ?? contract.name;
    const consumers = contract.consumers.filter((id) => !mine.has(id));
    if (contract.provider !== undefined && mine.has(contract.provider)) {
      return consumers.length > 0 ? [`- ${make} this for ${names(consumers)}: ${what}`] : [];
    }
    return contract.consumers.some((id) => mine.has(id)) && contract.provider !== undefined
      ? [`- ${use} this from ${names([contract.provider])}: ${what}`]
      : [];
  });
}

function ownerNames(team: Team, lane: Lane): string {
  return lane.owners.map((id) => displayName(team, id)).join(' and ') || 'nobody yet';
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
