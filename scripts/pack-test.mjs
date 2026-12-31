// The package as people get it from npm: packs the tarball, installs it into
// a throwaway folder (never your real global npm), and runs a real two-person
// flow with the installed command: init, join, start, done, sync, status,
// report, a prototype round, site and ui. CI runs it on Linux and Windows,
// so a package that's missing a file can't reach npm.
//
// Usage: npm run build && node scripts/pack-test.mjs

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';

const isWindows = process.platform === 'win32';
const root = path.resolve(import.meta.dirname, '..');
const dir = mkdtempSync(path.join(os.tmpdir(), 'stayonlane pack-'));
const prefix = path.join(dir, 'prefix');
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
// Like npm run bench: your own git settings (commit signing, hooks...) stay out of it.
const emptyConfig = path.join(dir, 'empty.gitconfig');
writeFileSync(emptyConfig, '');
// Started by npm (npm run, or prepublishOnly before npm publish), this script
// gets npm's settings as npm_config_* variables, and the npm it runs would
// inherit them: under `npm publish --dry-run`, `npm pack` would write nothing.
// So it starts from npm's normal settings instead.
const outsideNpm = Object.entries(process.env).filter(([key]) => !/^npm_config_/i.test(key));
const env = {
  ...Object.fromEntries(outsideNpm),
  GIT_CONFIG_GLOBAL: emptyConfig,
  GIT_CONFIG_NOSYSTEM: '1',
  // Never open a browser or leave a board running from this check.
  STAYONLANE_BROWSER: 'off',
};

const say = (line) => process.stdout.write(`${line}\n`);

