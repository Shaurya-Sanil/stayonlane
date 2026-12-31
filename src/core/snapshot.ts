// The web UI's data (docs/SPEC.md section 12.1): the team, the board and your
// brief, the inbox and the report, turned into one plain JSON object.
// loadSnapshot reads them (like brief, inbox and report do); buildSnapshot is
// pure. So `ui` shows exactly what the terminal commands show.

import { isQuiet, progressOf } from './activity.js';
import type { BoardTask } from './board.js';
import { buildBrief, readTaskBody } from './brief.js';
import { readProjectFile } from './hand-in.js';
import { canAccept, canDecline, type InboxItem } from './inbox.js';
import { checksPage, repoPageUrl } from './github.js';
import { recentNews } from './news.js';
import { loadInvites, type Invites } from './ops/invite.js';
import { loadPlanView } from './ops/plan.js';
import { loadView, withTeamOnMain, type View } from './ops/view.js';
import { ARCHIVE_DIR, PROJECT_FILE, REPORT_FILE, TASKS_DIR } from './paths.js';
import { atCommit, remoteUrl, workingTree, type Repo } from './repo.js';
import { requirementsOf } from './requirements.js';
import { buildReport, type Report } from './report.js';
import type { Snapshot, SnapshotPlan, SnapshotTask } from './snapshot-types.js';
import { lanesOf } from './team.js';

/** How many news lines My work lists. */
const NEWS_SHOWN = 10;

export interface SnapshotInput {
  view: View;
  /** The branch this folder is on. */
  branch: string | null;
  mode: Snapshot['mode'];
  now: Date;
  /** The inbox as it is on main; defaults to the one on disk (view.inbox). */
  inbox?: InboxItem[];
  /** Who built what (it needs a git log, so loadSnapshot reads it). */
  report?: Report | null;
  /** What to send each person (local mode only). */
  invites?: Invites | null;
  /** The plan that waits for an OK (for the leader's own board). */
  plan?: SnapshotPlan | null;
  /** The report on main, or null. */
  written?: string | null;
  /** The remote's URL, for the repo's page. */
  remoteUrl?: string | null;
  /** .team/PROJECT.md as written, or null if it's missing. */
  projectText?: string | null;
}

/**
 * Reads this repo (like `brief` and `status`, offline) and builds its snapshot.
 * Pass the view if you've already loaded it, so it isn't read twice.
 */
export async function loadSnapshot(
  repo: Repo,
  mode: Snapshot['mode'],
  now = new Date(),
  loaded?: View,
): Promise<Snapshot> {
  // The team and the inbox from main, not from disk: an idea proposed from the
  // page must show up even when this folder is on a task branch.
  const view = await withTeamOnMain(repo, loaded ?? (await loadView(repo)));
  const { inbox } = view;
  const report = await buildReport(repo, view.team, view.board, inbox);
  const remote = await remoteUrl(repo, view.team.config.settings.remote);
  const projectText = await workingTree(repo).read(PROJECT_FILE);
  const local = mode === 'local';
  const [invites, plan, written] = await Promise.all([
    local ? loadInvites(repo) : null,
    local && view.me?.role === 'leader' ? loadPlanView(repo) : null,
    atCommit(repo, view.board.mainRev).read(REPORT_FILE),
  ]);
  return buildSnapshot({
    invites,
    plan,
    written,
    view,
    branch: repo.branch,
    mode,
    now,
    inbox,
    report,
    remoteUrl: remote,
    projectText,
  });
}

