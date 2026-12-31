// The hand-in report (docs/SPEC.md section 14.4): what a group gives its
// teacher at the end. What we built, who owned which part, how the parts fit
// together, each person's work with dates, and a timeline.
//
// It's built only from the snapshot, so `report --hand-in` and the browser's
// hand-in page show exactly the same facts. That's also why this file has no
// Node imports and only type imports: the web page imports it too.
// Facts only: no percentages, no rankings, people in team order.

import type {
  CommitCounts,
  PrototypeState,
  Snapshot,
  SnapshotTask,
  TaskState,
} from './snapshot-types.js';

export interface HandIn {
  project: string;
  /** The report the leader's AI wrote, as markdown: it comes first, the facts after it. */
  written: string | null;
  about: string | null;
  stack: string[];
  /** In team order. */
  team: { id: string; name: string; leader: boolean }[];
  /** The first and the last commit's days ("2026-11-02"), or null without commits. */
  dates: { from: string; to: string } | null;
  progress: { done: number; total: number };
  /** The repo's page on GitHub, so a teacher can open the code, or null. */
  repoUrl: string | null;
  /** One per lane, in team.yml's order. */
  parts: HandInPart[];
  connections: HandInConnection[];
  people: HandInPerson[];
  /** Prototype rounds, oldest first: everyone's take, and the direction picked. */
  prototypes: HandInRound[];
  /** Oldest week first. */
  timeline: HandInWeek[];
  /** Null when git couldn't be read. */
  work: HandInWork | null;
  /** The day it was made ("2026-12-07"). */
  madeOn: string;
}

export interface HandInPart {
  lane: string;
  /** Owners' names. */
  owners: string[];
  paths: string[];
  notes: string | null;
  done: number;
  total: number;
}

export interface HandInConnection {
  contract: string;
  provider: string | null;
  consumers: string[];
  summary: string | null;
}

export interface HandInTask {
  id: string;
  title: string;
  goal: string | null;
  /** The day `done` ran, or null if git doesn't say. */
  doneOn: string | null;
  /** Finished on its branch, not merged into main yet. */
  waitingToMerge: boolean;
}

export interface HandInPerson {
  id: string;
  name: string;
  leader: boolean;
  lanes: string[];
  built: HandInTask[];
  inProgress: { id: string; title: string }[];
  /** Their ideas that became tasks, whoever builds them. */
  ideas: { id: string; title: string; state: TaskState; builtBy: string | null }[];
  /** Null when git couldn't be read. */
  numbers: CommitCounts | null;
  /** `team:` commits: setting up members, lanes, tasks and plans (the leader's work shows here). */
  teamChanges: number;
}

export interface HandInRound {
  title: string;
  brief: string;
  /** In the round's order. */
  made: { name: string; folder: string; state: PrototypeState; note: string | null }[];
  /** The name of the person whose prototype became the direction, or null. */
  picked: string | null;
  why: string | null;
}

export interface HandInWeek {
  /** The Monday that starts the week ("2026-11-30"). */
  weekOf: string;
  finished: { id: string; title: string; by: string | null; on: string }[];
}

export interface HandInWork {
  /** Code commits, all members together. */
  commits: number;
  ownLanes: number;
  shared: number;
  otherLanes: number;
  ideasAccepted: number;
  ideasWaiting: number;
}

