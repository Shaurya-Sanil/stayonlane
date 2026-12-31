// The hand-in report (docs/SPEC.md section 14.4): built from the snapshot
// alone, so the terminal and the browser page show the same facts. These use
// the Campus Eats snapshot; test/report.test.ts runs it on real git.

import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  builtWithLine,
  dayOf,
  formatDay,
  handIn,
  localDay,
  readProjectFile,
  renderHandIn,
  weekOf,
} from '../src/core/hand-in.js';
import type { CommitCounts, MemberReport, Snapshot } from '../src/core/snapshot-types.js';
import { campusEats, task } from './helpers/campus-eats.js';

function commits(fields: Partial<CommitCounts> = {}): CommitCounts {
  return {
    total: 0,
    ownLanes: 0,
    shared: 0,
    otherLanes: 0,
    added: 0,
    deleted: 0,
    files: 0,
    ...fields,
  };
}

function member(id: string, name: string, counts: CommitCounts, lanes: string[]): MemberReport {
  return {
    id,
    name,
    leader: id === 'shaurya',
    lanes,
    tasks: { done: 0, inReview: 0, inProgress: 0, todo: 0 },
    commits: counts,
    teamChanges: id === 'shaurya' ? 14 : 0,
    ideas: { accepted: 0, waiting: 0 },
  };
}

/** Campus Eats near the end: two tasks finished in different weeks, one without a date. */
function finishedProject(): Snapshot {
  const snapshot = campusEats([
    task('T-001', { lane: 'web', owner: 'riya', state: 'done', goal: "Show today's menu." }),
    task('T-002', { lane: 'api', owner: 'arjun', state: 'in-review' }),
    task('T-003', { lane: 'web', owner: 'riya', state: 'in-progress' }),
    task('T-004', { lane: 'api', owner: 'arjun', state: 'todo', from: 'riya' }),
    task('T-005', { lane: 'web', owner: 'riya', state: 'done' }),
  ]);
  snapshot.mode = 'report';
  snapshot.progress = { done: 2, total: 5, lanes: [] };
  snapshot.about = 'A food ordering app for our campus.';
  snapshot.stack = ['React, Express'];
  snapshot.report = {
    members: [
      member('shaurya', 'Shaurya', commits(), []),
      member('riya', 'Riya Sharma', commits({ total: 3, ownLanes: 3, files: 4, added: 90 }), [
        'web',
      ]),
      member(
        'arjun',
        'Arjun Mehta',
        commits({ total: 2, ownLanes: 1, otherLanes: 1, files: 2, added: 30, deleted: 4 }),
        ['api'],
      ),
    ],
    clashes: [],
    outOfLane: [
      {
        sha: 'd0cc830',
        at: '2026-12-05T11:00:00+05:30',
        author: 'arjun',
        file: 'src/pages/Login.tsx',
        lane: 'web',
        owners: ['riya'],
      },
    ],
    unknownAuthors: [],
    taskDates: [
      { id: 'T-001', startedAt: '2026-11-24T10:00:00+05:30', doneAt: '2026-12-02T18:00:00+05:30' },
      { id: 'T-002', startedAt: '2026-11-25T10:00:00+05:30', doneAt: '2026-12-07T09:00:00+05:30' },
    ],
    firstAt: '2026-11-20T10:00:00+05:30',
    lastAt: '2026-12-07T09:00:00+05:30',
  };
  return snapshot;
}

