// A small team as the web pages see it (a Snapshot), for the page logic's
// tests: Riya owns web, Arjun owns api, Shaurya leads and owns no lane.
// Times are fixed, so "4 days ago" stays 4 days ago whenever the tests run.

import type { BriefData, Snapshot, SnapshotTask } from '../../src/core/snapshot-types.js';

/** "Now" for every test that uses this team. */
export const NOW = new Date('2026-12-06T12:00:00Z');

/** An ISO time `hours` before NOW. */
export function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * 60 * 60 * 1000).toISOString();
}

export function task(id: string, fields: Partial<SnapshotTask> = {}): SnapshotTask {
  return {
    id,
    title: `Task ${id}`,
    lane: 'web',
    owner: null,
    state: 'todo',
    branch: null,
    file: `.team/tasks/${id}-x.md`,
    goal: null,
    acceptance: [],
    dependsOn: [],
    contracts: [],
    lastCommitAt: null,
    lastCommitSubject: null,
    quiet: false,
    from: null,
    ...fields,
  };
}

/** What `brief` says, with nothing in it: tests fill in the parts they need. */
export function brief(fields: Partial<BriefData> = {}): BriefData {
  return {
    me: { id: 'riya', name: 'Riya Sharma' },
    lanes: ['web'],
    branch: null,
    current: null,
    yourTasks: [],
    freeTasks: [],
    files: [],
    shared: [],
    contracts: [],
    rules: { file: '.team/RULES.md', sections: [] },
    laneNotes: [],
    checks: null,
    teammates: [],
    fetchNote: '',
    changes: [],
    sameFiles: [],
    notMerged: [],
    beforeMerging: [],
    questions: [],
    directions: [],
    asks: [],
    next: '',
    command: 'npx stayonlane',
    ...fields,
  };
}

/** Campus Eats, seen by Riya in `ui`. Arjun changed one of Riya's files yesterday. */
export function campusEats(tasks: SnapshotTask[]): Snapshot {
  return {
    version: 1,
    project: 'Campus Eats',
    mode: 'local',
    me: { id: 'riya', name: 'Riya Sharma', role: 'member' },
    branch: null,
    members: [
      { id: 'shaurya', name: 'Shaurya', role: 'leader', github: null, lanes: [], joined: true },
      {
        id: 'riya',
        name: 'Riya Sharma',
        role: 'member',
        github: null,
        lanes: ['web'],
        joined: true,
      },
      {
        id: 'arjun',
        name: 'Arjun Mehta',
        role: 'member',
        github: null,
        lanes: ['api'],
        joined: true,
      },
    ],
    lanes: [
      { id: 'web', owners: ['riya'], paths: ['src/pages/**'], notes: 'The pages people see' },
      { id: 'api', owners: ['arjun'], paths: ['server/**'], notes: null },
    ],
    shared: ['package.json'],
    tasks,
    progress: { done: 0, total: tasks.length, lanes: [] },
    contracts: [{ name: 'menu-api', provider: 'api', consumers: ['web'], summary: null }],
    inbox: [
      {
        id: 'arjun-show-the-error',
        kind: 'request',
        from: 'arjun',
        lane: 'web',
        title: 'Show the error message',
        details: '',
        talk: null,
        canAccept: true,
        canDecline: true,
      },
    ],
    report: {
      members: [],
      clashes: [],
      outOfLane: [
        {
          sha: 'd0cc830',
          at: hoursAgo(26),
          author: 'arjun',
          file: 'src/pages/Login.tsx',
          lane: 'web',
          owners: ['riya'],
        },
      ],
      unknownAuthors: [],
      taskDates: [],
      firstAt: null,
      lastAt: null,
    },
    brief: brief(),
    fetchedAt: hoursAgo(1),
    generatedAt: NOW.toISOString(),
    warnings: [],
    command: 'npx stayonlane',
    invite: {
      people: [
        {
          id: 'arjun',
          name: 'Arjun Mehta',
          github: 'arjun-m',
          message: "Hi Arjun Mehta, you're in the Campus Eats team! ...",
        },
      ],
      withoutWork: [],
      blocked: null,
      accessUrl: 'https://github.com/campus/campus-eats/settings/access',
    },
    repoUrl: null,
    about: null,
    stack: [],
    lastUpdateAt: null,
    news: [],
    offline: false,
    prototypes: [],
    start: 'ready',
    plan: null,
    written: null,
    reportAsked: false,
  };
}
