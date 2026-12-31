import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openRepo } from '../src/core/repo.js';
import {
  commitTeamChange,
  parsePushResult,
  type TeamChangeRequest,
} from '../src/core/team-commit.js';
import { gitIn, makeRepo, writeRepoFile } from './helpers/sandbox.js';
import { PEOPLE, createWorld, type World } from './helpers/team-world.js';

const MAIN = { remote: 'origin', branch: 'main' };
let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterEach(async () => {
  await world.cleanup();
});

/** A change that writes one file. */
function writeFileChange(file: string, content: string): TeamChangeRequest {
  return {
    message: `team: write ${file}`,
    slug: 'write-file',
    async apply(files) {
      files.write(file, content);
    },
  };
}

/** Reads a file as it is on the remote's main branch. */
function onRemoteMain(file: string): Promise<string> {
  return gitIn(world.remote, 'show', `main:${file}`);
}

describe('commitTeamChange', () => {
  it('commits on main, pushes, and updates your files on disk', async () => {
    const repo = await openRepo(world.leader);
    const outcome = await commitTeamChange(repo, MAIN, writeFileChange('.team/a.txt', 'hello\n'));

    expect(outcome.kind).toBe('pushed');
    expect(await onRemoteMain('.team/a.txt')).toBe('hello');
    expect(await readFile(path.join(world.leader, '.team', 'a.txt'), 'utf8')).toBe('hello\n');
    expect(await gitIn(world.leader, 'status', '--porcelain')).toBe('');
  });

  it("leaves your branch and unsaved work alone when you're not on main", async () => {
    await gitIn(world.riya, 'switch', '-q', '-c', 'my-feature');
    await writeRepoFile(world.riya, 'src/wip.ts', 'unsaved work\n');

    const repo = await openRepo(world.riya);
    const outcome = await commitTeamChange(repo, MAIN, writeFileChange('.team/a.txt', 'hi\n'));

    expect(outcome.kind).toBe('pushed');
    expect(await onRemoteMain('.team/a.txt')).toBe('hi');
    expect(await gitIn(world.riya, 'branch', '--show-current')).toBe('my-feature');
    expect(await gitIn(world.riya, 'status', '--porcelain', '--untracked-files=all')).toBe(
      '?? src/wip.ts',
    );
    // Her local main moved forward to the new commit too.
    expect(await gitIn(world.riya, 'rev-parse', 'main')).toBe(
      await gitIn(world.remote, 'rev-parse', 'main'),
    );
  });

  it('rebuilds the change on the new main when someone pushes first', async () => {
    const arjunRepo = await openRepo(world.arjun);
    const riyaRepo = await openRepo(world.riya);
    let attempts = 0;

    const outcome = await commitTeamChange(arjunRepo, MAIN, {
      message: 'team: arjun change',
      slug: 'arjun',
      async apply(files) {
        attempts++;
        if (attempts === 1) {
          // Riya sneaks in a push while Arjun's change is being built.
          await commitTeamChange(riyaRepo, MAIN, writeFileChange('.team/riya.txt', 'r\n'));
        }
        files.write('.team/arjun.txt', 'a\n');
      },
    });

    expect(outcome.kind).toBe('pushed');
    expect(attempts).toBe(2);
    expect(await onRemoteMain('.team/riya.txt')).toBe('r');
    expect(await onRemoteMain('.team/arjun.txt')).toBe('a');
  });

  it('builds on what is already on main, so concurrent edits are kept', async () => {
    const riyaRepo = await openRepo(world.riya);
    await commitTeamChange(riyaRepo, MAIN, writeFileChange('.team/list.txt', 'riya\n'));

    const arjunRepo = await openRepo(world.arjun);
    await commitTeamChange(arjunRepo, MAIN, {
      message: 'team: append',
      slug: 'append',
      async apply(files) {
        files.write('.team/list.txt', `${(await files.read('.team/list.txt')) ?? ''}arjun\n`);
      },
    });

    expect(await onRemoteMain('.team/list.txt')).toBe('riya\narjun');
  });

  it('uses a pull-request branch when main is protected', async () => {
    const hook = path.join(world.remote, 'hooks', 'pre-receive');
    await writeFile(
      hook,
      '#!/bin/sh\nwhile read old new ref; do\n  if [ "$ref" = "refs/heads/main" ]; then echo "main is protected" >&2; exit 1; fi\ndone\nexit 0\n',
      { mode: 0o755 },
    );
    const before = await gitIn(world.leader, 'rev-parse', 'main');

    const repo = await openRepo(world.leader);
    const outcome = await commitTeamChange(repo, MAIN, writeFileChange('.team/a.txt', 'x\n'));

    expect(outcome).toMatchObject({ kind: 'pull-request', branch: 'team/write-file' });
    expect(await gitIn(world.remote, 'show', 'team/write-file:.team/a.txt')).toBe('x');
    // Main did not move, locally or on the remote.
    expect(await gitIn(world.leader, 'rev-parse', 'main')).toBe(before);
    expect(await gitIn(world.remote, 'rev-parse', 'main')).toBe(before);
  });

  it('retries when a push is declined because a teammate pushed first', async () => {
    // Riya's change is waiting on a side branch of the remote.
    await writeRepoFile(world.riya, '.team/b.txt', 'riya\n');
    await gitIn(world.riya, 'add', '.team/b.txt');
    await gitIn(world.riya, 'commit', '-q', '-m', 'team: riya');
    await gitIn(world.riya, 'push', '-q', 'origin', 'HEAD:refs/heads/teammate');

    // The first push to main lands at the same moment as Riya's: the server
    // moves main to her commit and declines ours with a message we can't
    // recognise. (Hooks can't move branches while a push is checked, unless
    // we leave git's "quarantine" first.)
    const hook = path.join(world.remote, 'hooks', 'pre-receive');
    await writeFile(
      hook,
      '#!/bin/sh\nif [ ! -f raced ]; then\n  touch raced\n  unset GIT_QUARANTINE_PATH\n  git update-ref refs/heads/main refs/heads/teammate\n  echo "something odd happened" >&2\n  exit 1\nfi\nexit 0\n',
      { mode: 0o755 },
    );

    const repo = await openRepo(world.leader);
    const outcome = await commitTeamChange(repo, MAIN, writeFileChange('.team/a.txt', 'x\n'));

    expect(outcome.kind).toBe('pushed');
    expect(await onRemoteMain('.team/a.txt')).toBe('x');
    expect(await onRemoteMain('.team/b.txt')).toBe('riya');
    const branches = await gitIn(world.remote, 'branch', '--list', 'lanes/*');
    expect(branches).toBe('');
  });

  it('saves locally when the remote is unreachable', async () => {
    await gitIn(world.leader, 'remote', 'set-url', 'origin', path.join(world.dir, 'missing.git'));
    const repo = await openRepo(world.leader);
    const outcome = await commitTeamChange(repo, MAIN, writeFileChange('.team/a.txt', 'x\n'));

    expect(outcome.kind).toBe('saved-locally');
    expect(await gitIn(world.leader, 'show', 'main:.team/a.txt')).toBe('x');
  });

  it('works in a brand-new repo with no commits and no remote', async () => {
    const fresh = await makeRepo(path.join(world.dir, 'fresh'), PEOPLE.leader);
    const repo = await openRepo(fresh);
    const outcome = await commitTeamChange(repo, MAIN, writeFileChange('.team/a.txt', 'x\n'));

    expect(outcome).toMatchObject({ kind: 'saved-locally', reason: 'no remote' });
    expect(await readFile(path.join(fresh, '.team', 'a.txt'), 'utf8')).toBe('x\n');
    expect(await gitIn(fresh, 'status', '--porcelain')).toBe('');
  });

  it('reports no change when the files are already like that', async () => {
    const repo = await openRepo(world.leader);
    await commitTeamChange(repo, MAIN, writeFileChange('.team/a.txt', 'x\n'));
    const second = await commitTeamChange(repo, MAIN, writeFileChange('.team/a.txt', 'x\n'));
    expect(second.kind).toBe('no-change');
  });
});

