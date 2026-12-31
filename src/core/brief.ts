// `brief`: one person's working context in at most 500 tokens
// (docs/SPEC.md section 6.2). AI agents run it at the start of every session
// (AGENTS.md tells them to), so its tokens are paid for again and again.
// Short beats complete: when something has to be cut, we point to the file
// that has the rest.

import type { Board, BoardTask } from './board.js';
import { capLines } from './changes.js';
import { describeClash, describeOthersClash, type OthersClash, type YourClash } from './clashes.js';
import { laneHome } from './generate.js';
import { questionFor, waitsForYou, type InboxItem } from './inbox.js';
import { ARCHIVE_DIR, CONTRACTS_DIR, RULES_FILE, TASKS_DIR } from './paths.js';
import type { BriefData, CurrentTask, TaskRef, TaskState } from './snapshot-types.js';
import { fetchNote } from './staleness.js';
import {
  displayName,
  findLane,
  lanesOf,
  leaders,
  type Lane,
  type Member,
  type Team,
} from './team.js';
import { SIZE_CHECKS } from './size.js';
import { clipText, estimateTokens } from './text.js';

// The data shapes live in snapshot-types.ts, so the web UI can use them too.
export type { BriefData, CurrentTask, TaskRef } from './snapshot-types.js';

export interface BriefInput {
  team: Team;
  me: Member;
  board: Board;
  /** The branch you're on, or null. */
  branch: string | null;
  now: Date;
  /** The team news of the last day (./news.ts, recentNews). */
  news?: string[];
  /** Files your task and a teammate's both change (./clashes.ts). */
  clashes?: YourClash[];
  /** Files two teammates both change; only a leader is told, since they merge. */
  othersClashes?: OthersClash[];
  /** The ideas inbox; only the items that wait for your answer are listed. */
  inbox?: InboxItem[];
  /** Where GitHub's checks run, when they merge tasks (merge: auto on GitHub); else null. */
  checksUrl?: string | null;
  /** While the team starts, what the leader does next (ops/start-stage.ts), instead of the usual. */
  start?: string | null;
  /** What you asked your AI for on the board, not done yet. */
  asks?: string[];
}

/** How long a finished task may wait for its check to merge it before brief says so. */
const MERGE_WAIT_MS = 15 * 60 * 1000;

/** How many pairs of teammates in one file brief shows a leader. */
const MAX_OTHERS_CLASHES = 3;

/** How many requests brief spells out. The rest is in `inbox`. */
const MAX_QUESTIONS = 2;

// ---------------------------------------------------------------------------
// The data

export function buildBrief({
  team,
  me,
  board,
  branch,
  now,
  news = [],
  clashes = [],
  othersClashes = [],
  inbox = [],
  checksUrl = null,
  start = null,
  asks = [],
}: BriefInput): BriefData {
  const command = team.config.settings.command;
  const myLanes = lanesOf(team, me.id);
  const mine = board.tasks.filter((entry) => entry.task.owner === me.id && entry.state !== 'done');
  const currentEntry = pickCurrent(board, mine, branch);
  const current = currentEntry ? describeCurrent(currentEntry, board, branch) : null;

  // The lanes that matter right now: the current task's lane (even if it's
  // not one of yours), else all of yours.
  const taskLane = currentEntry ? findLane(team, currentEntry.task.lane) : undefined;
  const relevant = taskLane ? [taskLane] : myLanes;
  const workLanes = taskLane && !myLanes.includes(taskLane) ? [...myLanes, taskLane] : myLanes;
  const myLaneIds = new Set(myLanes.map((lane) => lane.id));

  const yourTasks = current ? [] : mine.map(ref);
  const freeTasks =
    current || mine.length > 0
      ? []
      : board.tasks
          .filter(
            (entry) =>
              entry.task.owner === undefined &&
              entry.state === 'todo' &&
              myLaneIds.has(entry.task.lane),
          )
          .map(ref);

  return {
    me: { id: me.id, name: me.name },
    lanes: myLanes.map((lane) => lane.id),
    branch,
    current,
    yourTasks,
    freeTasks,
    files: unique(workLanes.flatMap((lane) => lane.paths)),
    shared: team.config.shared,
    contracts: (currentEntry?.task.contracts ?? []).map((name) => ({
      name,
      summary: team.contracts.find((contract) => contract.name === name)?.summary ?? null,
      file: `${CONTRACTS_DIR}/${name}.md`,
    })),
    rules: { file: RULES_FILE, sections: unique(relevant.flatMap((lane) => lane.rules)) },
    laneNotes: laneNotePaths(relevant),
    checks:
      team.config.settings.size === null
        ? null
        : { size: team.config.settings.size, text: SIZE_CHECKS[team.config.settings.size] },
    teammates: board.tasks
      .filter(
        (entry) =>
          entry.task.owner !== undefined &&
          entry.task.owner !== me.id &&
          (entry.state === 'in-progress' || entry.state === 'in-review'),
      )
      .map((entry) => ({ name: displayName(team, entry.task.owner ?? ''), task: ref(entry) })),
    fetchNote: fetchNote(board.fetchedAt, now, command),
    changes: capLines(news, `${command} status`),
    sameFiles: clashes.map(describeClash),
    notMerged: notMerged(board, me, now, checksUrl),
    beforeMerging:
      me.role === 'leader'
        ? othersClashes.slice(0, MAX_OTHERS_CLASHES).map(describeOthersClash)
        : [],
    questions: inbox
      .filter((item) => waitsForYou(team, me, item))
      .map((item) => questionFor(team, me, item)),
    asks,
    next: start ?? nextStep(team, me, current, yourTasks, freeTasks),
    command,
  };
}

