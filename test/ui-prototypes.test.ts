// Prototypes on the board (docs/SPEC.md sections 16.6 and 16.7), end to end:
// a real `ui` server in a real little team. The leader starts a round from
// the page; Riya's prototype shows from her branch while it's in review,
// always sandboxed; it can be picked once merged; and `site` copies it.

import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRepo } from '../src/core/repo.js';
import type { Snapshot } from '../src/core/snapshot-types.js';
import { exportSite } from '../src/site/export.js';
import type { ActionResult } from '../src/ui/api-types.js';
import { startUiServer, type UiServer } from '../src/ui/server.js';
import { gitIn, makeTempDir, removeDir, runCli, writeRepoFile } from './helpers/sandbox.js';
import { createWorld, type World } from './helpers/team-world.js';

let world: World;
let leader: UiServer;
let outside: string;

async function cli(clone: string, ...args: string[]) {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result;
}

/** A POST the way the page sends it: JSON, with the page's token. */
async function post(route: string, body: unknown) {
  const response = await fetch(`${leader.url}${route.slice(1)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Stayonlane-Token': leader.token },
    body: JSON.stringify(body),
  });
  const reply = (await response.json()) as {
    result?: ActionResult;
    snapshot?: Snapshot;
    error?: string;
    fix?: string;
  };
  return { status: response.status, ...reply };
}

async function snapshot(): Promise<Snapshot> {
  const response = await fetch(`${leader.url}api/snapshot`, {
    headers: { 'X-Stayonlane-Token': leader.token },
  });
  return (await response.json()) as Snapshot;
}

/** A prototype's file as the page's frame asks for it: a plain GET, no token. */
function getFile(file: string) {
  return fetch(`${leader.url}prototypes/first-look/${file}`);
}

const page = '<!doctype html><title>Menu</title><script src="app.js"></script>\n';

beforeAll(async () => {
  world = await createWorld();
  outside = await makeTempDir();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'member', 'add', 'arjun', '--name', 'Arjun');
  await cli(L, 'lane', 'add', 'web', '--paths', 'web/**', '--owner', 'riya');
  await cli(L, 'lane', 'add', 'api', '--paths', 'api/**', '--owner', 'arjun');
  await cli(world.riya, 'join', 'riya');
  leader = await startUiServer({ cwd: L, port: 0 });
}, 180_000);

afterAll(async () => {
  await leader.close();
  await world.cleanup();
  await removeDir(outside);
});

describe('prototypes on the board', () => {
  it('the leader starts a round from the page, and it is on the board', async () => {
    const started = await post('/api/prototypes', {
      title: 'First look',
      brief: 'Your part, your style.',
    });
    expect(started.status, started.error).toBe(200);
    expect(started.result?.message).toBe(
      'Started the prototype round "First look": T-001 arjun, T-002 riya.',
    );
    expect(started.snapshot?.prototypes).toEqual([
      {
        slug: 'first-look',
        title: 'First look',
        brief: 'Your part, your style.',
        started: expect.any(String) as string,
        picked: null,
        why: null,
        prototypes: [
          {
            member: 'arjun',
            taskId: 'T-001',
            state: 'todo',
            folder: 'prototypes/first-look/arjun',
            shownFrom: null,
            page: null,
            note: null,
          },
          {
            member: 'riya',
            taskId: 'T-002',
            state: 'todo',
            folder: 'prototypes/first-look/riya',
            shownFrom: null,
            page: null,
            note: null,
          },
        ],
      },
    ]);
  });

  it("shows Riya's prototype from her branch while it's in review, sandboxed", async () => {
    await cli(world.riya, 'sync');
    await cli(world.riya, 'start', 'T-002');
    for (const [file, text] of Object.entries({
      'index.html': page,
      'app.js': "document.title = 'Menu';\n",
      'note.md': 'Big photos, one tap to order.\n',
      'logo.png': 'not really a picture',
    })) {
      await writeRepoFile(world.riya, `prototypes/first-look/riya/${file}`, text);
    }
    await gitIn(world.riya, 'add', '-A');
    await gitIn(world.riya, 'commit', '-q', '-m', 'T-002: first look');
    await cli(world.riya, 'done', '--no-pr');
    await cli(world.leader, 'sync');

    const riya = (await snapshot()).prototypes[0]?.prototypes[1];
    expect(riya).toMatchObject({
      state: 'in-review',
      shownFrom: 'branch',
      page: 'prototypes/first-look/riya/index.html',
      note: 'Big photos, one tap to order.',
    });

    const html = await getFile('riya/index.html');
    expect(html.status).toBe(200);
    expect(await html.text()).toBe(page);
    // Its own code runs, but as if from nowhere: it can't read the board or its token.
    expect(html.headers.get('content-security-policy')).toBe(
      "sandbox allow-scripts; frame-ancestors 'self'",
    );
    expect((await getFile('riya/app.js')).headers.get('content-type')).toBe(
      'text/javascript; charset=utf-8',
    );
  });

  it('serves only text files inside a prototype folder', async () => {
    expect((await getFile('riya/logo.png')).status).toBe(404);
    // "../" spelled so the URL keeps it: still refused.
    expect((await getFile('riya/%2E%2E%2F..%2Fpackage.json')).status).toBe(404);
    expect((await getFile('riya/sub%5C..%5Cnote.md')).status).toBe(404);
    // Arjun hasn't made his yet.
    expect((await getFile('arjun/index.html')).status).toBe(404);
  });

  it('can be picked once merged, and the board says so', async () => {
    const early = await post('/api/prototypes/first-look/pick', { member: 'riya', why: 'Clear' });
    expect(early.status).toBe(400);
    expect(early.error).toBe(
      "Riya's prototype isn't on main yet (no prototypes/first-look/riya/index.html).",
    );
    expect(early.fix).toBe('merge their pull request first (T-002), then pick again');

    const branch = 'lanes/T-002-prototype-first-look';
    await gitIn(
      world.leader,
      'merge',
      '--no-ff',
      '-q',
      '-m',
      `Merge ${branch}`,
      `origin/${branch}`,
    );
    await gitIn(world.leader, 'push', '-q', 'origin', 'main');

    const picked = await post('/api/prototypes/first-look/pick', {
      member: 'riya',
      why: 'One tap on a phone',
    });
    expect(picked.status, picked.error).toBe(200);
    expect(picked.result?.message).toBe("Picked riya's prototype as the team's direction.");
    const round = picked.snapshot?.prototypes[0];
    expect(round).toMatchObject({ picked: 'riya', why: 'One tap on a phone' });
    expect(round?.prototypes[1]).toMatchObject({ state: 'merged', shownFrom: 'main' });
  });

  it('site copies the merged prototype, text files only, next to the page', async () => {
    const out = path.join(outside, 'site');
    const { files, snapshot: site } = await exportSite(await openRepo(world.leader), {
      out,
      cwd: outside,
    });
    expect(files).toEqual([
      '.stayonlane-site',
      'index.html',
      'prototypes/first-look/riya/app.js',
      'prototypes/first-look/riya/index.html',
      'prototypes/first-look/riya/note.md',
    ]);
    expect(site.prototypes[0]?.prototypes.map((p) => p.shownFrom)).toEqual([null, 'main']);
  });
});
