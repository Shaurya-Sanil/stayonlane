// `report`: who built what, from git (docs/SPEC.md section 14.4).
//
// In a student group, the usual story is "one person did everything", and at
// the demo nobody can show otherwise. This gathers the evidence that already
// sits in git: tasks, commits per lane, lines. It's evidence, not a verdict:
// members are listed in team order (never ranked), lines of code are a small
// stat, and commits in someone else's lane are "for the owner to look at".

import { readTaskBody, stateLabel } from './brief.js';
import { clashesOf } from './clashes.js';
import { isSetupCommit, isShared } from './commit-check.js';
import type { Board } from './board.js';
import { git } from './git.js';
import type { InboxItem } from './inbox.js';
import { lanesForPath } from './lanes.js';
import { TEAM_FILE } from './paths.js';
import { listRefs, type Repo } from './repo.js';
import type {
  CommitCounts,
  FileClash,
  MemberReport,
  OutOfLaneCommit,
  TaskCounts,
  TaskDates,
} from './snapshot-types.js';
import { fetchNote } from './staleness.js';
import { taskNumber } from './tasks.js';
import { displayName, type Member, type Team } from './team.js';
import { plainStyle, type TextStyle } from './text.js';

// The data shapes live in snapshot-types.ts, so the web UI can use them too.
export type {
  CommitCounts,
  FileClash,
  MemberReport,
  OutOfLaneCommit,
  TaskCounts,
  TaskDates,
} from './snapshot-types.js';

export interface Report {
  project: string;
  fetchedAt: Date | null;
  members: MemberReport[];
  /** Newest first. */
  outOfLane: OutOfLaneCommit[];
  /** Files that unfinished work of different people changes. */
  clashes: FileClash[];
  unknownAuthors: { email: string; commits: number }[];
  /** By task number: when each task was started and finished. */
  taskDates: TaskDates[];
  /** The first and the last commit since the team was set up (ISO times), or null. */
  firstAt: string | null;
  lastAt: string | null;
}

interface RawCommit {
  sha: string;
  /** The commit time (ISO). */
  at: string;
  email: string;
  subject: string;
  files: { path: string; added: number; deleted: number }[];
  /** On a person's branch, and on main too as part of one commit: not counted again. */
  shared: boolean;
}

/** How a share's commit on main names the commit it was made from (ops/ci.ts). */
export const SHARED_FROM = 'Shared-from:';

/** Reads every commit since the team was set up, on main and everyone's branch. */
export async function buildReport(
  repo: Repo,
  team: Team,
  board: Board,
  inbox: InboxItem[] = [],
): Promise<Report> {
  const commits = await readCommits(repo, team);
  const byEmail = new Map<string, Member>();
  team.members.forEach((member) =>
    member.emails.forEach((email) => byEmail.set(email.toLowerCase(), member)),
  );

  const members = new Map<string, MemberReport>(
    team.members.map((member) => [member.id, emptyReport(team, board, inbox, member)]),
  );
  const filesByMember = new Map<string, Set<string>>();
  const unknown = new Map<string, number>();
  const outOfLane: OutOfLaneCommit[] = [];

  for (const commit of commits) {
    const member = byEmail.get(commit.email);
    if (commit.shared) {
      continue;
    }
    const code = commit.files.filter((file) => !file.path.startsWith('.team/'));
    if (member === undefined) {
      if (code.length > 0 || commit.subject.startsWith('team:')) {
        unknown.set(commit.email, (unknown.get(commit.email) ?? 0) + 1);
      }
      continue;
    }
    const report = members.get(member.id);
    if (report === undefined) {
      continue;
    }
    // A leader's skeleton (`setup: skeleton`) is setting up, like a team change:
    // it lays out every lane's folder, so it isn't work outside a lane.
    if (
      commit.subject.startsWith('team:') ||
      (member.role === 'leader' && isSetupCommit(commit.subject))
    ) {
      report.teamChanges++;
      continue;
    }
    // Commits that only touch .team/ are bookkeeping ("T-012: start"), not work.
    if (code.length === 0) {
      continue;
    }
    countCommit(team, member, commit, code, report.commits, outOfLane);
    const files = filesByMember.get(member.id) ?? new Set<string>();
    code.forEach((file) => files.add(file.path));
    filesByMember.set(member.id, files);
  }
  for (const [id, files] of filesByMember) {
    const report = members.get(id);
    if (report) {
      report.commits.files = files.size;
    }
  }

  return {
    project: team.config.project,
    fetchedAt: board.fetchedAt,
    members: [...members.values()],
    outOfLane,
    clashes: clashesOf(
      commits.filter(({ shared }) => !shared),
      team,
      board,
    ),
    unknownAuthors: [...unknown]
      .map(([email, count]) => ({ email, commits: count }))
      .sort((a, b) => b.commits - a.commits || a.email.localeCompare(b.email)),
    taskDates: taskDatesOf(commits),
    ...spanOf(commits),
  };
}

