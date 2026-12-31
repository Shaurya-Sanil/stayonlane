// `stayonlane ci`: what GitHub runs on every push (docs/SPEC.md section 18.6).
//
// On a task branch it checks the work against the team's rules (lanes, the
// .team/ folder, a clean merge), builds it, and, once `done` has run, merges
// it into main by itself. On main it keeps TODO.md up to date. Nobody runs
// this by hand: the workflow file does.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { askOwnerFix, laneViolations, violationLines } from '../commit-check.js';
import { git, gitValue, runProgram, type ProgramResult } from '../git.js';
import { isTaskBranch } from '../git-help.js';
import { ARCHIVE_DIR, TASKS_DIR, TEAM_FILE, TODO_FILE } from '../paths.js';
import { atCommit, preload, remoteUrl, resolveRef, type Repo } from '../repo.js';
import { runsTests } from '../size.js';
import { parseTask, type Task } from '../tasks.js';
import { buildCommit, fetchMain, pushCommit, type CommitShape } from '../team-commit.js';
import { displayName, loadTeam, type Settings, type Team } from '../team.js';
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
  if (!isTaskBranch(branch)) {
    return passed(
      [],
      `Nothing to check on ${branch ?? 'this commit'}: stayonlane checks task branches and ${settings.mainBranch}.`,
    );
  }
  return checkTaskBranch(repo, team, main, branch, options, shape);
}

// ---------------------------------------------------------------------------
// A task branch

async function checkTaskBranch(
  repo: Repo,
  team: Team,
  main: string,
  branch: string,
  options: CiOptions,
  shape: CommitShape,
): Promise<CiResult> {
  const { settings } = team.config;
  const fileName = `${branch.slice('lanes/'.length)}.md`;
  const head = atCommit(repo, 'HEAD');
  const open = await head.read(`${TASKS_DIR}/${fileName}`);
  const archived = await head.read(`${ARCHIVE_DIR}/${fileName}`);
  if (open === null && archived === null) {
    return failed(
      [
        {
          ok: false,
          text: `${branch} has no task file (${TASKS_DIR}/${fileName}).`,
          fix: `${settings.command} start <task>   (makes the branch and its task file)`,
        },
      ],
      'Not checked.',
    );
  }
  const task = parseTask(open ?? archived ?? '', `${TASKS_DIR}/${fileName}`);
  const finished = archived !== null;

  const checks = await quickChecks(repo, team, main, task, fileName);
  if (checks.some((check) => check.ok === false)) {
    return failed(checks, `${task.id} isn't merged: fix what failed, commit and push.`);
  }

  const build = await buildProject(repo, settings, options);
  checks.push(...build.checks);
  if (build.checks.some((check) => check.ok === false)) {
    return failed(checks, `${task.id} isn't merged: fix the build, commit and push.`, build.log);
  }
  if (!finished) {
    return passed(checks, 'Checked: all good. It merges when you run done.', build.log);
  }
  if (settings.merge === 'leader') {
    return passed(checks, 'Passed. A leader merges the pull request.', build.log);
  }
  const outcome = await mergeIntoMain(repo, team, main, task, shape);
  return outcome.ok
    ? passed(checks, outcome.text, build.log)
    : failed(
        [...checks, { ok: false, text: outcome.text, fix: outcome.fix }],
        `${task.id} isn't merged.`,
        build.log,
      );
}

/**
 * The quick checks (SPEC 18.6 step 3), also run by `done` before it pushes:
 * the files are in the owner's lanes, .team/ only has this task's file
 * changed, and the branch merges into main cleanly.
 */