/** Runs a program (no shell) and returns its output; fails loudly with it. */
function run(cwd, program, args) {
  const result = spawnSync(program, args, { cwd, env, encoding: 'utf8', shell: false });
  if (result.status !== 0) {
    throw new Error(
      `${program} ${args.join(' ')} failed (${result.status}) in ${cwd}\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result.stdout;
}

/**
 * Runs a .cmd file, like npm on Windows. Node only starts those through a
 * shell, so this writes the command line itself.
 */
function runCmd(cwd, file, args) {
  if (!isWindows) {
    return spawnSync(file, args, { cwd, env, encoding: 'utf8' });
  }
  const line = [file, ...args].map(quoteIfNeeded).join(' ');
  return spawnSync(line, { cwd, env, encoding: 'utf8', shell: true });
}

/**
 * Quotes only the parts that need it. A bare name like npm.cmd must stay
 * unquoted: cmd starts a quoted bare name with the wrong idea of its own
 * folder (the current one), and the npm that ships with Node then can't
 * find its own files. Full paths are fine either way.
 */
function quoteIfNeeded(part) {
  return /[\s"&|<>^()%!]/.test(part) ? `"${part}"` : part;
}

function npm(cwd, args) {
  const result = runCmd(cwd, isWindows ? 'npm.cmd' : 'npm', args);
  if (result.status !== 0) {
    throw new Error(`npm ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

function check(condition, what, output = '') {
  if (!condition) {
    throw new Error(`FAILED: ${what}\n${output}`);
  }
  say(`ok: ${what}`);
}

try {
  // 1. Pack and install, the way `npm install -g stayonlane` would.
  const packed = npm(root, ['pack', '--pack-destination', dir]).trim().split('\n').pop();
  const tarball = path.join(dir, packed);
  check(existsSync(tarball), `packed ${packed}`);
  npm(dir, ['install', '--global', '--prefix', prefix, '--no-audit', '--no-fund', tarball]);
  const installed = isWindows
    ? path.join(prefix, 'node_modules', 'stayonlane')
    : path.join(prefix, 'lib', 'node_modules', 'stayonlane');
  const main = path.join(installed, 'dist', 'cli', 'main.js');
  check(existsSync(main), 'installed into a throwaway folder');

  // The command npm puts on your PATH.
  const bin = isWindows
    ? path.join(prefix, 'stayonlane.cmd')
    : path.join(prefix, 'bin', 'stayonlane');
  const shim = runCmd(dir, bin, ['--version']);
  check(shim.stdout.trim() === version, `the "stayonlane" command prints ${version}`, shim.stderr);

  const cli = (cwd, ...args) => run(cwd, process.execPath, [main, ...args]);

  // 2. A group of two: a bare repo plays GitHub.
  const remote = path.join(dir, 'remote.git');
  run(dir, 'git', ['init', '-q', '--bare', '-b', 'main', remote]);
  const lead = path.join(dir, 'lead');
  run(dir, 'git', ['init', '-q', '-b', 'main', lead]);
  run(lead, 'git', ['config', 'user.name', 'Lead']);
  run(lead, 'git', ['config', 'user.email', 'lead@example.com']);
  writeFileSync(path.join(lead, 'README.md'), '# Demo\n');
  run(lead, 'git', ['add', '-A']);
  run(lead, 'git', ['commit', '-q', '-m', 'first commit']);
  run(lead, 'git', ['remote', 'add', 'origin', remote]);
  run(lead, 'git', ['push', '-q', '-u', 'origin', 'main']);
  const friend = path.join(dir, 'friend');
  run(dir, 'git', ['clone', '-q', remote, friend]);
  run(friend, 'git', ['config', 'user.name', 'Friend']);
  run(friend, 'git', ['config', 'user.email', 'friend@example.com']);

  // 3. The leader sets up the team.
  cli(lead, 'init', '--yes', '--project', 'Demo', '--member', 'lead', '--name', 'Lead');
  cli(lead, 'member', 'add', 'friend', '--name', 'Friend');
  cli(lead, 'lane', 'add', 'web', '--paths', 'src/**', '--owner', 'friend');
  const task = cli(lead, 'task', 'new', 'Home page', '--lane', 'web', '--owner', 'friend');
  check(task.includes('Created T-001'), 'the leader sets up a lane and a task', task);

  // 4. The friend joins, builds the task and finishes it.
  cli(friend, 'join', 'friend');
  cli(friend, 'start', 'T-001');
  const brief = cli(friend, 'brief');
  check(
    brief.includes('Task T-001 Home page [in-progress]'),
    'brief gives the friend their task',
    brief,
  );
  writeFileSync(path.join(friend, 'home.js'), 'export const home = true;\n');
  run(friend, 'git', ['add', '-A']);
  run(friend, 'git', ['commit', '-q', '-m', 'T-001: home page']);
  const done = cli(friend, 'done', '--no-pr');
  check(done.includes('Marked T-001 Home page as done'), 'the friend finishes it with done', done);
  const update = cli(friend, 'update');
  check(
    update.includes('- Done: T-001 Home page (waiting to merge).'),
    'update gives the friend their update for the group',
    update,
  );

  // 5. The leader sees it.
  cli(lead, 'sync');
  const status = cli(lead, 'status');
  check(status.includes('In review (1)'), 'status shows it in review', status);
  const report = cli(lead, 'report');
  check(report.includes('Friend (friend), lanes: web'), 'report credits the friend', report);

  // 6. A prototype round: the friend's AI builds a page in its own folder,
  // the leader merges and picks it, and the friend's brief says to follow it.
  const round = cli(lead, 'prototype', 'new', 'First look', '--for', 'friend');
  check(round.includes('T-002 Friend (web)'), 'the leader starts a prototype round', round);
  cli(friend, 'start', 'T-002');
  const folder = path.join(friend, 'prototypes', 'first-look', 'friend');
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    path.join(folder, 'index.html'),
    '<!doctype html><title>Home</title><h1>Home</h1>\n',
  );
  writeFileSync(path.join(folder, 'note.md'), 'I tried one big heading.\n');
  run(friend, 'git', ['add', '-A']);
  run(friend, 'git', ['commit', '-q', '-m', 'T-002: prototype']);
  cli(friend, 'done', '--no-pr');
  run(lead, 'git', ['fetch', '-q', 'origin']);
  const branch = run(lead, 'git', [
    'for-each-ref',
    '--format=%(refname:short)',
    'refs/remotes/origin/lanes/T-002-*',
  ]).trim();
  run(lead, 'git', ['merge', '-q', '--no-ff', branch, '-m', 'Merge T-002']);
  run(lead, 'git', ['push', '-q']);
  const picked = cli(lead, 'prototype', 'pick', 'first-look', 'friend', '--why', 'Clear');
  check(picked.includes("Picked Friend's prototype"), 'the leader picks it once merged', picked);
  cli(friend, 'sync');
  const direction = cli(friend, 'brief');
  check(
    direction.includes('Direction (First look): the team picked your prototype'),
    'brief gives the direction to follow',
    direction,
  );

  // 7. The web pages are in the package.
  const site = path.join(dir, 'site');
  cli(lead, 'site', '--out', site);
  const page = readFileSync(path.join(site, 'index.html'), 'utf8');
  check(page.includes('stayonlane-snapshot'), 'site writes the board as one page');
  check(
    existsSync(path.join(site, 'prototypes', 'first-look', 'friend', 'index.html')),
    'site includes the merged prototype',
  );
  await checkUi(lead, main);

  say(`\nThe packed ${packed} installs and works.`);
} catch (error) {
  process.exitCode = 1;
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  say(message);
  if (process.env.GITHUB_ACTIONS) {
    // GitHub shows this as an error note on the run, readable without the log.
    const escaped = message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    say(`::error title=Package test failed::${escaped}`);
  }
} finally {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  } catch (error) {
    // Windows can hold a folder a moment after a program in it stops. The
    // test itself is done, so a leftover temp folder isn't a failure.
    say(
      `(couldn't remove the temp folder ${dir}: ${error instanceof Error ? error.message : error})`,
    );
  }
}

/** Starts `ui`, loads its page once, and stops it. */
async function checkUi(cwd, main) {
  const server = spawn(process.execPath, [main, 'ui', '--no-open', '--port', '0'], { cwd, env });
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error(`ui didn't start:\n${output}`)), 30_000);
      server.stdout.on('data', (chunk) => {
        output += chunk;
        const found = /http:\/\/\S+/.exec(output);
        if (found) {
          clearTimeout(timer);
          resolve(found[0]);
        }
      });
      server.on('exit', (code) => reject(new Error(`ui stopped (${code}):\n${output}`)));
    });
    const response = await globalThis.fetch(url);
    const html = await response.text();
    check(response.status === 200 && html.includes('<script'), `ui serves its page (${url})`);
  } finally {
    // Wait until it has really stopped: on Windows, its folder stays locked until then.
    if (server.exitCode === null && server.signalCode === null) {
      const stopped = new Promise((resolve) => server.once('exit', resolve));
      server.kill();
      await stopped;
    }
  }
}