// The commits `start` and `done` make: "T-012: start", "T-012: start (taking
// over from riya)" and "T-012: done". They only touch .team/, so the loop above
// skips them as bookkeeping; here they give each task its dates.
const TASK_EVENT = /^(T-\d{3,}): (start|done)(?: \(taking over from .+\))?$/;

/** When each task was started (its first start) and finished (its last done). */
function taskDatesOf(commits: RawCommit[]): TaskDates[] {
  const dates = new Map<string, TaskDates>();
  for (const commit of commits) {
    const match = TASK_EVENT.exec(commit.subject);
    // A code commit someone happened to call "T-012: done" isn't the real one.
    const bookkeeping = commit.files.every((file) => file.path.startsWith('.team/'));
    if (match === null || !bookkeeping) {
      continue;
    }
    const [, id = '', event] = match;
    const entry = dates.get(id) ?? { id, startedAt: null, doneAt: null };
    if (event === 'start') {
      entry.startedAt = earlier(entry.startedAt, commit.at);
    } else {
      entry.doneAt = later(entry.doneAt, commit.at);
    }
    dates.set(id, entry);
  }
  return [...dates.values()].sort((a, b) => (taskNumber(a.id) ?? 0) - (taskNumber(b.id) ?? 0));
}

/** The first and the last commit. Compared as times: each ISO string has its own time zone. */
function spanOf(commits: RawCommit[]): { firstAt: string | null; lastAt: string | null } {
  let firstAt: string | null = null;
  let lastAt: string | null = null;
  for (const commit of commits) {
    firstAt = earlier(firstAt, commit.at);
    lastAt = later(lastAt, commit.at);
  }
  return { firstAt, lastAt };
}

function earlier(current: string | null, candidate: string): string {
  return current !== null && Date.parse(current) <= Date.parse(candidate) ? current : candidate;
}

function later(current: string | null, candidate: string): string {
  return current !== null && Date.parse(current) >= Date.parse(candidate) ? current : candidate;
}

function emptyReport(team: Team, board: Board, inbox: InboxItem[], member: Member): MemberReport {
  const mine = board.tasks.filter((entry) => entry.task.owner === member.id);
  const count = (state: string) => mine.filter((entry) => entry.state === state).length;
  return {
    id: member.id,
    name: member.name,
    leader: member.role === 'leader',
    lanes: team.config.lanes
      .filter((lane) => lane.owners.includes(member.id))
      .map((lane) => lane.id),
    tasks: {
      done: count('done'),
      inReview: count('in-review'),
      inProgress: count('in-progress'),
      todo: count('todo'),
    },
    commits: { total: 0, ownLanes: 0, shared: 0, otherLanes: 0, added: 0, deleted: 0, files: 0 },
    teamChanges: 0,
    ideas: {
      accepted: board.tasks.filter((entry) => entry.task.from === member.id).length,
      waiting: inbox.filter((item) => item.from === member.id).length,
    },
  };
}