/** Gathers the hand-in report from a snapshot. */
export function handIn(snapshot: Snapshot): HandIn {
  const nameOf = (id: string) => snapshot.members.find((m) => m.id === id)?.name ?? id;
  const { report } = snapshot;
  const doneAt = new Map((report?.taskDates ?? []).map((dates) => [dates.id, dates.doneAt]));
  const doneOn = (task: SnapshotTask) => {
    const at = doneAt.get(task.id);
    return at ? dayOf(at) : null;
  };
  const finished = (task: SnapshotTask) => task.state === 'done' || task.state === 'in-review';

  return {
    project: snapshot.project,
    written: snapshot.written,
    about: snapshot.about,
    stack: snapshot.stack,
    team: snapshot.members.map((m) => ({ id: m.id, name: m.name, leader: m.role === 'leader' })),
    dates:
      report?.firstAt && report.lastAt
        ? { from: dayOf(report.firstAt), to: dayOf(report.lastAt) }
        : null,
    progress: { done: snapshot.progress.done, total: snapshot.progress.total },
    repoUrl: snapshot.repoUrl,
    parts: snapshot.lanes.map((lane) => {
      const tasks = snapshot.tasks.filter((task) => task.lane === lane.id);
      return {
        lane: lane.id,
        owners: lane.owners.map(nameOf),
        paths: lane.paths,
        notes: lane.notes,
        done: tasks.filter((task) => task.state === 'done').length,
        total: tasks.length,
      };
    }),
    connections: snapshot.contracts.map((contract) => ({
      contract: contract.name,
      provider: contract.provider,
      consumers: contract.consumers,
      summary: contract.summary,
    })),
    people: snapshot.members.map((member) => {
      const mine = snapshot.tasks.filter((task) => task.owner === member.id);
      return {
        id: member.id,
        name: member.name,
        leader: member.role === 'leader',
        lanes: member.lanes,
        built: byFinishDay(
          mine.filter(finished).map((task) => ({
            id: task.id,
            title: task.title,
            goal: task.goal,
            doneOn: doneOn(task),
            waitingToMerge: task.state === 'in-review',
          })),
        ),
        inProgress: mine
          .filter((task) => task.state === 'in-progress')
          .map((task) => ({ id: task.id, title: task.title })),
        ideas: snapshot.tasks
          .filter((task) => task.from === member.id)
          .map((task) => ({
            id: task.id,
            title: task.title,
            state: task.state,
            builtBy: task.owner !== null && task.owner !== member.id ? nameOf(task.owner) : null,
          })),
        numbers: report?.members.find((m) => m.id === member.id)?.commits ?? null,
        teamChanges: report?.members.find((m) => m.id === member.id)?.teamChanges ?? 0,
      };
    }),
    prototypes: [...snapshot.prototypes].reverse().map((round) => ({
      title: round.title,
      brief: round.brief,
      made: round.prototypes.map((prototype) => ({
        name: nameOf(prototype.member),
        folder: prototype.folder,
        state: prototype.state,
        note: prototype.note === null ? null : oneLine(prototype.note, 200),
      })),
      picked: round.picked === null ? null : nameOf(round.picked),
      why: round.why,
    })),
    timeline: timelineOf(snapshot.tasks.filter(finished), doneOn, nameOf),
    work: report === null ? null : workOf(snapshot),
    madeOn: localDay(new Date(snapshot.generatedAt)),
  };
}

/**
 * In the order they were finished, so a person's part reads as a story.
 * Undated ones go last. The sort is stable: ties keep their task-number order.
 */
function byFinishDay(tasks: HandInTask[]): HandInTask[] {
  return [...tasks].sort((a, b) => (a.doneOn ?? '9999').localeCompare(b.doneOn ?? '9999'));
}

/** Finished tasks grouped by the week they were finished in. Undated ones are left out. */
function timelineOf(
  tasks: SnapshotTask[],
  doneOn: (task: SnapshotTask) => string | null,
  nameOf: (id: string) => string,
): HandInWeek[] {
  const dated = tasks
    .map((task) => ({ task, on: doneOn(task) }))
    .filter((entry): entry is { task: SnapshotTask; on: string } => entry.on !== null)
    // By day, then by task number (tasks come sorted by number): the same order every time.
    .sort((a, b) => a.on.localeCompare(b.on));
  const weeks = new Map<string, HandInWeek>();
  for (const { task, on } of dated) {
    const week = weekOf(on);
    const entry = weeks.get(week) ?? { weekOf: week, finished: [] };
    entry.finished.push({
      id: task.id,
      title: task.title,
      by: task.owner === null ? null : nameOf(task.owner),
      on,
    });
    weeks.set(week, entry);
  }
  return [...weeks.values()];
}

// Which commits were in another person's part isn't listed here: a teacher
// would read it as blame. The Report page lists them for the part's owner.
function workOf(snapshot: Snapshot): HandInWork {
  const members = snapshot.report?.members ?? [];
  const sum = (pick: (commits: CommitCounts) => number) =>
    members.reduce((total, member) => total + pick(member.commits), 0);
  return {
    commits: sum((c) => c.total),
    ownLanes: sum((c) => c.ownLanes),
    shared: sum((c) => c.shared),
    otherLanes: sum((c) => c.otherLanes),
    ideasAccepted: snapshot.tasks.filter((task) => task.from !== null).length,
    ideasWaiting: snapshot.inbox.length,
  };
}

