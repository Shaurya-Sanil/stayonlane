// `stayonlane ci`: what GitHub runs on every push (docs/SPEC.md section 18.6).
//
// On someone's branch it checks the work against the team's rules (lanes, the
// .team/ folder, a clean merge), builds it, and, once `done` has run, puts it
// on main by itself as one commit (section 22.4). On main it keeps TODO.md up
// to date. Nobody runs this by hand: the workflow file does.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { branchMember } from '../branches.js';
import { askOwnerFix, laneViolations, violationLines } from '../commit-check.js';
import { fetchRefs } from '../download.js';
import { git, gitValue, runProgram, type ProgramResult } from '../git.js';
import { mergeConflicts } from '../git-help.js';
import { ARCHIVE_DIR, TASKS_DIR, TEAM_FILE, TODO_FILE } from '../paths.js';
import { SHARED_FROM } from '../report.js';
import { atCommit, preload, remoteUrl, resolveRef, type Repo } from '../repo.js';
import { requirementsOf } from '../requirements.js';
import { runsTests } from '../size.js';
import { parseTask, type Task } from '../tasks.js';
import { buildCommit, fetchMain, pushCommit, type CommitShape } from '../team-commit.js';
import { displayName, loadTeam, type Member, type Settings, type Team } from '../team.js';
import { readMainTasks, todoFileText, todoGithubPath } from '../todo.js';
import { WORKFLOW_FILE } from '../workflow.js';
import { mainTarget } from './shared.js';

/** One check, as a line of the log and of the run's summary. */
export interface CiCheck {
  /** null: skipped. */
  ok: boolean | null;
  text: string;
  fix?: string;
}

export interface CiResult {
  checks: CiCheck[];
  /** The last line: what happened, or what happens next. */
  outcome: string;
  failed: boolean;
  /** What the build printed, for the log. */
  buildLog: string;
}

export interface CiOptions {
  /** The branch GitHub ran for (GITHUB_REF_NAME); the current branch if not given. */
  branch?: string;
  /** On GitHub, commits are made as GitHub's bot (the runner has no git identity). */
  onGithub: boolean;
  /** Runs npm; tests give their own. */
  npm?: (args: string[], cwd: string) => Promise<ProgramResult>;
}

/** How many times a merge is tried when main keeps moving. */
const MAX_PUSHES = 5;

const BOT: Record<string, string> = {
  GIT_AUTHOR_NAME: 'github-actions[bot]',
  GIT_AUTHOR_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
  GIT_COMMITTER_NAME: 'github-actions[bot]',
  GIT_COMMITTER_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
};

export async function runCi(repo: Repo, options: CiOptions): Promise<CiResult> {
  const settings = await readSettings(repo);
  if (settings === null) {
    return passed([], 'This repo has no stayonlane team: nothing to check.');
  }
  await fetchMain(repo, mainTarget(settings));
  const main = await mainCommit(repo, settings);
  const branch = options.branch ?? repo.branch;
  if (main === null) {
    return passed([], `There's no ${settings.mainBranch} branch yet: nothing to check.`);
  }
  // The team and its rules come from main, so a branch can't give itself a lane.
  const team = await loadTeam(atCommit(repo, main));
  const shape: CommitShape = options.onGithub ? { env: BOT } : {};
  if (branch === settings.mainBranch) {
    return refreshTodoOnMain(repo, team, main, shape);
  }
  const memberId = branchMember(branch);
  if (branch === null || memberId === null) {
    return passed(
      [],
      `Nothing to check on ${branch ?? 'this commit'}: stayonlane checks each person's own branch (lanes/<name>) and ${settings.mainBranch}.`,
    );
  }
  const member = team.members.find(({ id }) => id === memberId);
  if (member === undefined) {
    return failed(
      [
        {
          ok: false,
          text: `${branch} belongs to nobody: there's no team member "${memberId}".`,
          fix: `${settings.command} start <task>   (puts your work on your own branch)`,
        },
      ],
      'Not checked.',
    );
  }
  return checkBranch(repo, team, main, { member, branch }, options, shape);
}

// ---------------------------------------------------------------------------
// Someone's branch

interface Work {
  member: Member;
  branch: string;
}