export async function quickChecks(
  repo: Repo,
  team: Team,
  main: string,
  task: Task,
  fileName: string,
): Promise<CiCheck[]> {
  const { settings } = team.config;
  const mainRef = `${settings.remote}/${settings.mainBranch}`;
  const files = await changedFiles(repo, main);
  const checks: CiCheck[] = [];

  if (task.owner === undefined) {
    checks.push({
      ok: false,
      text: `${task.id} has no owner.`,
      fix: `${settings.command} start ${task.id}`,
    });
  } else {
    const outside = laneViolations(team, task.owner, files);
    const first = outside[0];
    checks.push(
      first === undefined
        ? {
            ok: true,
            text: `every file is in ${displayName(team, task.owner)}'s lanes, shared, or in no lane.`,
          }
        : {
            ok: false,
            text: [
              `${task.id} changes files in someone else's lane:`,
              ...violationLines(team, outside),
            ].join('\n'),
            fix: `git checkout ${mainRef} -- ${outside.map((v) => v.file).join(' ')} && git commit -m "${task.id}: leave ${first.lane.id} to its owner"   (${askOwnerFix(settings.command, first.lane)})`,
          },
    );
  }

  const own = new Set([`${TASKS_DIR}/${fileName}`, `${ARCHIVE_DIR}/${fileName}`]);
  const notOurs = files.filter(
    (file) =>
      (file.startsWith('.team/') && !own.has(file)) || file === TODO_FILE || file === WORKFLOW_FILE,
  );
  checks.push(
    notOurs.length === 0
      ? { ok: true, text: `in .team/, only ${task.id}'s own task file changed.` }
      : {
          ok: false,
          text: `${task.id} changes ${notOurs.join(', ')}, which only team changes do.`,
          fix: `git checkout ${mainRef} -- ${notOurs.join(' ')} && git commit -m "${task.id}: leave the team files alone"   (to change them: ${settings.command} propose "<what>")`,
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
            fix: `git pull ${settings.remote} ${settings.mainBranch}, fix those files, commit and push`,
          },
  );
  return checks;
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
 * Merges the task branch into main with --no-ff, with TODO.md refreshed in the
 * same commit, and pushes. If main moved meanwhile, it starts again from the
 * new main, up to MAX_PUSHES times.
 */
async function mergeIntoMain(
  repo: Repo,
  team: Team,
  firstMain: string,
  task: Task,
  shape: CommitShape,
): Promise<{ ok: boolean; text: string; fix?: string }> {
  const { settings } = team.config;
  const url = await remoteUrl(repo, settings.remote);
  const head = await gitValue(repo.root, ['rev-parse', 'HEAD']);
  let main = firstMain;
  for (let attempt = 1; attempt <= MAX_PUSHES; attempt++) {
    const tree = await mergedTree(repo, main);
    if (tree === null) {
      return {
        ok: false,
        text: `${settings.mainBranch} changed, and now it conflicts with ${task.id}.`,
        fix: `git pull ${settings.remote} ${settings.mainBranch}, fix the conflicts, commit and push`,
      };
    }
    const todo = await todoFor(repo, team, tree, url);
    const commit = await buildCommit(repo, main, todo, `Merge ${task.id}: ${task.title}`, {
      ...shape,
      startTree: tree,
      parents: [main, head],
    });
    if (commit === null) {
      break;
    }
    const push = await pushCommit(repo, settings.remote, commit, settings.mainBranch);
    if (push.result === 'ok') {
      return { ok: true, text: `Merged ${task.id} into ${settings.mainBranch}.` };
    }
    if (push.result === 'offline' || (push.result === 'declined' && attempt === MAX_PUSHES)) {
      return {
        ok: false,
        text: `couldn't push the merge to ${settings.mainBranch} (${push.reason}).`,
        fix: 'check that the workflow has "permissions: contents: write", then run the job again',
      };
    }
    // Someone else's merge got there first: start again from the new main.
    await fetchMain(repo, mainTarget(settings));
    main = (await mainCommit(repo, settings)) ?? main;
  }
  return {
    ok: false,
    text: `${settings.mainBranch} kept changing while merging (tried ${MAX_PUSHES} times).`,
    fix: 'run the job again on GitHub (Actions, then "Re-run jobs")',
  };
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

/** Files that would conflict when merging HEAD into main; null when git can't tell. */
async function mergeConflicts(repo: Repo, main: string): Promise<string[] | null> {
  const merge = await git(
    repo.root,
    ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', main, 'HEAD'],
    { allowFailure: true },
  );
  if (merge.code === 0) {
    return [];
  }
  if (merge.code === 1) {
    const [, ...files] = merge.stdout.split('\0');
    return files.filter((file) => file !== '');
  }
  return null;
}

/** The tree of main merged with HEAD, or null if they conflict. */
async function mergedTree(repo: Repo, main: string): Promise<string | null> {
  const merge = await git(repo.root, ['merge-tree', '--write-tree', '-z', main, 'HEAD'], {
    allowFailure: true,
  });
  return merge.code === 0 ? (merge.stdout.split('\0')[0] ?? '').trim() : null;
}

function passed(checks: CiCheck[], outcome: string, buildLog = ''): CiResult {
  return { checks, outcome, failed: false, buildLog };
}

function failed(checks: CiCheck[], outcome: string, buildLog = ''): CiResult {
  return { checks, outcome, failed: true, buildLog };
}
