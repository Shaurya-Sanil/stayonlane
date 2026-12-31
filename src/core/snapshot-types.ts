// The shapes of the data the web UI shows (docs/SPEC.md section 12.1).
//
// The browser code (src/web) imports its types from here. That's why this
// file must never import anything: an import would pull Node-only code
// (git, files) into the type check of the web page. Types only, no values.

/** What the team sees. "in-review" = done on its branch, waiting for the PR to merge. */
export type TaskState = 'todo' | 'in-progress' | 'in-review' | 'done';

/**
 * clash: you and a teammate changed the same file.
 * merge: for a leader, two teammates changed the same file. Nothing to stop
 * editing, but good to know before merging both.
 * change: something started, finished, was added or decided.
 * work: a teammate pushed more commits on their task. Nice to know, but not
 * worth interrupting an AI for: it waits for the next prompt.
 * ask: you pressed a button on the board that is work for your AI (asks.ts).
 * question: a teammate asks for something, and you decide (SPEC section 21).
 * answer: a teammate answered what you asked for.
 */
export type NewsKind = 'clash' | 'merge' | 'change' | 'work' | 'ask' | 'question' | 'answer';

export type Role = 'leader' | 'member';

export interface TaskRef {
  id: string;
  title: string;
  state: TaskState;
}

export interface CurrentTask extends TaskRef {
  lane: string;
  /** Path of the task file, for the full details. */
  file: string;
  goal: string | null;
  acceptance: string[];
  dependsOn: TaskRef[];
  /** True if you're on the task's branch right now. */
  onItsBranch: boolean;
}

/** One person's working context: what `brief` prints, as data. */
/** A picked prototype that every AI follows (docs/SPEC.md section 16). */
export interface Direction {
  round: string;
  title: string;
  member: string;
  /** Their display name, or "your" when it's your own prototype. */
  name: string;
  /** "prototypes/first-look/riya/" */
  folder: string;
  why: string | null;
}

export interface BriefData {
  me: { id: string; name: string };
  lanes: string[];
  branch: string | null;
  /** The task you're working on, if there is one. */
  current: CurrentTask | null;
  /** Your tasks to choose from, when you aren't on one. */
  yourTasks: TaskRef[];
  /** Unassigned tasks in your lanes, when you have none. */
  freeTasks: TaskRef[];
  files: string[];
  shared: string[];
  contracts: { name: string; summary: string | null; file: string }[];
  rules: { file: string; sections: string[] };
  laneNotes: string[];
  /** How much checking each task gets, from the project's size (null: none was set). */
  checks: { size: string; text: string } | null;
  teammates: { name: string; task: TaskRef }[];
  fetchNote: string;
  /** The team news of the last day, at most 10 lines (docs/SPEC.md section 17). */
  changes: string[];
  /** "you (T-014) and Riya (T-012 Login page) both changed src/api.ts" */
  sameFiles: string[];
  /** Your finished tasks that GitHub's check hasn't merged after 15 minutes (merge: auto). */
  notMerged: string[];
  /** For leaders: "Riya (T-012 Login page) and Arjun (T-013 Navbar) both changed src/api.ts" */
  beforeMerging: string[];
  /** Inbox items you can accept (you lead, or own their lane). */
  questions: { text: string; how: string }[];
  /** What you asked your AI for on the board, not done yet (docs/SPEC.md section 19.3). */
  asks: string[];
  /** Prototypes the team picked to follow, newest round first, at most 2 (SPEC section 16). */
  directions: Direction[];
  next: string;
  /** settings.command, e.g. "npx stayonlane". */
  command: string;
}

export interface SnapshotMember {
  id: string;
  name: string;
  role: Role;
  github: string | null;
  /** Ids of the lanes this member owns. */
  lanes: string[];
  /** True once they've run `join` (an email is linked). Only yes or no: never the email. */
  joined: boolean;
}

export interface SnapshotLane {
  id: string;
  owners: string[];
  paths: string[];
  notes: string | null;
}