describe('parsePushResult', () => {
  /** What `git push --porcelain` prints for one ref (fields are tab-separated). */
  const line = (status: string) => `To ../remote.git\n!\tabc:refs/heads/main\t${status}\nDone\n`;

  it('tells a protected branch from a lost race', () => {
    expect(
      parsePushResult(1, line('[remote rejected] (protected branch hook declined)'), ''),
    ).toEqual({ result: 'declined', reason: 'protected branch hook declined' });
    expect(parsePushResult(1, line('[rejected] (fetch first)'), '')).toEqual({ result: 'behind' });
    // Two pushes at the same moment: the server couldn't lock the branch for ours.
    expect(
      parsePushResult(
        1,
        line("[remote rejected] (cannot lock ref 'refs/heads/main': is at 1a2b but expected 3c4d)"),
        '',
      ),
    ).toEqual({ result: 'behind' });
    // The same race, as newer git versions word it.
    expect(
      parsePushResult(1, line('[remote rejected] (incorrect old value provided)'), ''),
    ).toEqual({ result: 'behind' });
  });

  it('treats anything else as offline', () => {
    expect(parsePushResult(128, '', 'fatal: unable to access: Could not resolve host\n')).toEqual({
      result: 'offline',
      reason: "couldn't push (fatal: unable to access: Could not resolve host)",
    });
  });
});