/** Sorts one commit into own lanes / shared / other lanes, and adds its lines. */
function countCommit(
  team: Team,
  member: Member,
  commit: Pick<RawCommit, 'sha' | 'at'>,
  files: RawCommit['files'],
  counts: CommitCounts,
  outOfLane: OutOfLaneCommit[],
): void {
  counts.total++;
  let shared = false;
  const others = new Set<string>();
  for (const file of files) {
    counts.added += file.added;
    counts.deleted += file.deleted;
    if (isShared(team, file.path)) {
      shared = true;
      continue;
    }
    const lanes = lanesForPath(team, file.path);
    const first = lanes[0];
    if (first === undefined || lanes.some((lane) => lane.owners.includes(member.id))) {
      continue;
    }
    if (!others.has(first.id)) {
      // One line per lane per commit is enough to point the owner at it.
      others.add(first.id);
      outOfLane.push({
        sha: commit.sha.slice(0, 7),
        at: commit.at,
        author: member.id,
        file: file.path,
        lane: first.id,
        owners: first.owners,
      });
    }
  }
  if (others.size > 0) {
    counts.otherLanes++;
  } else if (shared) {
    counts.shared++;
  } else {
    counts.ownLanes++;
  }
}

/**
 * Commits on main and everyone's branch (here and on the remote), each once,
 * merges left out. Only what came after the team was set up counts: code from
 * before had no lanes to stay in.
 */
async function readCommits(repo: Repo, team: Team): Promise<RawCommit[]> {
  const { mainBranch, remote } = team.config.settings;
  const refs = await listRefs(repo, [
    `refs/heads/${mainBranch}`,
    `refs/remotes/${remote}/${mainBranch}`,
    'refs/heads/lanes/',
    `refs/remotes/${remote}/lanes/`,
  ]);
  if (refs.length === 0) {
    return [];
  }
  const tips = [...new Set(refs.map((ref) => ref.oid))];
  // The commit that created team.yml: its parents are "before the team".
  const start = await git(
    repo.root,
    ['log', '--format=%H', '--diff-filter=A', ...tips, '--', TEAM_FILE],
    { allowFailure: true },
  );
  const firstTeamCommit = start.stdout.trim().split('\n').pop() ?? '';
  const before = firstTeamCommit === '' ? [] : [`^${firstTeamCommit}^@`];

  const alreadyShared = await sharedCommits(repo, tips, before);
  const { stdout } = await git(repo.root, [
    'log',
    '--no-merges',
    '--no-renames',
    '--numstat',
    // %cI is the commit time. The subject comes last: it could hold odd characters.
    '--format=%x00%H%x1f%ae%x1f%cI%x1f%s',
    ...tips,
    ...before,
  ]);
  return stdout
    .split('\0')
    .slice(1)
    .map((block) => {
      const [header = '', ...lines] = block.split('\n');
      const [sha = '', email = '', at = '', ...subject] = header.split('\x1f');
      const files = lines
        .filter((line) => line.includes('\t'))
        .map((line) => {
          const [added = '0', deleted = '0', ...rest] = line.split('\t');
          // Binary files show "-" instead of numbers.
          return {
            path: rest.join('\t'),
            added: Number(added) || 0,
            deleted: Number(deleted) || 0,
          };
        });
      return {
        sha,
        at,
        email: email.toLowerCase(),
        subject: subject.join('\x1f'),
        files,
        shared: alreadyShared.has(sha),
      };
    });
}

/**
 * The commits on people's branches that are on main too, as one commit per
 * share. That one counts; these only still say when a task started.
 */
async function sharedCommits(repo: Repo, tips: string[], before: string[]): Promise<Set<string>> {
  const shares = await git(repo.root, [
    'log',
    '--no-merges',
    '--first-parent',
    '-z',
    `--grep=^${SHARED_FROM} `,
    '--format=%P %(trailers:key=Shared-from,valueonly,separator=%x20)',
    ...tips,
    ...before,
  ]);
  const found = new Set<string>();
  // Each: the main it went onto, then the commit it was made from.
  for (const line of shares.stdout.split('\0')) {
    const [onto, from] = line.trim().split(/\s+/);
    if (onto === undefined || from === undefined) {
      continue;
    }
    // A branch that's gone from here has nothing to count twice.
    const list = await git(repo.root, ['rev-list', from, `^${onto}`], { allowFailure: true });
    list.stdout.split('\n').forEach((sha) => found.add(sha));
  }
  found.delete('');
  return found;
}

// ---------------------------------------------------------------------------
// The terminal and markdown versions