export interface SnapshotTask {
  id: string;
  title: string;
  lane: string;
  owner: string | null;
  state: TaskState;
  /** The task branch, if one exists here or on the remote. */
  branch: string | null;
  /** Where the task's file lives, e.g. ".team/tasks/T-012-login.md". */
  file: string;
  goal: string | null;
  acceptance: string[];
  dependsOn: string[];
  contracts: string[];
  /** The newest commit on the task branch (ISO time), or null without a branch. */
  lastCommitAt: string | null;
  /**
   * That commit's message, first line, e.g. "T-012: add password check"; null
   * without a branch. Commit messages are already public in the repo.
   */
  lastCommitSubject: string | null;
  /** In progress with no commit for settings.quietAfter (docs/SPEC.md section 14.1). */
  quiet: boolean;
  /** The member whose idea it was (from the ideas inbox), or null. */
  from: string | null;
}

export interface SnapshotContract {
  name: string;
  /** The lane that provides it. */
  provider: string | null;
  /** The lanes that use it. */
  consumers: string[];
  summary: string | null;
}

/** One idea or request in the inbox (docs/SPEC.md section 14.5). */
export interface SnapshotInboxItem {
  /** The file name without ".md", e.g. "riya-dark-mode-toggle". */
  id: string;
  kind: 'idea' | 'request';
  from: string;
  lane: string | null;
  title: string;
  details: string;
  /** Someone who decides wants to talk about it first (section 21.2). */
  talk: { by: string; note: string } | null;
  /** You may turn it into a task (always false on the site). */
  canAccept: boolean;
  /** You may remove it (always false on the site). */
  canDecline: boolean;
}

// ---------------------------------------------------------------------------
// `report` (docs/SPEC.md section 14.4). The CLI and the web UI share these.

export interface TaskCounts {
  done: number;
  inReview: number;
  inProgress: number;
  todo: number;
}

export interface CommitCounts {
  /** Commits that changed code (not only .team/ files). */
  total: number;
  /** Only files in your lanes, or files no lane owns. */
  ownLanes: number;
  /** Touched a shared file (and nothing in another lane). */
  shared: number;
  /** Touched at least one file in a lane you don't own. */
  otherLanes: number;
  added: number;
  deleted: number;
  /** Different files changed, .team/ not counted. */
  files: number;
}

export interface MemberReport {
  id: string;
  name: string;
  leader: boolean;
  lanes: string[];
  tasks: TaskCounts;
  commits: CommitCounts;
  /** `team:` commits: members, lanes, tasks, plans. */
  teamChanges: number;
  /** Their ideas and requests: how many became tasks, how many wait in the inbox. */
  ideas: { accepted: number; waiting: number };
}

export interface OutOfLaneCommit {
  sha: string;
  /** When it was committed (ISO time): the Lanes page only flags recent ones. */
  at: string;
  author: string;
  file: string;
  lane: string;
  owners: string[];
}

/** One file that two or more people's unfinished tasks change: a likely merge conflict. */
export interface FileClash {
  file: string;
  /** The tasks that change it, by number. They have at least two different owners. */
  tasks: string[];
}

export interface SnapshotReport {
  /** In team order: never ranked. */
  members: MemberReport[];
  /** Newest first. */
  outOfLane: OutOfLaneCommit[];
  /** Files that unfinished work of different people changes, by path. */
  clashes: FileClash[];
  /** Emails no member has, with their commit counts (empty on the public site). */
  unknownAuthors: { email: string; commits: number }[];
  /** By task number: when each task was started and finished. */
  taskDates: TaskDates[];
  /** The first and the last commit since the team was set up (ISO times), or null. */
  firstAt: string | null;
  lastAt: string | null;
}

/**
 * From the commits `start` and `done` make ("T-012: start", "T-012: done").
 * ISO times as git wrote them, in the committer's own time zone.
 */
export interface TaskDates {
  id: string;
  /** The first start (a task can be taken over). */
  startedAt: string | null;
  /** The last done. */
  doneAt: string | null;
}

/** How many tasks are done, overall and per lane (lanes with tasks only). */
export interface SnapshotProgress {
  done: number;
  total: number;
  lanes: { lane: string; done: number; total: number }[];
}

/**
 * Everything one page of the web UI shows, as plain JSON.
 * `local`: served by `stayonlane ui` on your computer, with you and your brief.
 * `site`: exported by `stayonlane site` for everyone to read; no "you".
 */
