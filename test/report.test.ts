// `report` (docs/SPEC.md section 14.4): who built what, from git. Three
// people, real commits: work in your own lane, a shared file, a commit in
// someone else's lane, and a commit from an email nobody linked.

import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRepo } from '../src/core/repo.js';
import { REPORT_MARKER } from '../src/core/report-file.js';
import { loadSnapshot } from '../src/core/snapshot.js';
import { gitIn, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;

async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

async function work(
  clone: string,
  file: string,
  lines: number,
  message: string,
  ...extra: string[]
) {
  await writeRepoFile(clone, file, 'x\n'.repeat(lines));
  await gitIn(clone, 'add', file);
  await gitIn(clone, ...extra, 'commit', '-q', '-m', message);
}

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
  await cli(L, 'lane', 'add', 'auth', '--paths', 'src/auth/**', '--owner', 'riya');
  await cli(L, 'lane', 'add', 'ui', '--paths', 'src/ui/**', '--owner', 'arjun');
  await cli(
    L,
    'task',
    'new',
    'Login page',
    '--lane',
    'auth',
    '--owner',
    'riya',
    '--goal',
    'Email and password login.',
  );
  await cli(L, 'task', 'new', 'Navbar', '--lane', 'ui', '--owner', 'arjun');
  // package.json becomes a shared file (a leader's hand edit of team.yml).
  const teamFile = path.join(L, '.team', 'team.yml');
  const team = await readFile(teamFile, 'utf8');
  await writeFile(teamFile, team.replace(/^shared: .*$/m, 'shared: [package.json]'));
  await gitIn(L, 'commit', '-q', '-am', 'team: share package.json');
  // The leader's skeleton lays out both lanes: setting up, not work in them.
  await writeRepoFile(L, 'src/auth/index.ts', 'export {};\n');
  await writeRepoFile(L, 'src/ui/index.ts', 'export {};\n');
  await gitIn(L, 'add', 'src');
  await gitIn(L, 'commit', '-q', '-m', 'setup: skeleton');
  await gitIn(L, 'push', '-q');

  await cli(world.riya, 'join', 'riya');
  await cli(world.arjun, 'join', 'arjun');

  await cli(world.riya, 'start', 'T-001');
  await work(world.riya, 'src/auth/Login.tsx', 10, 'T-001: login form');
  await work(world.riya, 'package.json', 2, 'T-001: add a script\n\nshared: package.json');
  await cli(world.riya, 'done', '--no-pr');

  await cli(world.arjun, 'start', 'T-002');
  await work(world.arjun, 'src/ui/Navbar.tsx', 5, 'T-002: navbar');
  await work(world.arjun, 'src/auth/Login.tsx', 1, 'T-002: fix the login button too');
  // A commit made with an email no member has (a laptop's default, say).
  await work(
    world.arjun,
    'src/ui/Footer.tsx',
    3,
    'T-002: footer',
    '-c',
    'user.email=dev@laptop.local',
  );
  await cli(world.arjun, 'done', '--no-pr');

  // sync, not a bare fetch: the leader's .team/ needs the emails that join linked.
  await cli(L, 'sync');
}, 300_000);

afterAll(async () => {
  await world.cleanup();
});