// ---------------------------------------------------------------------------
// Days. Formatted by hand, not with toLocaleDateString: the same text on every
// computer, so the report reads the same for the whole group.

/** "2026-12-07": the day on this computer's calendar (not in UTC, which can be a day off). */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "2026-12-07T10:00:00+05:30" -> "2026-12-07": the day where it was committed. */
export function dayOf(iso: string): string {
  return iso.slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-07" -> "7 Dec 2026": no one misreads it as July 12th. */
export function formatDay(day: string): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return `${date} ${MONTHS[month - 1] ?? ''} ${year}`;
}

/** The Monday of that day's week: "2026-12-09" -> "2026-12-07". */
export function weekOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - sinceMonday);
  return date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// PROJECT.md

// init leaves this line for the leader to answer (templates/PROJECT.md).
const PROJECT_PROMPT = "What we're building, in 2-3 sentences:";

/**
 * What PROJECT.md says we're building (the text under its title) and the
 * lines under "## Stack". Template leftovers (the prompt, empty bullets) don't
 * count, so an untouched file gives { about: null, stack: [] }.
 */
export function readProjectFile(text: string | null): { about: string | null; stack: string[] } {
  if (text === null) {
    return { about: null, stack: [] };
  }
  const sections = new Map<string, string[]>();
  let current = '';
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (/^#\s/.test(line)) {
      continue; // The title: the project's name, already known.
    }
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      current = (heading[1] ?? '').trim().toLowerCase();
      continue;
    }
    if (line.trim() === PROJECT_PROMPT) {
      continue;
    }
    sections.set(current, [...(sections.get(current) ?? []), line]);
  }
  const about = (sections.get('') ?? []).join('\n').trim();
  const stack = (sections.get('stack') ?? [])
    .map((line) => line.replace(/^\s*[-*]\s*/, '').trim())
    .filter((line) => line !== '');
  return { about: about === '' ? null : about, stack };
}

// ---------------------------------------------------------------------------
// Markdown, for `report --hand-in`. The page draws the same HandIn itself.

const STATE_WORDS: Record<TaskState, string> = {
  todo: 'to do',
  'in-progress': 'in progress',
  'in-review': 'waiting to merge',
  done: 'done',
};

/**
 * Under the title, where it's read first (a first-look test missed it at the
 * bottom): numbers next to names can look like a ranking.
 */
export const FACTS_NOTE =
  "Facts from the project's git history. People are listed in team order, not ranked, and counts show activity, not effort or quality.";

/** The words that end every hand-in, on the page and in the file. */
export function madeByLine(handIn: HandIn): string {
  return `Made by stayonlane on ${formatDay(handIn.madeOn)}, from the repo's git history.`;
}