/**
 * The task you're on: the one whose branch you're on; else your only task in
 * progress. Otherwise there's no single answer, and brief lists your tasks.
 */
function pickCurrent(
  board: Board,
  mine: BoardTask[],
  branch: string | null,
): BoardTask | undefined {
  const onBranch = branch === null ? undefined : board.tasks.find((e) => e.branch === branch);
  if (onBranch && onBranch.state !== 'done') {
    return onBranch;
  }
  const inProgress = mine.filter((entry) => entry.state === 'in-progress');
  return inProgress.length === 1 ? inProgress[0] : undefined;
}

function describeCurrent(entry: BoardTask, board: Board, branch: string | null): CurrentTask {
  const { goal, acceptance } = readTaskBody(entry.task.body);
  const archived = entry.state === 'in-review';
  return {
    ...ref(entry),
    lane: entry.task.lane,
    file: `${archived ? ARCHIVE_DIR : TASKS_DIR}/${entry.fileName}`,
    goal,
    acceptance,
    dependsOn: entry.task.dependsOn.map((id) => {
      const dependency = board.tasks.find((candidate) => candidate.task.id === id);
      return dependency ? ref(dependency) : { id, title: '(unknown task)', state: 'todo' };
    }),
    onItsBranch: entry.branch !== null && entry.branch === branch,
  };
}

function nextStep(
  team: Team,
  me: Member,
  current: CurrentTask | null,
  yourTasks: TaskRef[],
  freeTasks: TaskRef[],
): string {
  const command = team.config.settings.command;
  // A leader who runs out of tasks makes the next one: telling them to
  // "ask Shaurya" when they are Shaurya helps nobody.
  // Your own part never runs out of work, and needs nobody's yes (SPEC 20.1).
  const getMore =
    lanesOf(team, me.id).length > 0
      ? `ask your person what they'd like to add to their part, then: ${command} start "<what, in a few words>"`
      : me.role === 'leader'
        ? `add a task: ${command} task new "<title>" --lane <lane>   (or plan the work: ${command} plan)`
        : `ask ${
            leaders(team)
              .map((leader) => leader.name)
              .join(' or ') || 'your leader'
          } for a task.`;
  if (current) {
    if (!current.onItsBranch) {
      return `Next: ${command} start ${current.id}   (switches to its branch)`;
    }
    if (current.state === 'in-review') {
      return 'Next: your PR is in review. Fix review comments on this branch, commit, and push.';
    }
    if (current.state === 'todo') {
      return `Next: ${command} start ${current.id}`;
    }
    return `Next: commit as "${current.id}: <what>" (extras your person wants on their part go in too); when finished run \`${command} done\`.`;
  }
  const todo = yourTasks.find((task) => task.state !== 'in-review') ?? freeTasks[0];
  if (todo) {
    return `Next: ${command} start ${todo.id}`;
  }
  return yourTasks.length > 0 ? `Next: wait for review, or ${getMore}` : `Next: ${getMore}`;
}

