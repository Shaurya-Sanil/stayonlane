// The team simulation: three teammates, one shared remote, the real CLI.
// This is the test that proves collaboration actually works (docs/BRIEF.md
// section 10). It grows as each command is built. The steps run in order
// and share one "world", like a real team's day.

import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BUDGETS } from '../src/core/budgets.js';
import { blockBody } from '../src/core/markers.js';
import { estimateTokens } from '../src/core/text.js';
import { gitIn, runCli, setIdentity, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

const execFileAsync = promisify(execFile);
let world: World;

beforeAll(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await world.cleanup();
});

/** Runs the CLI and fails the test with the CLI's own error output if it fails. */
async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

/** git commit, returning what the commit hook said (it writes to stderr). */
async function commitIn(clone: string, message: string): Promise<{ code: number; stderr: string }> {
  try {
    const { stderr } = await execFileAsync('git', ['commit', '-q', '-m', message], { cwd: clone });
    return { code: 0, stderr };
  } catch (error) {
    const failed = error as { code?: number; stderr?: string };
    return { code: failed.code ?? -1, stderr: failed.stderr ?? '' };
  }
}

describe('team simulation', () => {
  it('the leader sets up the team with init', async () => {
    const result = await cli(
      world.leader,
      'init',
      '--yes',
      '--project',
      'Campus Eats',
      '--member',
      'shaurya',
      '--name',
      'Shaurya',
      '--agents',
      'claude',
    );
    expect(result.stdout).toContain('Shared with the team');

    expect(await gitIn(world.remote, 'show', 'main:.team/team.yml')).toContain(
      'project: Campus Eats',
    );
    const agents = await gitIn(world.remote, 'show', 'main:AGENTS.md');
    expect(estimateTokens(blockBody(agents, 'html') ?? '')).toBeLessThanOrEqual(
      DEFAULT_BUDGETS.agentsBlock,
    );
    expect(await gitIn(world.remote, 'show', 'main:CLAUDE.md')).toContain('@AGENTS.md');
  });

  it('refuses to set up twice', async () => {
    const result = await runCli(world.leader, 'init', '--yes');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('already uses stayonlane');
  });

  it('the leader adds teammates, lanes and tasks', async () => {
    const L = world.leader;
    await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
    await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
    await cli(
      L,
      'lane',
      'add',
      'auth',
      '--paths',
      'src/auth/**',
      '--owner',
      'riya',
      '--notes',
      'Use the useAuth() hook for all session access.',
    );
    await cli(L, 'lane', 'add', 'ui', '--paths', 'src/ui/**', '--owner', 'arjun');
    const login = await cli(
      L,
      'task',
      'new',
      'Login page',
      '--lane',
      'auth',
      '--owner',
      'riya',
      '--goal',
      'Email + password login form.',
    );
    expect(login.stdout).toContain('Created T-001: .team/tasks/T-001-login-page.md');
    await cli(
      L,
      'task',
      'new',
      'Navbar',
      '--lane',
      'ui',
      '--owner',
      'arjun',
      '--goal',
      'Top navigation bar.',
    );
    await cli(L, 'task', 'new', 'Footer', '--lane', 'ui');
    const assign = await cli(L, 'assign', 'T-003', 'riya');
    expect(assign.stderr).toContain("riya doesn't own lane ui");

    expect(await gitIn(world.remote, 'show', 'main:src/auth/AGENTS.md')).toContain(
      'Lane: auth (owner: Riya). Use the useAuth() hook for all session access.',
    );
    expect(await gitIn(world.remote, 'show', 'main:.team/tasks/T-003-footer.md')).toContain(
      'owner: riya',
    );
    // The leader's working copy stays clean: every change was committed and pushed.
    expect(await gitIn(L, 'status', '--porcelain')).toBe('');
  });

  it('explains mistakes with a fix', async () => {
    const wrongLane = await runCli(world.leader, 'task', 'new', 'X', '--lane', 'nope');
    expect(wrongLane.code).toBe(1);
    expect(wrongLane.stderr).toContain(`Error: there's no lane called "nope".`);
    expect(wrongLane.stderr).toContain('Fix: use one of: auth, ui');

    const unknownFlag = await runCli(world.leader, 'task', 'new', 'X', '--lame', 'ui');
    expect(unknownFlag.code).toBe(2);
  });

  it('teammates join from clones made before init, both at once', async () => {
    // Riya and Arjun cloned the repo before the leader ran init, so their
    // copies have no .team/ at all. join downloads the latest main itself.
    // Running both at once makes them race to push; the loser retries.
    const [riya, arjun] = await Promise.all([
      cli(world.riya, 'join', 'riya'),
      cli(world.arjun, 'join', 'arjun'),
    ]);

    expect(riya.stdout).toContain(
      'Welcome, Riya! Your git email (riya@example.com) is now linked to riya.',
    );
    expect(riya.stdout).toContain('Your lanes: auth (src/auth/**)');
    expect(riya.stdout).toContain('T-001  Login page  [todo]');
    expect(riya.stdout).toContain('T-003  Footer  [todo]');
    expect(riya.stdout).toContain('Next: npx stayonlane start T-001');
    expect(arjun.stdout).toContain('Next: npx stayonlane start T-002');
    // No warnings: join also brought their files on disk up to date.
    expect(riya.stderr).toBe('');
    expect(arjun.stderr).toBe('');

    // Each join changed only that person's own file, so both landed on main.
    expect(await gitIn(world.remote, 'show', 'main:.team/members/riya.yml')).toContain(
      'emails: [riya@example.com]',
    );
    expect(await gitIn(world.remote, 'show', 'main:.team/members/arjun.yml')).toContain(
      'emails: [arjun@example.com]',
    );
  });

  it('running join again changes nothing', async () => {
    const before = await gitIn(world.remote, 'rev-parse', 'main');
    const again = await cli(world.riya, 'join');
    expect(again.stdout).toContain("You're already linked as riya (Riya). Nothing to change.");
    expect(again.stdout).toContain('Next: npx stayonlane start T-001');
    expect(await gitIn(world.remote, 'rev-parse', 'main')).toBe(before);

    const wrongPerson = await runCli(world.riya, 'join', 'arjun');
    expect(wrongPerson.code).toBe(1);
    expect(wrongPerson.stderr).toContain('is already linked to riya');
  });

  it('someone the leader forgot can add themselves with join --new', async () => {
    const meera = path.join(world.dir, 'meera');
    await gitIn(world.dir, 'clone', '-q', world.remote, meera);
    await setIdentity(meera, { name: 'Meera Iyer', email: 'Meera@Example.com' });

    // No id and nobody at the keyboard to ask: explain what to run instead.
    const noId = await runCli(meera, 'join');
    expect(noId.code).toBe(2);
    expect(noId.stderr).toContain('Error: which team member are you?');
    expect(noId.stderr).toContain('Fix: npx stayonlane join --new --name "Your Name"');

    const joined = await cli(meera, 'join', '--new', '--name', 'Meera Iyer');
    expect(joined.stdout).toContain("Welcome, Meera Iyer! You're on the team as meera-iyer.");
    expect(joined.stdout).toContain('Your lanes: none yet. Ask Shaurya to add you to one.');
    expect(await gitIn(world.remote, 'show', 'main:.team/members/meera-iyer.yml')).toBe(
      'name: Meera Iyer\nrole: member\nemails: [meera@example.com]',
    );
  });

  it("teammates can't do the leader's jobs", async () => {
    const result = await runCli(world.riya, 'task', 'new', 'Sneaky task', '--lane', 'auth');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('Error: only team leaders can add tasks.');
    expect(result.stderr).toContain('Fix: ask Shaurya to do it');
  });

  it('teammates get the setup with a normal git pull, and generated files match everywhere', async () => {
    for (const clone of [world.riya, world.arjun]) {
      await gitIn(clone, 'pull', '-q');
    }
    for (const clone of [world.leader, world.riya, world.arjun]) {
      await cli(clone, 'generate', '--check');
    }
  });

  it('teammates claim tasks with start, on task branches', async () => {
    const riya = await cli(world.riya, 'start', 'T-001');
    expect(riya.stdout).toContain('Started T-001 Login page on branch lanes/T-001-login-page.');
    expect(riya.stdout).toContain(
      'Your teammates can see your claim (pushed lanes/T-001-login-page).',
    );
    expect(riya.stdout).toContain('(your files: src/auth/**)');
    expect(await gitIn(world.riya, 'branch', '--show-current')).toBe('lanes/T-001-login-page');

    // The claim is a commit of only the task file, on the task branch. Main is untouched.
    const claimed = 'lanes/T-001-login-page:.team/tasks/T-001-login-page.md';
    expect(await gitIn(world.remote, 'show', claimed)).toContain('status: in-progress');
    expect(await gitIn(world.remote, 'show', 'main:.team/tasks/T-001-login-page.md')).toContain(
      'status: todo',
    );
    expect(
      await gitIn(world.remote, 'log', '-1', '--format=%s %an', 'lanes/T-001-login-page'),
    ).toBe('T-001: start Riya');

    // Arjun types the id loosely, and on his autocrlf=true clone nothing is left uncommitted.
    const arjun = await cli(world.arjun, 'start', '2');
    expect(arjun.stdout).toContain('Started T-002 Navbar on branch lanes/T-002-navbar.');
    expect(await gitIn(world.arjun, 'status', '--porcelain')).toBe('');
  });

  it("start won't take someone else's task", async () => {
    // start fetches first, so Arjun sees Riya's claim even though he never pulled her branch.
    const claimed = await runCli(world.arjun, 'start', 'T-001');
    expect(claimed.code).toBe(1);
    expect(claimed.stderr).toContain('Error: T-001 is in progress by Riya.');
    expect(claimed.stderr).toContain('ask your leader to assign it to you');

    const assigned = await runCli(world.arjun, 'start', 'T-003');
    expect(assigned.code).toBe(1);
    expect(assigned.stderr).toContain('Error: T-003 is assigned to Riya.');
    // Arjun is still on his own branch.
    expect(await gitIn(world.arjun, 'branch', '--show-current')).toBe('lanes/T-002-navbar');
  });

  it('running start again just switches back to the branch', async () => {
    await gitIn(world.riya, 'switch', '-q', 'main');
    const again = await cli(world.riya, 'start', 'T-001');
    expect(again.stdout).toContain(
      'T-001 Login page is already yours. Switched to lanes/T-001-login-page.',
    );
    expect(await gitIn(world.riya, 'branch', '--show-current')).toBe('lanes/T-001-login-page');
    // No second claim commit.
    expect(await gitIn(world.riya, 'log', '-1', '--format=%s')).toBe('T-001: start');
  });

  it('brief gives each person their own context, within budget', async () => {
    const riya = await cli(world.riya, 'brief');
    expect(riya.stdout).toContain(
      'You: Riya (riya) | lanes: auth | branch: lanes/T-001-login-page',
    );
    expect(riya.stdout).toContain('Task T-001 Login page [in-progress]');
    expect(riya.stdout).toContain('  Goal: Email + password login form.');
    expect(riya.stdout).toContain('Lane notes: src/auth/AGENTS.md');
    // Riya's last start fetched, so she sees Arjun's claim.
    expect(riya.stdout).toContain('Teammates (as of last fetch: just now;');
    expect(riya.stdout).toContain('Arjun T-002 Navbar [in-progress]');
    expect(estimateTokens(riya.stdout)).toBeLessThanOrEqual(DEFAULT_BUDGETS.brief);

    const arjun = JSON.parse((await cli(world.arjun, 'brief', '--json')).stdout) as {
      current: { id: string } | null;
      teammates: { name: string; task: { id: string } }[];
    };
    expect(arjun.current?.id).toBe('T-002');
    expect(arjun.teammates.map((mate) => `${mate.name} ${mate.task.id}`)).toEqual(['Riya T-001']);
  });

  it('status shows the board, as fresh as the last fetch', async () => {
    // The leader hasn't fetched since the teammates started, and status says how old its data is.
    const before = await cli(world.leader, 'status');
    expect(before.stdout).toContain('In progress: none');

    await gitIn(world.leader, 'fetch', '-q');
    const after = await cli(world.leader, 'status');
    expect(after.stdout).toContain('Campus Eats (as of last fetch: just now;');
    expect(after.stdout).toMatch(
      /In progress \(2\)\n {2}T-001 +Login page +auth +riya +last commit .*\n {2}T-002 +Navbar/,
    );
    expect(after.stdout).toMatch(/To do \(1\)\n {2}T-003 +Footer +ui +riya/);
    // Who's doing what, from the commit times of their branches (SPEC section 14.1).
    expect(after.stdout).toMatch(
      / {2}T-001 +Login page +auth +riya +last commit (just now|\dm ago)/,
    );
    expect(after.stdout).toMatch(/People\n(.*\n)* {2}Riya +auth +T-001 in progress, last commit /);
    expect(after.stdout).toContain('Progress: 0 of 3 tasks done');

    const json = JSON.parse((await cli(world.leader, 'status', '--json')).stdout) as {
      progress: { done: number; total: number };
      tasks: { id: string; lastCommitAt: string | null; quiet: boolean }[];
      people: { id: string; working: { id: string }[] }[];
    };
    expect(json.progress).toMatchObject({ done: 0, total: 3 });
    const login = json.tasks.find((task) => task.id === 'T-001');
    expect(Date.parse(login?.lastCommitAt ?? '')).toBeGreaterThan(Date.now() - 600_000);
    expect(login?.quiet).toBe(false);
    expect(json.people.find((person) => person.id === 'riya')?.working).toMatchObject([
      { id: 'T-001' },
    ]);
  });

  it('teammates build in their lanes, and done insists everything is committed', async () => {
    await writeRepoFile(world.riya, 'src/auth/Login.tsx', 'export const Login = () => null;\n');
    await writeRepoFile(world.arjun, 'src/ui/Navbar.tsx', 'export const Navbar = () => null;\n');

    const early = await runCli(world.riya, 'done');
    expect(early.code).toBe(1);
    expect(early.stderr).toContain(
      "Error: you have changes that aren't committed: src/auth/Login.tsx.",
    );
    expect(early.stderr).toContain('Fix: git add -A && git commit -m "T-001: <what you did>"');

    await gitIn(world.riya, 'add', '-A');
    await gitIn(world.riya, 'commit', '-q', '-m', 'T-001: login form');
    await gitIn(world.arjun, 'add', '-A');
    await gitIn(world.arjun, 'commit', '-q', '-m', 'T-002: navbar');
  });

  it('done archives the task on its branch and points to the pull request', async () => {
    const riya = await cli(world.riya, 'done');
    expect(riya.stdout).toContain('Marked T-001 Login page as done (moved to .team/archive/).');
    expect(riya.stdout).toContain('Pushed lanes/T-001-login-page.');
    // The test remote isn't GitHub, so there's no link: just the instruction.
    expect(riya.stdout).toContain(
      'Next: open a pull request from lanes/T-001-login-page into main.',
    );
    expect(riya.stderr).toBe('');

    const branchFiles = await gitIn(
      world.remote,
      'ls-tree',
      '-r',
      '--name-only',
      'lanes/T-001-login-page',
      '.team/',
    );
    expect(branchFiles).toContain('.team/archive/T-001-login-page.md');
    expect(branchFiles).not.toContain('.team/tasks/T-001-login-page.md');

    // Running it again is safe: nothing new to commit.
    const again = await cli(world.riya, 'done');
    expect(again.stdout).toContain('T-001 Login page was already marked done on this branch.');

    await cli(world.arjun, 'done', 'T-002', '--no-pr');
  });

  it('the leader syncs, sees both in review, and merges the pull requests', async () => {
    const sync = await cli(world.leader, 'sync');
    expect(sync.stdout).toContain('What changed:');
    expect(sync.stdout).toContain('T-001 Login page is in review (Riya)');
    expect(sync.stdout).toContain('T-002 Navbar is in review (Arjun)');
    expect((await cli(world.leader, 'status')).stdout).toContain('In review (2)');

    // What GitHub's "Merge pull request" button does: a merge commit on main.
    for (const branch of ['lanes/T-001-login-page', 'lanes/T-002-navbar']) {
      await gitIn(
        world.leader,
        'merge',
        '--no-ff',
        '-q',
        '-m',
        `Merge ${branch}`,
        `origin/${branch}`,
      );
    }
    await gitIn(world.leader, 'push', '-q', 'origin', 'main');
  });

  it('everyone syncs and sees the same board, with no conflicts anywhere', async () => {
    const riya = await cli(world.riya, 'sync');
    expect(riya.stdout).toMatch(/Updated your main \(\d+ commits from your team\)\./);
    expect(riya.stdout).toContain('T-001 Login page is done (Riya)');
    expect(riya.stdout).toContain('T-002 Navbar is done (Arjun)');
    await cli(world.arjun, 'sync');
    await cli(world.leader, 'sync');

    const boards: string[] = [];
    for (const clone of [world.leader, world.riya, world.arjun]) {
      // No merge conflicts in any clone, and nothing left uncommitted.
      expect(await gitIn(clone, 'ls-files', '--unmerged')).toBe('');
      expect(await gitIn(clone, 'status', '--porcelain')).toBe('');
      const board = JSON.parse((await cli(clone, 'status', '--all', '--json')).stdout) as {
        tasks: { id: string; state: string; owner: string | null }[];
      };
      boards.push(JSON.stringify(board.tasks.map(({ id, state, owner }) => [id, state, owner])));
    }
    expect(boards[0]).toBe(
      JSON.stringify([
        ['T-001', 'done', 'riya'],
        ['T-002', 'done', 'arjun'],
        ['T-003', 'todo', 'riya'],
      ]),
    );
    expect(new Set(boards).size).toBe(1);
  });

  it("brief points everyone to what's next, with what changed at the last sync", async () => {
    const riya = await cli(world.riya, 'brief');
    expect(riya.stdout).toContain('Your tasks: T-003 Footer [todo]');
    expect(riya.stdout).toContain(
      'News from your team: T-001 Login page is done (Riya); T-002 Navbar is done (Arjun)',
    );
    expect(riya.stdout).toContain('Next: npx stayonlane start T-003');
    expect(estimateTokens(riya.stdout)).toBeLessThanOrEqual(DEFAULT_BUDGETS.brief);

    for (const clone of [world.leader, world.riya, world.arjun]) {
      await cli(clone, 'generate', '--check');
    }
  });

  it('later, the leader plans more work with their AI, and the plan only adds', async () => {
    // The leader's AI fills in the plan (here the test plays the AI).
    await writeRepoFile(
      world.leader,
      '.team/plan.yml',
      [
        'version: 1',
        'idea: A profile page for signed-in users.',
        'members:',
        '  - { id: arjun, name: Arjun, work: frontend }',
        'lanes:',
        '  - { id: profile, owners: [arjun], paths: [src/profile/**] }',
        'tasks:',
        '  - ref: profile-page',
        '    title: Profile page',
        '    lane: profile',
        '    owner: arjun',
        "    goal: Shows the signed-in user's name and email.",
        '    acceptance: [Uses the useAuth() hook]',
        '    depends_on: [T-001]',
        '',
      ].join('\n'),
    );
    // New ids carry on after every task the team has had.
    const check = await cli(world.leader, 'plan', 'check');
    expect(check.stdout).toContain('  T-004   Profile page   profile   arjun   after T-001');
    await cli(world.leader, 'plan', 'apply', '--yes');

    // A teammate gets it with a normal sync.
    await cli(world.arjun, 'sync');
    const arjun = await cli(world.arjun, 'brief');
    expect(arjun.stdout).toContain('T-004 Profile page [todo]');
    for (const clone of [world.leader, world.arjun]) {
      await cli(clone, 'generate', '--check');
    }
  });

  it("Arjun's AI strays into Riya's lane: the commit hook warns him, and done says it again", async () => {
    await cli(world.arjun, 'start', 'T-004');
    await writeRepoFile(
      world.arjun,
      'src/profile/Profile.tsx',
      'export const Profile = () => null;\n',
    );
    // His AI "helpfully" changes the login form too.
    await writeRepoFile(world.arjun, 'src/auth/Login.tsx', 'export const Login = () => "new";\n');
    await gitIn(world.arjun, 'add', '-A');

    // join installed the hook, so the warning comes at the commit, to him or his AI.
    const commit = await commitIn(world.arjun, 'T-004: profile page');
    expect(commit.code).toBe(0);
    expect(commit.stderr).toContain(
      "Warning: this commit changes files in someone else's lane:\n" +
        '  src/auth/Login.tsx (lane auth, owner Riya)',
    );

    const done = await cli(world.arjun, 'done', '--no-pr');
    expect(done.stderr).toContain('Say so in the pull request, so Riya can review those files.');
  });

  it('Riya proposes an idea, and the leader makes it a task with her name on it', async () => {
    const idea = await cli(
      world.riya,
      'request',
      'Remember me checkbox',
      '--details',
      'Keep people signed in for 30 days.',
    );
    expect(idea.stdout).toContain(
      'Asked Shaurya: "Remember me checkbox" (riya-remember-me-checkbox)',
    );

    await cli(world.leader, 'sync');
    expect((await cli(world.leader, 'brief')).stdout).toContain(
      '- Riya asks: "Remember me checkbox" ("Keep people signed in for 30 days.")',
    );
    expect((await cli(world.leader, 'inbox')).stdout).toContain('Remember me checkbox');
    const accept = await cli(world.leader, 'inbox', 'accept', 'riya-remember');
    expect(accept.stdout).toContain("Accepted riya-remember-me-checkbox: it's now T-005");
    expect(accept.stdout).toContain("Riya builds it; it was Riya's idea.");

    await cli(world.riya, 'sync');
    expect((await cli(world.riya, 'brief')).stdout).toContain('T-005 Remember me checkbox [todo]');
  });

  it('the report credits each person, and shows Riya the commit in her lane', async () => {
    await cli(world.leader, 'sync');
    const report = await cli(world.leader, 'report');
    expect(report.stdout).toContain(
      'Riya (riya), lanes: auth\n  Tasks: 1 done, 2 to do\n  Commits: 1 (1 in own lanes)',
    );
    expect(report.stdout).toContain('  Ideas: 1 became a task');
    expect(report.stdout).toContain(
      'Arjun (arjun), lanes: ui, profile\n  Tasks: 1 done, 1 in review',
    );
    expect(report.stdout).toMatch(
      /[0-9a-f]{7} {2}arjun {2}src\/auth\/Login\.tsx {2}\(lane auth, owner Riya\)/,
    );

    const part = await cli(world.riya, 'report', '--me');
    expect(part.stdout).toContain('What you built\n  T-001 Login page');
    expect(part.stdout).toContain(
      'Your ideas that became tasks\n  T-005 Remember me checkbox (todo)',
    );
  });
});