/** "3 done, 1 in review, 1 in progress, 2 to do" (only the non-zero parts). */
function taskLine(tasks: TaskCounts): string {
  const parts = [
    tasks.done > 0 ? `${tasks.done} done` : '',
    tasks.inReview > 0 ? `${tasks.inReview} in review` : '',
    tasks.inProgress > 0 ? `${tasks.inProgress} in progress` : '',
    tasks.todo > 0 ? `${tasks.todo} to do` : '',
  ].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(', ') : 'none yet';
}

/** "18 (17 in own lanes, 1 in shared files), +1204 / -310 lines" */
function commitLine(commits: CommitCounts): string {
  if (commits.total === 0) {
    return 'none yet';
  }
  const parts = [
    commits.ownLanes > 0 ? `${commits.ownLanes} in own lanes` : '',
    commits.shared > 0 ? `${commits.shared} in shared files` : '',
    commits.otherLanes > 0 ? `${commits.otherLanes} in other lanes` : '',
  ].filter((part) => part !== '');
  return `${commits.total} (${parts.join(', ')}), +${commits.added} / -${commits.deleted} lines`;
}

/** "1 became a task, 1 waiting" */
function ideasLine(ideas: MemberReport['ideas']): string {
  const parts = [
    ideas.accepted > 0
      ? `${ideas.accepted} became ${ideas.accepted === 1 ? 'a task' : 'tasks'}`
      : '',
    ideas.waiting > 0 ? `${ideas.waiting} waiting` : '',
  ].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(', ') : 'none yet';
}

function memberHeading(member: MemberReport): string {
  const lanes = member.lanes.length > 0 ? member.lanes.join(', ') : 'none';
  return `${member.name} (${member.id}${member.leader ? ', leader' : ''}), lanes: ${lanes}`;
}

export function renderReport(
  report: Report,
  team: Team,
  now: Date,
  style: TextStyle = plainStyle,
): string {
  const { command } = team.config.settings;
  const lines = [
    style.heading(`${report.project}: who built what`) +
      ` (from git, ${fetchNote(report.fetchedAt, now, command)})`,
    '',
  ];
  for (const member of report.members) {
    lines.push(style.heading(memberHeading(member)));
    lines.push(`  Tasks: ${taskLine(member.tasks)}`);
    lines.push(`  Commits: ${commitLine(member.commits)}`);
    if (member.ideas.accepted + member.ideas.waiting > 0) {
      lines.push(`  Ideas: ${ideasLine(member.ideas)}`);
    }
    if (member.teamChanges > 0) {
      lines.push(`  Team changes: ${member.teamChanges} (members, lanes, tasks, plans)`);
    }
  }
  if (report.outOfLane.length > 0) {
    lines.push(
      '',
      style.heading("Commits in someone else's lane (for the lane's owner to look at):"),
    );
    lines.push(...outOfLaneLines(report, team));
  }
  if (report.unknownAuthors.length > 0) {
    const emails = report.unknownAuthors.map((a) => `${a.email} (${a.commits})`).join(', ');
    lines.push(
      '',
      `Commits from emails no member has: ${emails}`,
      `Fix: ask that person to run: ${command} join   (already joined? run ${command} sync, then report again)`,
    );
  }
  return lines.join('\n');
}

const OUT_OF_LANE_SHOWN = 10;

function outOfLaneLines(report: Report, team: Team): string[] {
  const lines = report.outOfLane.slice(0, OUT_OF_LANE_SHOWN).map((entry) => {
    const owners = entry.owners.map((id) => displayName(team, id)).join(', ');
    return `  ${entry.sha}  ${entry.author}  ${entry.file}  (lane ${entry.lane}, ${entry.owners.length === 1 ? 'owner' : 'owners'} ${owners})`;
  });
  if (report.outOfLane.length > OUT_OF_LANE_SHOWN) {
    lines.push(`  ...and ${report.outOfLane.length - OUT_OF_LANE_SHOWN} more`);
  }
  return lines;
}