export function renderHandIn(handIn: HandIn, command: string): string {
  const lines: string[] = [`# ${handIn.project}`, ''];
  const team = handIn.team.map((m) => `${m.name}${m.leader ? ' (leader)' : ''}`).join(', ');
  lines.push(`- **Team:** ${team || 'nobody yet'}`);
  if (handIn.dates) {
    lines.push(`- **Dates:** ${dateRange(handIn.dates)}`);
  }
  lines.push(`- **Progress:** ${handIn.progress.done} of ${handIn.progress.total} tasks done`);
  if (handIn.repoUrl) {
    lines.push(`- **Code:** <${handIn.repoUrl}>`);
  }
  lines.push('');
  if (handIn.written !== null) {
    lines.push(handIn.written.trim(), '', '# The facts', '');
  }
  lines.push(`_${FACTS_NOTE}_`, '');

  if (handIn.written !== null) {
    // The written report says what we built, better than one line can.
  } else if (handIn.about) {
    lines.push('## What we built', '');
    lines.push(handIn.about, '');
  } else {
    lines.push('## What we built', '');
    lines.push(
      `_No description yet. Write 2-3 sentences under the title in .team/PROJECT.md, then run ${command} report --hand-in again._`,
      '',
    );
  }
  if (handIn.stack.length > 0) {
    lines.push(builtWithLine(handIn.stack), '');
  }

  lines.push('## Who owned what', '');
  if (handIn.parts.length === 0) {
    lines.push('No parts (lanes) yet.', '');
  } else {
    lines.push('| Part | Owner | Folders | Tasks done |', '|---|---|---|---|');
    for (const part of handIn.parts) {
      lines.push(
        `| ${cell(part.lane)} | ${cell(part.owners.join(', ') || 'nobody yet')} | ${cell(part.paths.join(', '))} | ${part.done} of ${part.total} |`,
      );
    }
    lines.push('');
  }

  lines.push('## How the parts fit together', '');
  if (handIn.connections.length === 0) {
    lines.push("The parts don't share any contracts yet.", '');
  } else {
    lines.push(...handIn.connections.map((c) => `- ${connectionLine(c)}`), '');
  }

  lines.push("## Each person's part", '');
  for (const person of handIn.people) {
    lines.push(...personLines(person), '');
  }

  if (handIn.prototypes.length > 0) {
    lines.push('## Prototypes', '', PROTOTYPES_NOTE, '');
    for (const round of handIn.prototypes) {
      lines.push(`### ${round.title}`, '');
      if (round.brief !== '') {
        lines.push(round.brief, '');
      }
      for (const made of round.made) {
        lines.push(`- **${made.name}:** ${prototypeLine(made)}`);
      }
      lines.push(`- **Direction:** ${directionLine(round)}`, '');
    }
  }

  lines.push('## Timeline', '');
  if (handIn.timeline.length === 0) {
    lines.push('No tasks finished yet.', '');
  }
  for (const week of handIn.timeline) {
    lines.push(`### Week of ${formatDay(week.weekOf)}`, '');
    for (const task of week.finished) {
      const by = task.by ? ` (${task.by})` : '';
      lines.push(`- ${shortDay(task.on)}: ${task.id} ${task.title}${by}`);
    }
    lines.push('');
  }

  if (handIn.work) {
    lines.push('## How we worked', '', ...workLines(handIn.work).map((line) => `- ${line}`), '');
  }
  lines.push('---', '', `_${madeByLine(handIn)}_`);
  return `${lines.join('\n')}\n`;
}

export const PROTOTYPES_NOTE =
  'Before building, each person prototyped their own part in their own style, and the team picked a direction to follow.';

const PROTOTYPE_WORDS: Record<PrototypeState, string> = {
  'no-task': 'no task',
  todo: 'not started',
  building: 'still building',
  'in-review': 'made, waiting to merge',
  merged: 'made',
};

/** "made, in prototypes/first-look/riya/. Big photos and one tap to order." */
/**
 * "Built with: React, Express." The stack is written by people, so a line in
 * PROJECT.md may already end with a full stop: don't add a second one.
 */
export function builtWithLine(stack: string[]): string {
  const list = stack.join(', ');
  return `Built with: ${list}${/[.!?]$/.test(list) ? '' : '.'}`;
}

export function prototypeLine(made: HandInRound['made'][number]): string {
  const where = made.state === 'merged' || made.state === 'in-review' ? `, in ${made.folder}/` : '';
  return `${PROTOTYPE_WORDS[made.state]}${where}.${made.note ? ` ${made.note}` : ''}`;
}

/** "Riya Sharma's. Why: Clear." or "not picked yet." */
export function directionLine(round: HandInRound): string {
  if (round.picked === null) {
    return 'not picked yet.';
  }
  return `${round.picked}'s.${round.why ? ` Why: ${round.why}` : ''}`;
}

