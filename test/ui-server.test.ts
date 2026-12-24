// The `stayonlane ui` server (docs/SPEC.md section 12.4): it serves the built
// pages and the team's data, and refuses anything that doesn't come from its
// own page. Real HTTP on a free port, against a real little team.

import { spawn } from 'node:child_process';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startUiServer, type UiServer } from '../src/ui/server.js';
import type { Snapshot } from '../src/core/snapshot-types.js';
import { CLI_PATH, gitIn, runCli } from './helpers/sandbox.js';
import { createWorld, lastCheckLongAgo, type World } from './helpers/team-world.js';

let world: World;
let server: UiServer;

interface Reply {
  status: number;
  body: string;
  headers: http.IncomingHttpHeaders;
}

/** A GET request, the way a browser would send it (we can also fake the Host header). */
function get(port: number, path: string, headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path, headers }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => (body += chunk));
      response.on('end', () =>
        resolve({ status: response.statusCode ?? 0, body, headers: response.headers }),
      );
    });
    request.on('error', reject);
    request.end();
  });
}

const withToken = () => ({ 'X-Stayonlane-Token': server.token });

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  for (const args of [
    ['init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya'],
    ['task', 'new', 'Login page', '--lane', 'none'],
  ]) {
    await runCli(L, ...args);
  }
  server = await startUiServer({ cwd: world.leader, port: 0 });
});

afterAll(async () => {
  await server.close();
  await world.cleanup();
});

describe('ui server', () => {
  it('serves the page with a fresh secret token in it', async () => {
    const page = await get(server.port, '/');

    expect(page.status).toBe(200);
    expect(page.body).toContain(`<meta name="stayonlane-token" content="${server.token}" />`);
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  it("serves the team's data to its own page", async () => {
    const reply = await get(server.port, '/api/snapshot', withToken());

    expect(reply.status).toBe(200);
    expect(JSON.parse(reply.body)).toMatchObject({
      project: 'Demo',
      mode: 'local',
      me: { id: 'shaurya', role: 'leader' },
    });
  });

  it("brings teammates' work to the open page by itself, and only when there is some", async () => {
    // The page asks this every few seconds; nobody presses anything.
    const refresh = async (key?: string) => {
      const reply = await fetch(`${server.url}api/refresh`, {
        method: 'POST',
        headers: { ...withToken(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      });
      expect(reply.status).toBe(200);
      return (await reply.json()) as { key: string; snapshot: Snapshot | null };
    };
    const first = await refresh();
    expect(first.snapshot?.members.map((member) => member.name)).toEqual(['Shaurya']);
    expect((await refresh(first.key)).snapshot).toBeNull();

    // Arjun joins on his own computer and sends an idea.
    await gitIn(world.arjun, 'pull', '-q');
    await runCli(world.arjun, 'join', '--new', '--name', 'Arjun');
    await runCli(world.arjun, 'propose', 'Dark mode');
    await lastCheckLongAgo(world.leader);
    const next = await refresh(first.key);
    expect(next.snapshot?.members.map((member) => member.name)).toContain('Arjun');
    expect(next.snapshot?.inbox.map((item) => item.title)).toEqual(['Dark mode']);
    expect(next.snapshot?.news.map((line) => line.text)).toEqual([
      'Arjun sent a new idea: "Dark mode" (see it: npx stayonlane inbox)',
      'new member arjun',
    ]);
    // It only looked: the leader's own files are still as old as before.
    expect(await gitIn(world.leader, 'ls-files', '.team/inbox')).toBe('');
  });

  it('refuses API requests without the right token', async () => {
    const attempts: Record<string, string>[] = [{}, { 'X-Stayonlane-Token': 'guess' }];
    for (const headers of attempts) {
      const reply = await get(server.port, '/api/snapshot', headers);
      expect(reply.status).toBe(403);
      expect(JSON.parse(reply.body)).toMatchObject({
        error: 'this request did not come from the stayonlane page.',
        fix: 'reload the page that `stayonlane ui` opened',
      });
    }
  });

  it('serves the page for an address that starts with "//"', async () => {
    for (const path of ['//', '//index.html']) {
      const page = await get(server.port, path);
      expect(page.status).toBe(200);
      expect(page.body).toContain('stayonlane-token');
    }
  });

  it('refuses other host names (a website pointing its name at this computer)', async () => {
    const reply = await get(server.port, '/', { Host: `evil.example:${server.port}` });
    expect(reply.status).toBe(403);
  });

  it('never serves files outside the built pages', async () => {
    for (const path of ['/assets/../../package.json', '/assets/..%2f..%2fpackage.json', '/x.ts']) {
      expect((await get(server.port, path)).status).toBe(404);
    }
  });

  it('explains problems as an error plus its fix', async () => {
    const unknown = await get(server.port, '/api/nothing', withToken());
    expect(unknown.status).toBe(404);
    expect(JSON.parse(unknown.body)).toHaveProperty('fix');

    // Riya's clone hasn't pulled the team yet: a problem with a fix, not a crash.
    const other = await startUiServer({ cwd: world.riya, port: 0 });
    try {
      const reply = await get(other.port, '/api/snapshot', { 'X-Stayonlane-Token': other.token });
      expect(reply.status).toBe(400);
      const body = JSON.parse(reply.body) as { error: string; fix: string };
      expect(body.error.length).toBeGreaterThan(0);
      expect(body.fix.length).toBeGreaterThan(0);
    } finally {
      await other.close();
    }
  });

  it('says so when the port is taken, or picks a free one if allowed', async () => {
    await expect(startUiServer({ cwd: world.leader, port: server.port })).rejects.toThrow(
      `port ${server.port} is already in use`,
    );
    const fallback = await startUiServer({
      cwd: world.leader,
      port: server.port,
      fallbackToFreePort: true,
    });
    expect(fallback.port).not.toBe(server.port);
    await fallback.close();
  });
});

describe('stayonlane ui', () => {
  it('prints the address and serves the page until stopped', async () => {
    const child = spawn(process.execPath, [CLI_PATH, 'ui', '--port', '0', '--no-open'], {
      cwd: world.leader,
    });
    try {
      const url = await new Promise<string>((resolve, reject) => {
        let output = '';
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
          output += chunk;
          const found = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(output);
          if (found) resolve(found[0]);
        });
        child.on('exit', (code) => reject(new Error(`ui exited early (${code}): ${output}`)));
      });
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);

      const port = Number(new URL(url).port);
      expect((await get(port, '/')).status).toBe(200);
    } finally {
      child.kill();
    }
  });
});