/** Pulls "Goal:" and the "Acceptance:" bullets out of a task body. */
export function readTaskBody(body: string): { goal: string | null; acceptance: string[] } {
  let goal: string | null = null;
  const acceptance: string[] = [];
  let inAcceptance = false;
  for (const line of body.split('\n')) {
    const text = line.trim();
    const goalLine = /^goal:\s*(.*)$/i.exec(text);
    const acceptanceLine = /^acceptance:\s*(.*)$/i.exec(text);
    if (goalLine) {
      goal = goalLine[1] || null;
      inAcceptance = false;
    } else if (acceptanceLine) {
      inAcceptance = true;
      if (acceptanceLine[1]) {
        acceptance.push(acceptanceLine[1]);
      }
    } else if (inAcceptance && /^[-*]\s+/.test(text)) {
      acceptance.push(text.replace(/^[-*]\s+/, ''));
    } else if (text !== '') {
      inAcceptance = false;
    }
  }
  return { goal, acceptance };
}

function laneNotePaths(lanes: Lane[]): string[] {
  return lanes
    .filter((lane) => lane.notes !== undefined && laneHome(lane) !== null)
    .map((lane) => `${laneHome(lane)}/AGENTS.md`);
}

function ref(entry: BoardTask): TaskRef {
  return { id: entry.task.id, title: entry.task.title, state: entry.state };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

// ---------------------------------------------------------------------------
// The text

/**
 * Your finished tasks still not on main a while after their last push: GitHub
 * merges a task within a minute or two, so after 15 minutes its check has
 * likely failed (SPEC 18.7).
 */
function notMerged(board: Board, me: Member, now: Date, checksUrl: string | null): string[] {
  if (checksUrl === null) {
    return [];
  }
  return board.tasks
    .filter(
      (entry) =>
        entry.task.owner === me.id &&
        entry.state === 'in-review' &&
        entry.lastCommitAt !== null &&
        now.getTime() - entry.lastCommitAt.getTime() > MERGE_WAIT_MS,
    )
    .map(
      (entry) =>
        `${entry.task.id} is finished but not merged yet: its check may have failed. See ${checksUrl}`,
    );
}

/** "in-review" reads better as "in review" in text; JSON keeps the id. */
export function stateLabel(state: TaskState): string {
  return state === 'in-review' ? 'in review' : state;
}

/** One block of the brief, plus a shorter version to use if we're over budget. */
interface Part {
  lines: string[];
  shorter?: string[];
  /** Which part gets shortened first when over budget (lower = first). */
  cutOrder?: number;
}

/**
 * Renders the brief within `budget` tokens. If the full text is too long,
 * parts are shortened in a fixed order (teammates, then the team news,
 * contracts, task details, shared files, your files) until it fits.
 */
export function renderBrief(data: BriefData, budget: number): string {
  const parts = briefParts(data);
  const render = () => parts.flatMap((part) => part.lines).join('\n');
  const cuttable = parts
    .filter((part) => part.shorter !== undefined)
    .sort((a, b) => (a.cutOrder ?? 0) - (b.cutOrder ?? 0));
  for (const part of cuttable) {
    if (estimateTokens(render()) <= budget) {
      break;
    }
    part.lines = part.shorter ?? part.lines;
  }
  return render();
}

function briefParts(data: BriefData): Part[] {
  const lanes = data.lanes.length > 0 ? data.lanes.join(', ') : 'none yet';
  const parts: Part[] = [
    {
      lines: [
        `You: ${data.me.name} (${data.me.id}) | lanes: ${lanes} | branch: ${data.branch ?? 'none'}`,
      ],
    },
    taskPart(data),
    listPart('Your files: ', data.files, 6, 4),
  ];
  if (data.shared.length > 0) {
    parts.push(
      listPart('Shared files (minimal edits, add "shared: <file>" to commit): ', data.shared, 5, 4),
    );
  }
  if (data.contracts.length > 0) {
    const full = data.contracts.map(
      (contract) =>
        `${contract.name}${contract.summary ? ` (${contract.summary})` : ''} at ${contract.file}`,
    );
    parts.push({
      lines: [`Contracts: ${full.join('; ')}`],
      shorter: [
        `Contracts (in ${CONTRACTS_DIR}/): ${data.contracts.map((c) => c.name).join(', ')}`,
      ],
      cutOrder: 3,
    });
  }
  const sections =
    data.rules.sections.length > 0 ? ` sections ${data.rules.sections.join(', ')}` : '';
  const notes = data.laneNotes.length > 0 ? `. Lane notes: ${data.laneNotes.join(', ')}` : '';
  parts.push({ lines: [`Rules: ${data.rules.file}${sections}${notes}`] });
  if (data.checks !== null) {
    // Never cut: without it, an AI tests a two-hour site like a bank (Shaurya's trial).
    parts.push({ lines: [`Checks (${data.checks.size}): ${data.checks.text}`] });
  }
  parts.push(teammatesPart(data));
  if (data.sameFiles.length > 0) {
    // Never cut: two people in one file is what this tool is there to prevent.
    parts.push({
      lines: data.sameFiles.map(
        (clash) => `SAME FILE: ${clash}. Agree who changes it before you edit it more.`,
      ),
    });
  }
  if (data.notMerged.length > 0) {
    // Never cut: a failed check is the one thing that stops work reaching main.
    parts.push({ lines: data.notMerged });
  }
  if (data.beforeMerging.length > 0) {
    parts.push({
      lines: data.beforeMerging.map(
        (clash) => `BEFORE YOU MERGE: ${clash}. Let them agree first how it fits together.`,
      ),
    });
  }
  if (data.changes.length > 0) {
    parts.push({
      lines: [`News from your team: ${data.changes.join('; ')}`],
      shorter: [],
      cutOrder: 2,
    });
  }
  if (data.questions.length > 0) {
    parts.push(questionsPart(data));
  }
  if (data.asks.length > 0) {
    // Never cut: your person pressed a button and is waiting for it.
    parts.push({ lines: data.asks.map((ask) => `YOUR PERSON ASKED (on the board): ${ask}`) });
  }
  parts.push({ lines: [data.next] });
  return parts;
}

/** What teammates asked for: someone waits for each answer, so it's never cut to nothing. */
function questionsPart({ questions, command }: BriefData): Part {
  const shown = questions.slice(0, MAX_QUESTIONS);
  const more = questions.length - shown.length;
  return {
    lines: [
      "ASK YOUR PERSON (Yes, No or Let's talk?), then run the command for what they pick:",
      ...shown.flatMap(({ text, how }) => [`- ${text}`, `  ${how}`]),
      ...(more > 0 ? [`- and ${more} more: ${command} inbox`] : []),
    ],
    shorter: [
      `ASK YOUR PERSON: ${questions.length} from teammates wait for an answer: ${command} inbox`,
    ],
    cutOrder: 5,
  };
}

function taskPart(data: BriefData): Part {
  const { current } = data;
  if (current === null) {
    const refs = (tasks: TaskRef[]) =>
      tasks.map((task) => `${task.id} ${task.title} [${stateLabel(task.state)}]`);
    if (data.yourTasks.length > 0) {
      return listPart('Your tasks: ', refs(data.yourTasks), 6, 4);
    }
    if (data.freeTasks.length > 0) {
      return listPart('No tasks yet. Free tasks in your lanes: ', refs(data.freeTasks), 6, 4);
    }
    return { lines: ['No tasks yet.'] };
  }

  const head = `Task ${current.id} ${current.title} [${stateLabel(current.state)}]`;
  const depends =
    current.dependsOn.length > 0
      ? [
          `  Depends on: ${current.dependsOn
            .map((task) => `${task.id} ${task.title} [${stateLabel(task.state)}]`)
            .join(', ')}`,
        ]
      : [];
  const details = [
    current.goal !== null ? `  Goal: ${current.goal}` : `  Details: ${current.file}`,
    ...(current.acceptance.length > 0 ? [`  Acceptance: ${current.acceptance.join('; ')}`] : []),
  ];
  const shortGoal = current.goal !== null ? [`  Goal: ${clipText(current.goal, 120)}`] : [];
  return {
    lines: [head, ...details, ...depends],
    // Cut to the goal's start, and point to the file with everything.
    shorter: [head, ...shortGoal, `  Full task: ${current.file}`, ...depends],
    cutOrder: 4,
  };
}

function teammatesPart(data: BriefData): Part {
  const heading = `Teammates (${data.fetchNote}):`;
  if (data.teammates.length === 0) {
    return { lines: [`${heading} nobody else has a task in progress.`] };
  }
  const items = data.teammates.map(
    ({ name, task }) => `${name} ${task.id} ${task.title} [${stateLabel(task.state)}]`,
  );
  const shown = items.slice(0, 3);
  const more = items.length - shown.length;
  return {
    lines: [heading, `  ${items.join(' | ')}`],
    shorter: [heading, `  ${shown.join(' | ')}${more > 0 ? ` | +${more} more: see status` : ''}`],
    cutOrder: 1,
  };
}

/** A one-line list that can be cut to its first few items. */
function listPart(label: string, items: string[], cutOrder: number, keep: number): Part {
  const line = (shown: string[], more: number) =>
    `${label}${shown.join(', ')}${more > 0 ? `, +${more} more` : ''}`;
  return {
    lines: [line(items, 0)],
    shorter: [line(items.slice(0, keep), Math.max(0, items.length - keep))],
    cutOrder,
  };
}