/** A note on one line, cut to `max` characters. */
function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 3).trimEnd()}...`;
}

/** "**menu-api**: api provides it to web. GET /api/menu returns today's menu." */
function connectionLine(connection: HandInConnection): string {
  const words = connectionWords(connection);
  return `**${connection.contract}**${words ? `: ${words}` : ''}`;
}

/** "api provides it to web. GET /api/menu returns today's menu.": what follows the contract's name. */
export function connectionWords(connection: HandInConnection): string {
  const { provider, consumers, summary } = connection;
  const who =
    provider && consumers.length > 0
      ? `${provider} provides it to ${consumers.join(', ')}`
      : provider
        ? `${provider} provides it`
        : consumers.length > 0
          ? `used by ${consumers.join(', ')}`
          : '';
  return [who, summary].filter((part) => part !== null && part !== '').join('. ');
}

function personLines(person: HandInPerson): string[] {
  const lines = [`### ${person.name}${person.leader ? ' (leader)' : ''}`, ''];
  lines.push(`Part: ${person.lanes.length > 0 ? person.lanes.join(', ') : 'none'}`, '');
  lines.push('What they built:');
  if (person.built.length === 0) {
    lines.push('- nothing finished yet');
  }
  for (const task of person.built) {
    lines.push(`- ${builtLine(task)}`);
  }
  if (person.inProgress.length > 0) {
    lines.push('', 'In progress:', ...person.inProgress.map((t) => `- ${t.id} ${t.title}`));
  }
  if (person.ideas.length > 0) {
    lines.push(
      '',
      'Their ideas that became tasks:',
      ...person.ideas.map((idea) => `- ${idea.id} ${idea.title} (${ideaNote(idea)})`),
    );
  }
  if (person.teamChanges > 0) {
    lines.push('', `Team changes: ${teamChangesLine(person.teamChanges)}`);
  }
  if (person.numbers) {
    lines.push('', `In numbers: ${numbersLine(person.numbers)}`);
  }
  return lines;
}

/** "T-002 Menu page (finished 3 Dec 2026): Show today's menu." */
function builtLine(task: HandInTask): string {
  const notes = builtNotes(task);
  const when = notes ? ` (${notes})` : '';
  return `${task.id} ${task.title}${when}${task.goal ? `: ${task.goal}` : ''}`;
}

/** "finished 3 Dec 2026, waiting to merge", or "" when there's nothing to add. */
export function builtNotes(task: HandInTask): string {
  return [
    task.doneOn ? `finished ${formatDay(task.doneOn)}` : '',
    task.waitingToMerge ? 'waiting to merge' : '',
  ]
    .filter((note) => note !== '')
    .join(', ');
}

/** "to do, built by Arjun Mehta": where someone's idea stands. */
export function ideaNote(idea: HandInPerson['ideas'][number]): string {
  return `${STATE_WORDS[idea.state]}${idea.builtBy ? `, built by ${idea.builtBy}` : ''}`;
}

/** "18 commits (17 in their own part, 1 in shared files), 40 files, +1204 / -310 lines" */
export function numbersLine(commits: CommitCounts): string {
  if (commits.total === 0) {
    return 'no code commits yet';
  }
  if (commits.ownLanes === commits.total) {
    return `${plural(commits.total, 'commit')}, all in their own part, ${plural(commits.files, 'file')}, +${commits.added} / -${commits.deleted} lines`;
  }
  const where = [
    commits.ownLanes > 0 ? `${commits.ownLanes} in their own part` : '',
    commits.shared > 0 ? `${commits.shared} in shared files` : '',
    commits.otherLanes > 0 ? `${commits.otherLanes} in another part` : '',
  ].filter((part) => part !== '');
  return `${plural(commits.total, 'commit')} (${where.join(', ')}), ${plural(commits.files, 'file')}, +${commits.added} / -${commits.deleted} lines`;
}

/** "14 (members, parts, tasks and plans)": the setting up and planning, from git. */
export function teamChangesLine(count: number): string {
  return `${count} (members, parts, tasks and plans)`;
}

/** The "How we worked" facts, one sentence each. */
export function workLines(work: HandInWork): string[] {
  const lines = [
    work.commits === 0
      ? 'No code commits yet.'
      : `${work.ownLanes} of ${plural(work.commits, 'code commit')} stayed in the author's own part, ${work.shared} changed shared files, ${work.otherLanes} changed another person's part.`,
    `Ideas: ${work.ideasAccepted} became ${work.ideasAccepted === 1 ? 'a task' : 'tasks'}, ${work.ideasWaiting} still waiting.`,
  ];
  return lines;
}

/** "2 Nov 2026 to 7 Dec 2026", or one day. */
export function dateRange(dates: { from: string; to: string }): string {
  return dates.from === dates.to
    ? formatDay(dates.from)
    : `${formatDay(dates.from)} to ${formatDay(dates.to)}`;
}

/** "3 Dec": the year is in the week's heading. */
export function shortDay(day: string): string {
  return formatDay(day).replace(/ \d+$/, '');
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** Table cells can't hold "|" or line breaks. */
function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
}