describe('report', () => {
  it('shows each member in team order, with tasks, commits by lane and lines', async () => {
    const { stdout } = await cli(world.leader, 'report');
    expect(stdout).toContain('Demo: who built what (from git, as of last fetch: just now;');
    expect(stdout).toContain(
      [
        'Arjun (arjun), lanes: ui',
        '  Tasks: 1 in review',
        '  Commits: 2 (1 in own lanes, 1 in other lanes), +6 / -0 lines',
      ].join('\n'),
    );
    expect(stdout).toContain(
      [
        'Riya (riya), lanes: auth',
        '  Tasks: 1 in review',
        '  Commits: 2 (1 in own lanes, 1 in shared files), +12 / -0 lines',
      ].join('\n'),
    );
    // The leader set the team up, skeleton too: that shows as team changes, not code.
    expect(stdout).toMatch(
      /Shaurya \(shaurya, leader\), lanes: none\n {2}Tasks: none yet\n {2}Commits: none yet\n {2}Team changes: \d+/,
    );
  });

  it("lists commits in someone else's lane, for the owner to look at", async () => {
    const { stdout } = await cli(world.leader, 'report');
    expect(stdout).toMatch(
      /Commits in someone else's lane \(for the lane's owner to look at\):\n {2}[0-9a-f]{7} {2}arjun {2}src\/auth\/Login\.tsx {2}\(lane auth, owner Riya\)/,
    );
  });

  it("dates each commit in someone else's lane, so the page can flag only recent ones", async () => {
    const snapshot = await loadSnapshot(await openRepo(world.leader), 'local');
    const [commit] = snapshot.report?.outOfLane ?? [];
    expect(commit).toMatchObject({ author: 'arjun', file: 'src/auth/Login.tsx', lane: 'auth' });
    // Made during this test run: a real time, minutes old at most.
    const age = Date.now() - new Date(commit?.at ?? 0).getTime();
    expect(age).toBeGreaterThanOrEqual(0);
    expect(age).toBeLessThan(60 * 60 * 1000);
  });

  it('names emails no member has, with how to link them', async () => {
    const { stdout } = await cli(world.leader, 'report');
    expect(stdout).toContain('Commits from emails no member has: dev@laptop.local (1)');
    expect(stdout).toContain('Fix: ask that person to run: npx stayonlane join');
  });

  it('gives each person their part, for the demo', async () => {
    const { stdout } = await cli(world.riya, 'report', '--me');
    expect(stdout).toBe(
      [
        'Riya: your part of Demo, for the demo',
        '',
        'Your lanes',
        '  auth: src/auth/**',
        '',
        'What you built',
        '  T-001 Login page (in review): Email and password login.',
        '',
        'In numbers',
        '  2 commits, 2 files, +12 / -0 lines',
        '',
      ].join('\n'),
    );
  });

  it('prints markdown for slides and READMEs', async () => {
    const all = await cli(world.leader, 'report', '--md');
    expect(all.stdout).toContain('# Demo: who built what');
    expect(all.stdout).toContain('| Member | Lanes | Tasks | Commits | Ideas |');
    expect(all.stdout).toContain(
      '| Arjun | ui | 1 in review | 2 (1 in own lanes, 1 in other lanes), +6 / -0 lines | none yet |',
    );

    const part = await cli(world.leader, 'report', '--member', 'arjun', '--md');
    expect(part.stdout).toContain('# Arjun: my part of Demo');
    expect(part.stdout).toContain('## What I built\n- T-002 Navbar (in review)');
  });

  it('explains a member id that does not exist', async () => {
    const result = await runCli(world.leader, 'report', '--member', 'nobody');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      'Error: there\'s no member "nobody" (members: arjun, riya, shaurya).',
    );
  });
});

describe('report --hand-in', () => {
  it('dates each task from its start and done commits', async () => {
    const { report } = await loadSnapshot(await openRepo(world.leader), 'report');
    expect(report?.taskDates.map((dates) => dates.id)).toEqual(['T-001', 'T-002']);
    for (const dates of report?.taskDates ?? []) {
      expect(dates.startedAt).not.toBeNull();
      expect(Date.parse(dates.doneAt ?? '')).toBeGreaterThanOrEqual(
        Date.parse(dates.startedAt ?? ''),
      );
    }
    expect(Date.parse(report?.lastAt ?? '')).toBeGreaterThanOrEqual(
      Date.parse(report?.firstAt ?? ''),
    );
  });

  it('prints the report to hand in, as markdown', async () => {
    const { stdout } = await cli(world.leader, 'report', '--hand-in');
    expect(stdout).toContain('# Demo\n');
    expect(stdout).toContain('- **Team:** Arjun, Riya, Shaurya (leader)');
    // PROJECT.md is still what init wrote: the report says how to fill it.
    expect(stdout).toContain('_No description yet.');
    expect(stdout).toMatch(
      /- T-001 Login page \(finished \d+ \w{3} \d{4}, waiting to merge\): Email and password login\./,
    );
    expect(stdout).toContain('counts show activity, not effort or quality.');
    // The report's snapshot: no emails, even the unknown one.
    expect(stdout).not.toContain('@');
  });

  it('saves any report to a file as UTF-8 with LF, and replaces only files it made', async () => {
    const file = path.join(world.leader, 'hand-in.md');
    const notes = path.join(world.leader, 'notes.md');
    try {
      const saved = await cli(world.leader, 'report', '--hand-in', '--out', 'hand-in.md');
      expect(saved.stdout).toContain('Saved to hand-in.md (UTF-8).');
      const text = await readFile(file, 'utf8');
      expect(text.startsWith(`${REPORT_MARKER}\n\n# Demo\n`)).toBe(true);
      expect(text).not.toContain('\r');

      // Again: it made the file, so it may replace it (here with the who-built-what table).
      await cli(world.leader, 'report', '--out', 'hand-in.md');
      expect(await readFile(file, 'utf8')).toContain('# Demo: who built what');

      await writeFile(notes, 'my own notes\n');
      const refused = await runCli(world.leader, 'report', '--hand-in', '--out', 'notes.md');
      expect(refused.code).toBe(1);
      expect(refused.stderr).toContain(
        "Error: notes.md already exists and report didn't make it, so it wasn't replaced.",
      );
      expect(await readFile(notes, 'utf8')).toBe('my own notes\n');
    } finally {
      await rm(file, { force: true });
      await rm(notes, { force: true });
    }
  });

  it('takes one of --me, --member and --hand-in', async () => {
    const result = await runCli(world.leader, 'report', '--hand-in', '--me');
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Error: use only one of --me, --member and --hand-in.');
  });
});