describe('days', () => {
  it('keeps the day where it was committed, and writes it the same way everywhere', () => {
    expect(dayOf('2026-12-07T01:00:00+05:30')).toBe('2026-12-07');
    expect(formatDay('2026-12-07')).toBe('7 Dec 2026');
    expect(formatDay('2027-01-31')).toBe('31 Jan 2027');
  });

  it("dates the report by this computer's calendar, not UTC's", () => {
    // Late evening on 6 Dec here is 6 Dec, whatever UTC says.
    expect(localDay(new Date(2026, 11, 6, 23, 30))).toBe('2026-12-06');
    expect(localDay(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01');
  });

  it('starts each week on Monday', () => {
    expect(weekOf('2026-12-07')).toBe('2026-12-07'); // a Monday
    expect(weekOf('2026-12-09')).toBe('2026-12-07');
    expect(weekOf('2026-12-06')).toBe('2026-11-30'); // a Sunday
    expect(weekOf('2027-01-01')).toBe('2026-12-28'); // across the new year
  });
});

describe('PROJECT.md', () => {
  it('has nothing to say while it is still the file init wrote', async () => {
    const template = await readFile('templates/PROJECT.md', 'utf8');
    expect(readProjectFile(template.replace('{{project}}', 'Demo'))).toEqual({
      about: null,
      stack: [],
    });
    expect(readProjectFile(null)).toEqual({ about: null, stack: [] });
  });

  it('reads what we are building and the stack, even with Windows line endings', () => {
    const text = [
      '# Campus Eats',
      '',
      'A food ordering app for our campus.',
      'Students order ahead and skip the line.',
      '',
      '## Stack',
      '- React, Express',
      '- Postgres',
      '',
      '## Goals',
      '- Ship by Friday',
      '',
    ].join('\r\n');
    expect(readProjectFile(text)).toEqual({
      about: 'A food ordering app for our campus.\nStudents order ahead and skip the line.',
      stack: ['React, Express', 'Postgres'],
    });
  });

  it('ends "Built with" with one full stop, even when the stack has its own', () => {
    expect(builtWithLine(['React, Express', 'Postgres'])).toBe(
      'Built with: React, Express, Postgres.',
    );
    expect(builtWithLine(['React, Node, plain JSON files for data.'])).toBe(
      'Built with: React, Node, plain JSON files for data.',
    );
  });
});

describe('handIn', () => {
  it('gathers the facts: dates, parts, connections and progress', () => {
    const result = handIn(finishedProject());
    expect(result.dates).toEqual({ from: '2026-11-20', to: '2026-12-07' });
    expect(result.progress).toEqual({ done: 2, total: 5 });
    expect(result.parts).toEqual([
      {
        lane: 'web',
        owners: ['Riya Sharma'],
        paths: ['src/pages/**'],
        notes: 'The pages people see',
        done: 2,
        total: 3,
      },
      {
        lane: 'api',
        owners: ['Arjun Mehta'],
        paths: ['server/**'],
        notes: null,
        done: 0,
        total: 2,
      },
    ]);
    expect(result.connections).toEqual([
      { contract: 'menu-api', provider: 'api', consumers: ['web'], summary: null },
    ]);
    expect(result.madeOn).toBe('2026-12-06');
  });

  it('gives each person their work, in team order, with the day each task was finished', () => {
    const [shaurya, riya, arjun] = handIn(finishedProject()).people;
    expect(shaurya).toMatchObject({ name: 'Shaurya', leader: true, built: [], inProgress: [] });
    expect(shaurya?.numbers?.total).toBe(0);
    expect(riya?.built).toEqual([
      {
        id: 'T-001',
        title: 'Task T-001',
        goal: "Show today's menu.",
        doneOn: '2026-12-02',
        waitingToMerge: false,
      },
      { id: 'T-005', title: 'Task T-005', goal: null, doneOn: null, waitingToMerge: false },
    ]);
    expect(riya?.inProgress).toEqual([{ id: 'T-003', title: 'Task T-003' }]);
    expect(riya?.ideas).toEqual([
      { id: 'T-004', title: 'Task T-004', state: 'todo', builtBy: 'Arjun Mehta' },
    ]);
    expect(arjun?.built[0]).toMatchObject({ id: 'T-002', waitingToMerge: true });
  });

  it('lists finished tasks week by week, oldest first; undated ones stay out', () => {
    expect(handIn(finishedProject()).timeline).toEqual([
      {
        weekOf: '2026-11-30',
        finished: [{ id: 'T-001', title: 'Task T-001', by: 'Riya Sharma', on: '2026-12-02' }],
      },
      {
        weekOf: '2026-12-07',
        finished: [{ id: 'T-002', title: 'Task T-002', by: 'Arjun Mehta', on: '2026-12-07' }],
      },
    ]);
  });

  it('has no dates, numbers or work section when git could not be read', () => {
    const snapshot = finishedProject();
    snapshot.report = null;
    const result = handIn(snapshot);
    expect(result.dates).toBeNull();
    expect(result.work).toBeNull();
    expect(result.timeline).toEqual([]);
    expect(result.people.every((person) => person.numbers === null)).toBe(true);
  });
});

describe('renderHandIn', () => {
  it("links the code under the title when the repo's page is known", () => {
    const snapshot = finishedProject();
    expect(renderHandIn(handIn(snapshot), 'npx stayonlane')).not.toContain('**Code:**');

    snapshot.repoUrl = 'https://github.com/campus/campus-eats';
    expect(renderHandIn(handIn(snapshot), 'npx stayonlane')).toContain(
      '- **Progress:** 2 of 5 tasks done\n- **Code:** <https://github.com/campus/campus-eats>\n\n_Facts',
    );
  });

  it('writes the sections in order, as markdown', () => {
    const text = renderHandIn(handIn(finishedProject()), 'npx stayonlane');
    const headings = text.split('\n').filter((line) => /^#{1,3} /.test(line));
    expect(headings).toEqual([
      '# Campus Eats',
      '## What we built',
      '## Who owned what',
      '## How the parts fit together',
      "## Each person's part",
      '### Shaurya (leader)',
      '### Riya Sharma',
      '### Arjun Mehta',
      '## Timeline',
      '### Week of 30 Nov 2026',
      '### Week of 7 Dec 2026',
      '## How we worked',
    ]);
    expect(text).toContain('- **Team:** Shaurya (leader), Riya Sharma, Arjun Mehta');
    expect(text).toContain('- **Dates:** 20 Nov 2026 to 7 Dec 2026');
    expect(text).toContain('- **Progress:** 2 of 5 tasks done');
    expect(text).toContain('A food ordering app for our campus.\n\nBuilt with: React, Express.');
    expect(text).toContain('| web | Riya Sharma | src/pages/** | 2 of 3 |');
    expect(text).toContain('- **menu-api**: api provides it to web');
    expect(text).toContain("- T-001 Task T-001 (finished 2 Dec 2026): Show today's menu.");
    expect(text).toContain('- T-002 Task T-002 (finished 7 Dec 2026, waiting to merge)');
    expect(text).toContain('- T-004 Task T-004 (to do, built by Arjun Mehta)');
    expect(text).toContain('In numbers: no code commits yet');
    expect(text).toContain('In numbers: 3 commits, all in their own part, 4 files, +90 / -0 lines');
    expect(text).toContain('- Ideas: 1 became a task, 1 still waiting.');
    expect(text).toContain(
      'In numbers: 2 commits (1 in their own part, 1 in another part), 2 files, +30 / -4 lines',
    );
    expect(text).toContain('- 2 Dec: T-001 Task T-001 (Riya Sharma)');
    expect(text).toContain(
      "- 4 of 5 code commits stayed in the author's own part, 0 changed shared files, 1 changed another person's part.",
    );
    // The count, but not which commit: a teacher would read the list as blame.
    expect(text).not.toContain('d0cc830');
    // The leader's planning shows, and the note about numbers comes first.
    expect(text).toContain('Team changes: 14 (members, parts, tasks and plans)');
    expect(text).toContain(
      "- **Progress:** 2 of 5 tasks done\n\n_Facts from the project's git history. People are listed in team order, not ranked, and counts show activity, not effort or quality._",
    );
    expect(
      text.endsWith("_Made by stayonlane on 6 Dec 2026, from the repo's git history._\n"),
    ).toBe(true);
  });

  it('says how to fill an empty PROJECT.md, and copes with a team that has no work yet', () => {
    const snapshot = campusEats([]);
    snapshot.report = null;
    snapshot.lanes = [];
    snapshot.contracts = [];
    const text = renderHandIn(handIn(snapshot), 'npx stayonlane');
    expect(text).toContain(
      '_No description yet. Write 2-3 sentences under the title in .team/PROJECT.md, then run npx stayonlane report --hand-in again._',
    );
    expect(text).toContain('No parts (lanes) yet.');
    expect(text).toContain("The parts don't share any contracts yet.");
    expect(text).toContain('No tasks finished yet.');
    expect(text).toContain('What they built:\n- nothing finished yet');
    expect(text).not.toContain('## How we worked');
  });

  it("lists a person's finished tasks in the order they were finished", () => {
    const snapshot = finishedProject();
    snapshot.report?.taskDates.push({
      id: 'T-005',
      startedAt: '2026-11-20T10:00:00+05:30',
      doneAt: '2026-11-21T10:00:00+05:30',
    });
    const [, riya] = handIn(snapshot).people;
    expect(riya?.built.map((task) => task.id)).toEqual(['T-005', 'T-001']);
  });

  it('is the same every time for the same snapshot', () => {
    const first = renderHandIn(handIn(finishedProject()), 'npx stayonlane');
    expect(renderHandIn(handIn(finishedProject()), 'npx stayonlane')).toBe(first);
    expect(first).not.toContain('\r');
  });
});