async function checkBranch(
  repo: Repo,
  team: Team,
  main: string,
  work: Work,
  options: CiOptions,
  shape: CommitShape,
): Promise<CiResult> {
  const { settings } = team.config;
  const { member } = work;
  let finished = await finishedTasks(repo, main, member.id);
  if (finished.length === 0 && options.onGithub) {
    // A push right after a share: GitHub's own commit has since linked the
    // branch to main. Without it, work that's already on main looks new.
    const tip = `refs/remotes/${settings.remote}/${work.branch}`;
    await fetchRefs(repo, [settings.remote]);
    await git(repo.root, ['merge', '--ff-only', '--quiet', tip], { allowFailure: true });
    finished = await finishedTasks(repo, main, member.id);
  }

  const checks = await quickChecks(repo, team, main, member.id);
  const notShared = `${member.name}'s work isn't merged`;
  if (checks.some((check) => check.ok === false)) {
    return failed(checks, `${notShared}: fix what failed, commit and push.`);
  }
  const build = await buildProject(repo, settings, options);
  checks.push(...build.checks);
  if (build.checks.some((check) => check.ok === false)) {
    return failed(checks, `${notShared}: fix the build, commit and push.`, build.log);
  }
  if (finished.length === 0) {
    return passed(checks, 'Checked: all good. It merges when you run done.', build.log);
  }
  if (settings.merge === 'leader') {
    return passed(checks, 'Passed. A leader merges the pull request.', build.log);
  }
  const outcome = await shareOnMain(repo, team, main, work, finished, shape);
  return outcome.ok
    ? passed(checks, outcome.text, build.log)
    : failed(
        [...checks, { ok: false, text: outcome.text, fix: outcome.fix }],
        `${notShared}.`,
        build.log,
      );
}

/** The tasks this branch marks done that main doesn't have like that yet. */
async function finishedTasks(repo: Repo, main: string, memberId: string): Promise<Task[]> {
  const files = (await changedFiles(repo, main)).filter((file) =>
    file.startsWith(`${ARCHIVE_DIR}/`),
  );
  const head = atCommit(repo, 'HEAD');
  const tasks: Task[] = [];
  for (const file of files) {
    const text = await head.read(file);
    if (text === null || text === (await atCommit(repo, main).read(file))) {
      continue;
    }
    const task = parseTask(text, file);
    if (task.owner === memberId) {
      tasks.push(task);
    }
  }
  return tasks;
}

/**
 * The quick checks (SPEC 18.6 step 3), also run by `done` before it pushes:
 * the files are in the person's lanes, .team/ only has their own tasks
 * changed, and the branch merges into main cleanly.
 */
export async function quickChecks(
  repo: Repo,
  team: Team,
  main: string,
  memberId: string,
): Promise<CiCheck[]> {
  const { settings } = team.config;
  const mainRef = `${settings.remote}/${settings.mainBranch}`;
  const name = displayName(team, memberId);
  const files = await changedFiles(repo, main);
  const checks: CiCheck[] = [];

  const outside = laneViolations(team, memberId, files);
  const first = outside[0];
  checks.push(
    first === undefined
      ? { ok: true, text: `every file is in ${name}'s lanes, shared, or in no lane.` }
      : {
          ok: false,
          text: [
            `${name}'s branch changes files in someone else's lane:`,
            ...violationLines(team, outside),
          ].join('\n'),
          fix: `git checkout ${mainRef} -- ${outside.map((v) => v.file).join(' ')} && git commit -m "<task>: leave ${first.lane.id} to its owner"   (${askOwnerFix(settings.command, first.lane)})`,
        },
  );

  const notOurs: string[] = [];
  for (const file of files) {
    const team = file.startsWith('.team/') || file === TODO_FILE || file === WORKFLOW_FILE;
    if (team && (await taskOwner(repo, file)) !== memberId) {
      notOurs.push(file);
    }
  }
  checks.push(
    notOurs.length === 0
      ? { ok: true, text: `in .team/, only ${name}'s own tasks changed.` }
      : {
          ok: false,
          text: `${name}'s branch changes ${notOurs.join(', ')}, which only team changes do.`,
          fix: `git checkout ${mainRef} -- ${notOurs.join(' ')} && git commit -m "<task>: leave the team files alone"   (to change them: ${settings.command} request "<what>")`,
        },
  );

  const conflicts = await mergeConflicts(repo, main);
  checks.push(
    conflicts === null
      ? { ok: null, text: 'the merge check (this git is older than 2.38).' }
      : conflicts.length === 0
        ? { ok: true, text: `it merges into ${settings.mainBranch} cleanly.` }
        : {
            ok: false,
            text: `it would conflict with ${settings.mainBranch} in ${conflicts.join(', ')}.`,
            fix: `git merge ${mainRef}, fix those files, commit and push`,
          },
  );
  return checks;
}