export interface Snapshot {
  version: 1;
  project: string;
  mode: 'local' | 'site';
  /** You, if your git email is linked to a member (always null on the site). */
  me: { id: string; name: string; role: Role } | null;
  /** The branch this folder is on (null on the site). */
  branch: string | null;
  /** Never contains emails: the site is public. */
  members: SnapshotMember[];
  lanes: SnapshotLane[];
  shared: string[];
  /** Sorted by task number. */
  tasks: SnapshotTask[];
  progress: SnapshotProgress;
  contracts: SnapshotContract[];
  /** The ideas inbox, as it is on main. */
  inbox: SnapshotInboxItem[];
  /** Who built what, from git (null if it couldn't be read). */
  report: SnapshotReport | null;
  /** Your brief (null on the site, or if you haven't joined). */
  brief: BriefData | null;
  /** When teammates' work was last downloaded (ISO time), or null if never. */
  fetchedAt: string | null;
  /** When this snapshot was made (ISO time). */
  generatedAt: string;
  warnings: string[];
  /** How to run stayonlane here, e.g. "npx stayonlane", for "Same as:" hints. */
  command: string;
  /** What to send each person so they can join (null on the site). */
  invite: SnapshotInvite | null;
  /** Where the team is in its start (docs/SPEC.md section 19); null on the site. */
  start: 'plan' | 'skeleton' | 'push' | 'ready' | null;
  /** The plan that waits for the leader's OK, for leaders only. */
  plan: SnapshotPlan | null;
  /** The project report their AI wrote, as markdown, or null until the leader has it made. */
  written: string | null;
  /** The leader pressed "Create the report", and their AI hasn't saved it yet. */
  reportAsked: boolean;
  /** The repo's page on GitHub, for the hand-in report, or null for other hosts. */
  repoUrl: string | null;
  /** What we're building: the text under PROJECT.md's title, or null if it's still empty. */
  about: string | null;
  /** The lines under PROJECT.md's "## Stack" heading, e.g. ["React, Express"]. */
  stack: string[];
  /**
   * When you last ran `update` on this computer (ISO time), so My work's
   * update starts from there. Null if never, and always on the site.
   */
  lastUpdateAt: string | null;
  /** What teammates did, newest first (docs/SPEC.md section 17). Empty on the site. */
  news: { at: string; text: string; kind: NewsKind }[];
  /** The last automatic download failed, so teammates' work may be older than it looks. */
  offline: boolean;
  /** Prototype rounds, newest first (docs/SPEC.md section 16). */
  prototypes: SnapshotRound[];
}

/** Where one person's prototype is, from their task's state. */
export type PrototypeState = 'no-task' | 'todo' | 'building' | 'in-review' | 'merged';

export interface SnapshotRound {
  slug: string;
  title: string;
  /** What to try, as the leader wrote it (may be empty). */
  brief: string;
  started: string | null;
  /** Whose prototype is the team's direction, or null. */
  picked: string | null;
  why: string | null;
  /** One per member, in the round's order. */
  prototypes: SnapshotPrototype[];
}

export interface SnapshotPrototype {
  member: string;
  taskId: string | null;
  state: PrototypeState;
  /** "prototypes/first-look/riya" */
  folder: string;
  /**
   * Where the page shows it from: main once merged, the task branch while
   * it's in review (ui only). Null: there's no index.html to show yet.
   */
  shownFrom: 'main' | 'branch' | null;
  /** The page to open, relative to the board: "prototypes/first-look/riya/index.html". */
  page: string | null;
  /** Their note.md (what they tried and why), or null. */
  note: string | null;
}

/** See src/core/ops/invite.ts: the same messages `stayonlane invite` prints. */
export interface SnapshotInvite {
  /** Empty when everyone has joined, or while it's too early. */
  people: { id: string; name: string; github: string | null; message: string }[];
  /** People who haven't joined and have nothing to build yet. */
  withoutWork: string[];
  /** Why nobody can be invited yet, or null. */
  blocked: { message: string; fix: string } | null;
  /** GitHub's page where the repo's owner gives people access, or null. */
  accessUrl: string | null;
}

/** The plan as the leader reads it before saying OK (src/core/plan-view.ts). */
export interface SnapshotPlan {
  /** Names this exact plan, so an OK can't land on a newer one. */
  key: string;
  /** False while the AI is still filling it in. */
  ready: boolean;
  idea: string;
  people: {
    id: string;
    name: string;
    parts: { lane: string; paths: string[]; notes: string | null }[];
    tasks: { title: string; goal: string | null }[];
    /** Where their part meets the others', one sentence each. */
    fits: string[];
  }[];
  warnings: string[];
  /** The change the leader asked for, until their AI has made it. */
  note: string | null;
}