export function buildSnapshot({
  view,
  branch,
  mode,
  now,
  inbox = view.inbox,
  report = null,
  remoteUrl = null,
  invites = null,
  plan = null,
  written = null,
  projectText = null,
}: SnapshotInput): Snapshot {
  const { team, board } = view;
  const { about, stack } = readProjectFile(projectText);
  // The report is for everyone to read, so it has no "you" in it.
  const me = mode === 'local' ? view.me : null;

  return {
    version: 1,
    project: team.config.project,
    mode,
    me: me ? { id: me.id, name: me.name, role: me.role } : null,
    branch: mode === 'local' ? branch : null,
    // Emails are left out on purpose: the report uses this too.
    members: team.members.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      github: member.github ?? null,
      lanes: lanesOf(team, member.id).map((lane) => lane.id),
      joined: member.emails.length > 0,
    })),
    lanes: team.config.lanes.map((lane) => ({
      id: lane.id,
      owners: lane.owners,
      paths: lane.paths,
      notes: lane.notes ?? null,
    })),
    shared: team.config.shared,
    tasks: board.tasks.map((entry) =>
      snapshotTask(entry, now, team.config.settings.quietAfterHours),
    ),
    progress: progressOf(team, board),
    contracts: team.contracts.map((contract) => ({
      name: contract.name,
      provider: contract.provider ?? null,
      consumers: contract.consumers,
      summary: contract.summary ?? null,
    })),
    inbox: inbox.map((item) => ({
      id: item.id,
      kind: item.kind,
      from: item.from,
      lane: item.lane ?? null,
      title: item.title,
      details: item.details,
      talk: item.talk ?? null,
      canAccept: me !== null && canAccept(team, me, item),
      canDecline: me !== null && canDecline(team, me, item),
    })),
    report:
      report === null
        ? null
        : {
            members: report.members,
            outOfLane: report.outOfLane,
            clashes: report.clashes,
            // Emails stay out of the report.
            unknownAuthors: mode === 'local' ? report.unknownAuthors : [],
            taskDates: report.taskDates,
            firstAt: report.firstAt,
            lastAt: report.lastAt,
          },
    brief: me
      ? buildBrief({
          team,
          me,
          board,
          branch,
          now,
          news: recentNews(view.news, now),
          inbox: view.inbox,
          checksUrl: checksPage(team.config.settings, remoteUrl),
        })
      : null,
    fetchedAt: board.fetchedAt?.toISOString() ?? null,
    generatedAt: now.toISOString(),
    warnings: board.warnings,
    command: team.config.settings.command,
    // The invites are only for the people on the team, so the report skips them.
    invite:
      invites === null
        ? null
        : {
            people: invites.people,
            withoutWork: invites.withoutWork,
            blocked: invites.blocked,
            accessUrl: invites.accessUrl,
          },
    start: invites?.stage.kind ?? null,
    plan,
    written,
    reportAsked: mode === 'local' && view.state.reportAskedAt !== null,
    autoMerge: checksPage(team.config.settings, remoteUrl) !== null,
    repoUrl: repoPageUrl(remoteUrl),
    about,
    stack,
    // News is about what's new to you, so the report has none.
    news:
      mode === 'local'
        ? view.news.entries
            // What you asked your own AI for isn't news from the team.
            .filter((entry) => entry.kind !== 'ask')
            // An answer to you stays, however busy the day is.
            .filter(({ kind }, i, all) => kind === 'answer' || i >= all.length - NEWS_SHOWN)
            .reverse()
            .map(({ at, text, kind }) => ({ at, text, kind }))
        : [],
    offline:
      mode === 'local' &&
      view.news.offlineUntil !== null &&
      now.getTime() < Date.parse(view.news.offlineUntil),
  };
}

function snapshotTask(entry: BoardTask, now: Date, quietAfterHours: number): SnapshotTask {
  const { task } = entry;
  const { goal } = readTaskBody(task.body);
  // Once `done` has run (on the task branch, or merged), the file is in archive/.
  const archived = entry.state === 'in-review' || entry.state === 'done';
  return {
    id: task.id,
    title: task.title,
    lane: task.lane,
    owner: task.owner ?? null,
    state: entry.state,
    branch: entry.branch,
    file: `${archived ? ARCHIVE_DIR : TASKS_DIR}/${entry.fileName}`,
    goal,
    requirements: requirementsOf(task.body),
    dependsOn: task.dependsOn,
    contracts: task.contracts,
    lastCommitAt: entry.lastCommitAt?.toISOString() ?? null,
    lastCommitSubject: entry.lastCommitSubject,
    quiet: isQuiet(entry, now, quietAfterHours),
    from: task.from ?? null,
  };
}