export function renderReportMarkdown(report: Report, team: Team, now: Date): string {
  const lines = [
    `# ${report.project}: who built what`,
    '',
    `Evidence from git (${fetchNote(report.fetchedAt, now, team.config.settings.command)}). It shows who did what, not who is better.`,
    '',
    '| Member | Lanes | Tasks | Commits | Ideas |',
    '|---|---|---|---|---|',
    ...report.members.map(
      (member) =>
        `| ${member.name}${member.leader ? ' (leader)' : ''} | ${member.lanes.join(', ') || '-'} | ${taskLine(member.tasks)} | ${commitLine(member.commits)} | ${ideasLine(member.ideas)} |`,
    ),
  ];
  if (report.outOfLane.length > 0) {
    lines.push('', "## Commits in someone else's lane", '', "For the lane's owner to look at.", '');
    lines.push(...outOfLaneLines(report, team).map((line) => `- ${line.trim()}`));
  }
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------------
// "Your part, for the demo"

export interface PartInput {
  report: Report;
  team: Team;
  board: Board;
  memberId: string;
  markdown: boolean;
  style?: TextStyle;
}

/**
 * Everything one person can point at in a demo: their lanes, what they built
 * (with each task's goal), what they're on, and the contracts other lanes use.
 * Facts only, from the task files and git: nothing here is invented.
 */
export function renderPart({
  report,
  team,
  board,
  memberId,
  markdown,
  style = plainStyle,
}: PartInput): string {
  const member = report.members.find((candidate) => candidate.id === memberId);
  if (member === undefined) {
    return '';
  }
  const heading = (text: string) => (markdown ? `## ${text}` : style.heading(text));
  const item = (text: string) => (markdown ? `- ${text}` : `  ${text}`);
  const lines = [
    markdown
      ? `# ${member.name}: my part of ${report.project}`
      : style.heading(`${member.name}: your part of ${report.project}, for the demo`),
  ];
  const section = (title: string, items: string[]) => {
    if (items.length > 0) {
      lines.push('', heading(title), ...items);
    }
  };

  const lanes = team.config.lanes.filter((lane) => lane.owners.includes(memberId));
  section(
    markdown ? 'My lanes' : 'Your lanes',
    lanes.flatMap((lane) => [
      item(`${lane.id}: ${lane.paths.join(', ')}`),
      ...(lane.notes ? [markdown ? `  ${lane.notes}` : `    ${lane.notes}`] : []),
    ]),
  );

  const mine = board.tasks.filter((entry) => entry.task.owner === memberId);
  const described = (state: string[]) =>
    mine
      .filter((entry) => state.includes(entry.state))
      .map((entry) => {
        const { goal } = readTaskBody(entry.task.body);
        const suffix = entry.state === 'in-review' ? ' (in review)' : '';
        return item(`${entry.task.id} ${entry.task.title}${suffix}${goal ? `: ${goal}` : ''}`);
      });
  section(markdown ? 'What I built' : 'What you built', described(['done', 'in-review']));
  section('In progress', described(['in-progress']));

  const laneIds = new Set(lanes.map((lane) => lane.id));
  section(
    markdown ? 'Contracts I provide' : 'Contracts you provide',
    team.contracts
      .filter((contract) => contract.provider !== undefined && laneIds.has(contract.provider))
      .map((contract) => {
        const users =
          contract.consumers.length > 0 ? ` (used by ${contract.consumers.join(', ')})` : '';
        return item(`${contract.name}${users}${contract.summary ? `: ${contract.summary}` : ''}`);
      }),
  );

  section(
    markdown ? 'My ideas that became tasks' : 'Your ideas that became tasks',
    board.tasks
      .filter((entry) => entry.task.from === memberId)
      .map((entry) => {
        const builder =
          entry.task.owner !== undefined && entry.task.owner !== memberId
            ? `, built by ${displayName(team, entry.task.owner)}`
            : '';
        return item(`${entry.task.id} ${entry.task.title} (${stateLabel(entry.state)}${builder})`);
      }),
  );

  const { commits } = member;
  section('In numbers', [
    item(
      commits.total === 0
        ? 'no code commits yet'
        : `${commits.total} commit${commits.total === 1 ? '' : 's'}, ${commits.files} file${commits.files === 1 ? '' : 's'}, +${commits.added} / -${commits.deleted} lines`,
    ),
  ]);
  return `${lines.join('\n')}${markdown ? '\n' : ''}`;
}
