// TODO.md (docs/SPEC.md section 18.3): each person's tasks and the one prompt
// for their AI, from main. The example below is the one in the SPEC.

import { describe, expect, it } from 'vitest';
import type { Task } from '../src/core/tasks.js';
import { DEFAULT_SETTINGS, type Team } from '../src/core/team.js';
import {
  headingAnchor,
  readMainTasks,
  todoAnchors,
  todoFileText,
  todoGithubPath,
  type MainTasks,
} from '../src/core/todo.js';

const team: Team = {
  config: {
    version: 1,
    project: 'Campus Eats',
    lanes: [
      {
        id: 'web',
        owners: ['riya'],
        paths: ['src/pages/**', 'src/components/**'],
        rules: [],
      },
      { id: 'api', owners: ['shaurya'], paths: ['server/**'], rules: [] },
    ],
    shared: [],
    settings: { ...DEFAULT_SETTINGS },
  },
  members: [
    { id: 'shaurya', name: 'Shaurya', role: 'leader', emails: ['s@example.com'] },
    { id: 'riya', name: 'Riya Sharma', role: 'member', emails: [], github: 'riya-s' },
  ],
  contracts: [],
};

function task(id: string, title: string, fields: Partial<Task> = {}): Task {
  return {
    id,
    title,
    lane: 'web',
    status: 'todo',
    dependsOn: [],
    contracts: [],
    body: '',
    ...fields,
  };
}

const tasks: MainTasks = {
  open: [
    task('T-002', 'Menu page', {
      owner: 'riya',
      body: "Goal: A page that lists today's dishes with their prices.\n",
    }),
    task('T-004', 'Orders API', { lane: 'api', owner: 'shaurya' }),
    task('T-005', 'Cart', { owner: 'riya', dependsOn: ['T-004'] }),
    task('T-009', 'Menu search', { dependsOn: ['T-002'] }),
  ],
  done: [task('T-001', 'Menu API', { lane: 'api', owner: 'riya', status: 'done' })],
};

const GITHUB = 'campus/campus-eats';

/** The AI asks what the person wants before it builds: their part gets their own touch. */
const ASK_FIRST =
  '3. Tell me in a few sentences what I am building and how it fits with the others, and ask me how I want it to look and work.';