/** Whose task this file is, on this branch (its open copy or its archived one); null for any other file. */
async function taskOwner(repo: Repo, file: string): Promise<string | null> {
  return (await taskOnBranch(repo, file))?.owner ?? null;
}

async function taskOnBranch(repo: Repo, file: string): Promise<Task | null> {
  const folder = path.posix.dirname(file);
  if (folder !== TASKS_DIR && folder !== ARCHIVE_DIR) {
    return null;
  }
  const head = atCommit(repo, 'HEAD');
  const name = path.posix.basename(file);
  const text =
    (await head.read(`${ARCHIVE_DIR}/${name}`)) ?? (await head.read(`${TASKS_DIR}/${name}`));
  return text === null ? null : parseTask(text, file);
}

/** The build (SPEC 18.6 step 4): npm ci and npm run build, and npm test for bigger projects. */
async function buildProject(
  repo: Repo,
  settings: Settings,
  options: CiOptions,
): Promise<{ checks: CiCheck[]; log: string }> {
  const packageFile = path.join(repo.root, 'package.json');
  const scripts = existsSync(packageFile) ? readScripts(packageFile) : null;
  if (scripts?.build === undefined) {
    return {
      checks: [{ ok: null, text: 'the build (no "build" script in package.json).' }],
      log: '',
    };
  }
  const npm = options.npm ?? runNpm;
  const install = existsSync(path.join(repo.root, 'package-lock.json')) ? ['ci'] : ['install'];
  const steps = [install, ['run', 'build']];
  // The npm default ("Error: no test specified") isn't a real test script.
  const realTests = scripts.test !== undefined && !scripts.test.includes('no test specified');
  if (runsTests(settings.size) && realTests) {
    steps.push(['test']);
  }
  const log: string[] = [];
  for (const args of steps) {
    const result = await npm(args, repo.root);
    log.push(`$ npm ${args.join(' ')}`, result.stdout.toString('utf8'), result.stderr);
    if (result.code !== 0) {
      return {
        checks: [
          {
            ok: false,
            text: `"npm ${args.join(' ')}" failed (its output is in the log above).`,
            fix: `run "npm ${args.join(' ')}" on your computer, fix what it says, commit and push`,
          },
        ],
        log: log.join('\n'),
      };
    }
  }
  const what = steps.map((args) => `npm ${args.join(' ')}`).join(', ');
  return { checks: [{ ok: true, text: `the build: ${what}.` }], log: log.join('\n') };
}

function readScripts(file: string): Record<string, string> | null {
  try {
    const json = JSON.parse(readFileSync(file, 'utf8')) as { scripts?: Record<string, string> };
    return json.scripts ?? null;
  } catch {
    return null;
  }
}

function runNpm(args: string[], cwd: string): Promise<ProgramResult> {
  // npm is a .cmd file on Windows, which only a shell can start. The arguments are ours.
  const windows = process.platform === 'win32';
  return runProgram(windows ? 'npm.cmd' : 'npm', args, { cwd, shell: windows });
}

/**
 * Puts the person's work on main as one commit in their name, with TODO.md
 * refreshed in it, and pushes. If main moved meanwhile, it starts again from
 * the new main, up to MAX_PUSHES times.
 */