describe('TODO.md', () => {
  it('shows each person their part, their prompt and their tasks', () => {
    const text = todoFileText(null, { team, tasks, githubPath: GITHUB });
    expect(text).toBe(
      [
        '<!-- stayonlane:start (generated: edit .team/ instead) -->',
        '# To do: Campus Eats',
        '',
        'Find your name, copy the prompt into your AI, and it does the rest. stayonlane updates this list when work lands in main.',
        '',
        'People: [Shaurya](#shaurya) | [Riya Sharma](#riya-sharma)',
        '',
        '## Shaurya',
        '',
        'Your part: api (server/**)',
        '',
        'Paste this into your AI:',
        '',
        '```text',
        "I'm Shaurya (shaurya) on the Campus Eats team, and you're my AI. We use stayonlane.",
        "1. If this folder isn't the repo yet: git clone https://github.com/campus/campus-eats.git and work in it. It needs Node.js 22.20+ and git; if one is missing, tell me how to install it.",
        "2. Run: npx stayonlane join shaurya   Our team's board opens in my browser: tell me it's there and what I can do on it.",
        ASK_FIRST,
        '4. Read AGENTS.md and follow it: build my tasks one at a time (start, build, done), showing me each one, until none are left.',
        '```',
        '',
        '- Next: T-004 Orders API',
        '',
        '## Riya Sharma',
        '',
        'Your part: web (src/pages/**, src/components/**)',
        '',
        'Paste this into your AI:',
        '',
        '```text',
        "I'm Riya Sharma (riya) on the Campus Eats team, and you're my AI. We use stayonlane.",
        "1. If this folder isn't the repo yet: git clone https://github.com/campus/campus-eats.git and work in it. It needs Node.js 22.20+ and git; if one is missing, tell me how to install it.",
        "2. Run: npx stayonlane join riya   Our team's board opens in my browser: tell me it's there and what I can do on it.",
        ASK_FIRST,
        '4. Read AGENTS.md and follow it: build my tasks one at a time (start, build, done), showing me each one, until none are left.',
        '```',
        '',
        "- Next: T-002 Menu page. A page that lists today's dishes with their prices.",
        "- Then: T-005 Cart (after T-004, Shaurya's)",
        '- Done: T-001',
        '',
        '## Anyone in the lane can take these',
        '',
        "- T-009 Menu search (web, after T-002, Riya Sharma's)",
        '<!-- stayonlane:end -->',
        '',
      ].join('\n'),
    );
  });

  it('keeps what the team wrote below the block, and comes out the same again', () => {
    const first = todoFileText('# Our own notes\n\nBuy snacks.\n', {
      team,
      tasks,
      githubPath: GITHUB,
    });
    expect(first.endsWith('<!-- stayonlane:end -->\n\n# Our own notes\n\nBuy snacks.\n')).toBe(
      true,
    );
    expect(todoFileText(first, { team, tasks, githubPath: GITHUB })).toBe(first);
  });

  it('says what to do when there is nothing yet, or nothing ready', () => {
    const empty = todoFileText(null, { team, tasks: { open: [], done: [] }, githubPath: null });
    // No prompt before the plan: in a trial it was sent early, and led to nothing.
    expect(empty).toContain("Nothing to do yet: the work isn't planned.");
    expect(empty).not.toContain('Paste this into your AI');

    // Off GitHub, nobody can guess the link: the AI is told to clone the repo.
    expect(todoFileText(null, { team, tasks, githubPath: null })).toContain(
      "1. If this folder isn't the repo yet: clone this repo and work in it.",
    );

    const blocked = todoFileText(null, {
      team,
      tasks: {
        open: [
          task('T-004', 'Orders API', { lane: 'api', owner: 'shaurya' }),
          task('T-005', 'Cart', { owner: 'riya', dependsOn: ['T-004'] }),
        ],
        done: [],
      },
      githubPath: GITHUB,
    });
    expect(blocked).toContain(
      "- Next: nothing yet: each of your tasks waits on another one.\n- Then: T-005 Cart (after T-004, Shaurya's)",
    );
  });

  it("links each person by GitHub's anchor for their name", () => {
    expect(headingAnchor('Riya Sharma')).toBe('riya-sharma');
    expect(headingAnchor("D'Souza, Ann-Marie")).toBe('dsouza-ann-marie');
    const twins: Team = {
      ...team,
      members: [
        { id: 'a', name: 'Sam', role: 'leader', emails: [] },
        { id: 'b', name: 'Sam', role: 'member', emails: [] },
      ],
    };
    expect([...todoAnchors(twins).values()]).toEqual(['sam', 'sam-1']);
  });

  it('only links GitHub, the same from every clone', () => {
    expect(todoGithubPath('git@github.com:campus/campus-eats.git')).toBe(GITHUB);
    expect(todoGithubPath('https://riya:secret@github.com/campus/campus-eats')).toBe(GITHUB);
    expect(todoGithubPath('https://github.com/Campus/Campus-Eats.git')).toBe(GITHUB);
    expect(todoGithubPath('git@gitlab.com:campus/menu.git')).toBeNull();
    expect(todoGithubPath(null)).toBeNull();
  });

  it('reads open tasks from tasks/ and finished ones from archive/, in id order', async () => {
    const files = new Map([
      ['.team/tasks/T-003-b.md', '---\nid: T-003\ntitle: B\nlane: web\nstatus: todo\n---\n'],
      ['.team/tasks/T-002-a.md', '---\nid: T-002\ntitle: A\nlane: web\nstatus: in-progress\n---\n'],
      ['.team/archive/T-001-c.md', '---\nid: T-001\ntitle: C\nlane: web\nstatus: done\n---\n'],
    ]);
    const source = {
      read: (file: string) => Promise.resolve(files.get(file) ?? null),
      list: (dir: string) =>
        Promise.resolve(
          [...files.keys()]
            .filter((file) => file.startsWith(`${dir}/`))
            .map((file) => file.slice(dir.length + 1)),
        ),
    };
    const read = await readMainTasks(source);
    expect(read.open.map((t) => t.id)).toEqual(['T-002', 'T-003']);
    expect(read.done.map((t) => t.id)).toEqual(['T-001']);
  });
});