async function shareOnMain(
  repo: Repo,
  team: Team,
  firstMain: string,
  work: Work,
  tasks: Task[],
  shape: CommitShape,
): Promise<{ ok: boolean; text: string; fix?: string }> {
  const { settings } = team.config;
  const url = await remoteUrl(repo, settings.remote);
  const head = await gitValue(repo.root, ['rev-parse', 'HEAD']);
  const env = { ...shape.env, ...(await authorOf(repo, head)) };
  let main = firstMain;
  for (let attempt = 1; attempt <= MAX_PUSHES; attempt++) {
    const tree = await mergedTree(repo, main, head);
    if (tree === null) {
      return {
        ok: false,
        text: `${settings.mainBranch} changed, and now it conflicts with ${work.member.name}'s work.`,
        fix: `git pull --no-rebase ${settings.remote} ${settings.mainBranch}, fix the conflicts, commit and push`,
      };
    }
    const todo = await todoFor(repo, team, tree, url);
    const commit = await buildCommit(repo, main, todo, shareMessage(tasks, head), {
      env,
      startTree: tree,
      parents: [main],
    });
    if (commit === null) {
      break;
    }
    const push = await pushCommit(repo, settings.remote, commit, settings.mainBranch);
    if (push.result === 'ok') {
      await linkToMain(repo, settings, work.branch, head, commit, shape);
      const ids = tasks.map(({ id }) => id).join(' and ');
      return { ok: true, text: `Put ${ids} on ${settings.mainBranch} as one commit.` };
    }
    if (push.result === 'offline' || (push.result === 'declined' && attempt === MAX_PUSHES)) {
      return {
        ok: false,
        text: `couldn't push it to ${settings.mainBranch} (${push.reason}).`,
        fix: 'check that the workflow has "permissions: contents: write", then run the job again',
      };
    }
    // Someone else's work got there first: start again from the new main.
    await fetchMain(repo, mainTarget(settings));
    main = (await mainCommit(repo, settings)) ?? main;
  }
  return {
    ok: false,
    text: `${settings.mainBranch} kept changing while merging (tried ${MAX_PUSHES} times).`,
    fix: 'run the job again on GitHub (Actions, then "Re-run jobs")',
  };
}

/** The commit is theirs, not the bot's: git (and GitHub's graphs) should say who built it. */
async function authorOf(repo: Repo, head: string): Promise<Record<string, string>> {
  const author = await gitValue(repo.root, ['log', '-1', '--format=%an%x00%ae', head]);
  const [name = '', email = ''] = author.split('\0');
  return { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email };
}

/**
 * "T-001: Home page", then how each requirement was met. The last line says
 * which commit on their branch it was made from, so the report can tell that
 * the work there is the same work (src/core/report.ts).
 */
function shareMessage(tasks: Task[], head: string): string {
  const ids = tasks.map(({ id }) => id).join(', ');
  const titles = tasks.map(({ title }) => title).join('; ');
  const answers = tasks
    .flatMap(({ body }) => requirementsOf(body))
    .flatMap(({ text, answer }) =>
      answer === null ? [] : [`- ${text}: ${answer.met ? '' : 'missing, '}${answer.text}`],
    );
  return [
    `${ids}: ${titles}`,
    '',
    ...(answers.length > 0 ? [...answers, ''] : []),
    `${SHARED_FROM} ${head}`,
  ].join('\n');
}

/**
 * Tells git that the branch and main have the same work now, with a merge
 * commit on the branch. Without it, git would see the one new commit on main
 * as someone else's changes to the same lines, and the next share would
 * conflict with this one. Whatever they pushed meanwhile stays on top. If it
 * fails, their work is on main all the same, so it's not an error.
 */
async function linkToMain(
  repo: Repo,
  settings: Settings,
  branch: string,
  shared: string,
  onMain: string,
  shape: CommitShape,
): Promise<void> {
  for (let attempt = 1; attempt <= MAX_PUSHES; attempt++) {
    await fetchRefs(repo, [settings.remote]);
    const tip = (await resolveRef(repo, `refs/remotes/${settings.remote}/${branch}`)) ?? shared;
    const tree =
      tip === shared
        ? await gitValue(repo.root, ['rev-parse', `${onMain}^{tree}`])
        : await mergedTree(repo, tip, onMain, shared);
    if (tree === null) {
      return; // Their newer work touches the same lines as a teammate's: they sort it out.
    }
    const commit = await buildCommit(repo, tip, new Map(), `Bring in ${settings.mainBranch}`, {
      ...shape,
      startTree: tree,
      parents: [tip, onMain],
    });
    if (commit === null) {
      return;
    }
    const push = await pushCommit(repo, settings.remote, commit, branch);
    if (push.result !== 'behind') {
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Main

/** On main: brings TODO.md up to date (a person merged a pull request, say). */
async function refreshTodoOnMain(
  repo: Repo,
  team: Team,
  firstMain: string,
  shape: CommitShape,
): Promise<CiResult> {
  const { settings } = team.config;
  const url = await remoteUrl(repo, settings.remote);
  let main = firstMain;
  for (let attempt = 1; attempt <= MAX_PUSHES; attempt++) {
    const changes = await todoFor(repo, await loadTeam(atCommit(repo, main)), main, url);
    if (changes.size === 0) {
      return passed([{ ok: true, text: 'TODO.md is up to date.' }], 'Nothing to do.');
    }
    const commit = await buildCommit(repo, main, changes, 'team: refresh TODO.md', shape);
    if (commit === null) {
      return passed([{ ok: true, text: 'TODO.md is up to date.' }], 'Nothing to do.');
    }
    const push = await pushCommit(repo, settings.remote, commit, settings.mainBranch);
    if (push.result === 'ok') {
      return passed(
        [{ ok: true, text: 'TODO.md is refreshed.' }],
        `Pushed "team: refresh TODO.md".`,
      );
    }
    if (push.result === 'offline') {
      return failed(
        [{ ok: false, text: `couldn't push TODO.md (${push.reason}).` }],
        'Not refreshed.',
      );
    }
    await fetchMain(repo, mainTarget(settings));
    main = (await mainCommit(repo, settings)) ?? main;
  }
  return failed(
    [{ ok: false, text: `${settings.mainBranch} kept changing while refreshing TODO.md.` }],
    'Not refreshed.',
  );
}

// ---------------------------------------------------------------------------
// Helpers

/** TODO.md as it should be in `tree` (a commit or a tree), as a change; empty if it already is. */
async function todoFor(
  repo: Repo,
  team: Team,
  tree: string,
  url: string | null,
): Promise<Map<string, string | null>> {
  const existing = await atCommit(repo, tree).read(TODO_FILE);
  const tasks = await readMainTasks(await preload(repo, tree, [TASKS_DIR, ARCHIVE_DIR]));
  const text = todoFileText(existing, { team, tasks, githubPath: todoGithubPath(url) });
  return text === existing ? new Map() : new Map([[TODO_FILE, text]]);
}

/** The team's settings from the files checked out, or null when there's no team. */
async function readSettings(repo: Repo): Promise<Settings | null> {
  const head = atCommit(repo, 'HEAD');
  if ((await head.read(TEAM_FILE)) === null) {
    return null;
  }
  return (await loadTeam(head)).config.settings;
}

/** Main as just fetched (the remote's), or the local one when there's no remote. */
async function mainCommit(repo: Repo, settings: Settings): Promise<string | null> {
  return (
    (await resolveRef(repo, `refs/remotes/${settings.remote}/${settings.mainBranch}`)) ??
    (await resolveRef(repo, `refs/heads/${settings.mainBranch}`))
  );
}

/** Files the branch changes since it left main (git diff main...HEAD). */
async function changedFiles(repo: Repo, main: string): Promise<string[]> {
  const { stdout } = await git(repo.root, ['diff', '--name-only', '-z', `${main}...HEAD`]);
  return stdout.split('\0').filter((file) => file !== '');
}

/** The tree of `ours` merged with `theirs`, or null if they conflict. `base`: what they have in common, if git can't know. */
async function mergedTree(
  repo: Repo,
  ours: string,
  theirs: string,
  base?: string,
): Promise<string | null> {
  const merge = await git(
    repo.root,
    [
      'merge-tree',
      '--write-tree',
      ...(base === undefined ? [] : [`--merge-base=${base}`]),
      '-z',
      ours,
      theirs,
    ],
    { allowFailure: true },
  );
  return merge.code === 0 ? (merge.stdout.split('\0')[0] ?? '').trim() : null;
}

function passed(checks: CiCheck[], outcome: string, buildLog = ''): CiResult {
  return { checks, outcome, failed: false, buildLog };
}

function failed(checks: CiCheck[], outcome: string, buildLog = ''): CiResult {
  return { checks, outcome, failed: true, buildLog };
}
