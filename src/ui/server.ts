// The local web server behind `stayonlane ui` (docs/SPEC.md section 12.4).
//
// It serves the built pages (dist/web) and a small JSON API, on this
// computer only. The API can commit and push (the page's buttons), so it
// guards against other websites open in the same browser:
//   - It listens on 127.0.0.1, so other computers can't reach it.
//   - It checks the Host header. That stops "DNS rebinding": a website
//     pointing its own domain name at 127.0.0.1 to pass as us.
//   - Every /api request must carry a secret token that only our own page
//     knows (we write it into index.html). Other sites can't read our page,
//     and a custom header makes the browser ask us for permission first,
//     which we never give.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastFetch, loadBoard } from '../core/board.js';
import { LanesError } from '../core/errors.js';
import { gitValue } from '../core/git.js';
import { checkForNews } from '../core/ops/news.js';
import {
  contentTypeOf,
  findPrototypeSources,
  servablePath,
  sourceKey,
} from '../core/prototype-files.js';
import { PLAN_FILE } from '../core/paths.js';
import { prototypeFolder } from '../core/prototypes.js';
import { atCommit, openRepo, workingTree } from '../core/repo.js';
import { loadSnapshot } from '../core/snapshot.js';
import { readState } from '../core/state.js';
import { loadTeam } from '../core/team.js';
import { matchAction, runAction } from './actions.js';
import type { RefreshBody } from './api-types.js';
import { WriteQueue } from './write-queue.js';

/** Where `npm run build` puts the pages. This file runs from dist/ui/ or src/ui/: both are two folders below the root. */
export const WEB_DIR = fileURLToPath(new URL('../../dist/web/', import.meta.url));
export const DEFAULT_PORT = 4848;
export const TOKEN_HEADER = 'x-stayonlane-token';
/** The biggest request body we read: forms are tiny, so 64 KB is plenty. */
export const MAX_BODY_BYTES = 64 * 1024;

/** While someone looks at the board, teammates' work is at most about this old. */
const REFRESH_MAX_AGE_MS = 25_000;
/** Nobody waits for this download, so a slow network gets time. */
const REFRESH_FETCH_WAIT_MS = 20_000;

export interface UiServerOptions {
  /** A folder inside the repo to show. */
  cwd: string;
  /** 0 = any free port. */
  port: number;
  /** If `port` is taken, use any free port instead of failing. */
  fallbackToFreePort?: boolean;
  /** Where the built pages are (tests may point elsewhere). */
  webDir?: string;
  /**
   * The stayonlane script, for the lane check that joining from the page
   * installs (the hook runs it). `ui` passes its own; without one, joining
   * says how to install the check instead.
   */
  cliPath?: string;
  /** `ui --stop` asked this server to stop. */
  onStop?: () => void;
}

export interface UiServer {
  url: string;
  port: number;
  token: string;
  /** When anything last asked this server something (ms since 1970). */
  lastRequestAt(): number;
  close(): Promise<void>;
}

interface Context {
  cwd: string;
  webDir: string;
  token: string;
  port: number;
  /** Actions run one at a time: two at once could both try to commit. */
  writes: WriteQueue;
  cliPath: string | null;
  onStop: () => void;
  lastRequestAt: number;
  /** When the page last asked for the board, or null: someone is looking at it. */
  pageSeenAt: number | null;
}

/** A refusal with its own HTTP status (the body is the usual error + fix). */
class HttpProblem extends LanesError {
  readonly status: number;

  constructor(status: number, message: string, fix: string) {
    super(message, fix);
    this.status = status;
  }
}

export async function startUiServer(options: UiServerOptions): Promise<UiServer> {
  const webDir = options.webDir ?? WEB_DIR;
  await requireBuiltPages(webDir);

  const context: Context = {
    cwd: options.cwd,
    webDir,
    // 24 random bytes: impossible to guess, and new every time `ui` starts.
    token: randomBytes(24).toString('base64url'),
    port: 0,
    writes: new WriteQueue(),
    cliPath: options.cliPath ?? null,
    onStop: options.onStop ?? (() => undefined),
    lastRequestAt: Date.now(),
    pageSeenAt: null,
  };
  const server = createServer((request, response) => {
    void handle(request, response, context);
  });
  context.port = await listen(server, options.port, options.fallbackToFreePort ?? false);

  return {
    url: `http://127.0.0.1:${context.port}/`,
    port: context.port,
    token: context.token,
    lastRequestAt: () => context.lastRequestAt,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        // Browsers keep connections open; without this, close() would wait for them.
        server.closeAllConnections();
      }),
  };
}

// ---------------------------------------------------------------------------
// Requests

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  context: Context,
): Promise<void> {
  try {
    if (!hostIsAllowed(request.headers.host, context.port)) {
      sendText(response, 403, 'This server only answers to 127.0.0.1 and localhost.');
      return;
    }
    // "//" at the start would read as another host's address ("//x" is
    // "http://x/"), and "//" alone isn't an address at all, which used to give
    // "Invalid URL". One "/" means the same page.
    const target = (request.url ?? '/').replace(/^\/{2,}/, '/');
    const url = new URL(target, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      await handleApi(request, response, url, context);
      return;
    }
    if (request.method !== 'GET') {
      sendText(response, 405, 'Only GET works here.');
      return;
    }
    if (url.pathname.startsWith('/prototypes/')) {
      await servePrototype(response, url.pathname, context);
      return;
    }
    await serveFile(response, url.pathname, context);
  } catch (error) {
    sendError(response, error);
  }
}

async function handleApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: Context,
): Promise<void> {
  if (!tokenMatches(request.headers[TOKEN_HEADER], context.token)) {
    sendJson(response, 403, {
      error: 'this request did not come from the stayonlane page.',
      fix: 'reload the page that `stayonlane ui` opened',
    });
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/health') {
    // Another stayonlane command asks if this board is alive (board-process.ts).
    // It doesn't count as someone using it.
    sendJson(response, 200, {
      pageSeenMsAgo: context.pageSeenAt === null ? null : Date.now() - context.pageSeenAt,
    });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/stop') {
    sendJson(response, 200, {});
    response.once('finish', context.onStop);
    return;
  }
  context.lastRequestAt = Date.now();
  if (request.method === 'GET' && url.pathname === '/api/snapshot') {
    context.pageSeenAt = Date.now();
    // Wait for an action in progress (say, start switching branches), so we
    // never read the repo halfway through a change.
    await context.writes.idle();
    sendJson(response, 200, await snapshotOf(context));
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/refresh') {
    const { key } = (await readJson(request)) as RefreshBody;
    context.pageSeenAt = Date.now();
    sendJson(response, 200, await refresh(context, key));
    return;
  }
  const action = request.method === 'POST' ? matchAction(url.pathname) : null;
  if (action === null) {
    sendJson(response, 404, {
      error: `there's no ${request.method ?? ''} ${url.pathname} here.`,
      fix: 'reload the page that `stayonlane ui` opened',
    });
    return;
  }
  const body = await readJson(request);
  const reply = await context.writes.run(async () => {
    const result = await runAction(await openRepo(context.cwd), action, body, {
      cliPath: context.cliPath,
    });
    // The page shows the board as it is now, so it needs no second request.
    return { result, snapshot: await snapshotOf(context) };
  });
  sendJson(response, 200, reply);
}

/**
 * The page keeps itself up to date with this (docs/SPEC.md section 17.1). It
 * downloads teammates' work if that hasn't happened for a moment, and sends
 * the board only when something changed: building one takes far longer than
 * looking whether any branch moved. The download runs next to the page's
 * buttons, not in their queue, so a slow network never holds up a click.
 */
async function refresh(context: Context, shown: string | undefined) {
  const repo = await openRepo(context.cwd);
  const news = await checkForNews(repo, {
    maxAgeMs: REFRESH_MAX_AGE_MS,
    fetchWaitMs: REFRESH_FETCH_WAIT_MS,
  });
  await context.writes.idle();
  const [refs, fetchedAt, plan, state] = await Promise.all([
    gitValue(repo.root, ['for-each-ref', '--format=%(objectname) %(refname)']),
    lastFetch(repo),
    // The plan and what you asked for aren't in git: your AI changes them while you look.
    workingTree(repo).read(PLAN_FILE),
    readState(repo),
  ]);
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        refs,
        repo.branch,
        news.offlineUntil !== null,
        news.entries.at(-1)?.n,
        plan,
        state.planNote,
        state.reportAskedAt,
      ]),
    )
    .digest('hex');
  return {
    key,
    fetchedAt: fetchedAt?.toISOString() ?? null,
    snapshot: key === shown ? null : await snapshotOf(context),
  };
}

async function snapshotOf(context: Context) {
  // Reopen the repo every time: the branch you're on may have changed.
  return loadSnapshot(await openRepo(context.cwd), 'local');
}

/** The request's JSON body: JSON only, and at most MAX_BODY_BYTES. */
async function readJson(request: IncomingMessage): Promise<unknown> {
  const reload = 'reload the page that `stayonlane ui` opened';
  if (!/^application\/json\s*(;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new HttpProblem(415, 'stayonlane only accepts JSON here.', reload);
  }
  const tooBig = new HttpProblem(
    413,
    `the request is bigger than ${MAX_BODY_BYTES / 1024} KB.`,
    'shorten what you typed, then try again',
  );
  if (Number(request.headers['content-length'] ?? 0) > MAX_BODY_BYTES) {
    throw tooBig;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw tooBig;
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.trim() === '') {
    return {};
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpProblem(400, "the request isn't valid JSON.", reload);
  }
}

/** The Host header is how the browser says which name it used to reach us. */
function hostIsAllowed(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function tokenMatches(sent: string | string[] | undefined, token: string): boolean {
  if (typeof sent !== 'string') {
    return false;
  }
  const a = Buffer.from(sent);
  const b = Buffer.from(token);
  // timingSafeEqual takes the same time whether the first or last character
  // is wrong, so the answer's speed gives no hints to someone guessing.
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Files

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

async function serveFile(response: ServerResponse, pathname: string, context: Context) {
  if (pathname === '/' || pathname === '/index.html') {
    const html = await readFile(path.join(context.webDir, 'index.html'), 'utf8');
    send(response, 200, CONTENT_TYPES['.html'] ?? '', withToken(html, context.token));
    return;
  }
  const file = insideFolder(context.webDir, pathname);
  const type = file === null ? undefined : CONTENT_TYPES[path.extname(file)];
  if (file === null || type === undefined) {
    sendText(response, 404, 'Not found.');
    return;
  }
  try {
    send(response, 200, type, await readFile(file));
  } catch {
    sendText(response, 404, 'Not found.');
  }
}

/**
 * The file a URL path points to, or null if it would escape the folder
 * (like "/assets/../../package.json"): we only ever serve the built pages.
 */
function insideFolder(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null; // Broken %-encoding.
  }
  if (decoded.includes('\0')) {
    return null;
  }
  const file = path.join(root, decoded);
  const relative = path.relative(root, file);
  return relative === '' || relative.startsWith('..') || path.isAbsolute(relative) ? null : file;
}

// "/prototypes/<round>/<member>/<file>": ids are lowercase letters, digits and dashes.
const PROTOTYPE_ROUTE = /^\/prototypes\/([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)\/(.+)$/;

/**
 * A file of a teammate's prototype (docs/SPEC.md section 16.6), read from
 * git: main once it's merged, else its task branch while it's in review.
 * Only text files, and always sandboxed (see PROTOTYPE_HEADERS).
 */
async function servePrototype(response: ServerResponse, pathname: string, context: Context) {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    decoded = '';
  }
  const [, slug = '', member = '', rest = ''] = PROTOTYPE_ROUTE.exec(decoded) ?? [];
  const file = servablePath(rest);
  const type = file === null ? null : contentTypeOf(file);
  if (file === null || type === null) {
    sendText(response, 404, 'Not found.');
    return;
  }
  // Like the snapshot: never read the repo halfway through an action.
  await context.writes.idle();
  const repo = await openRepo(context.cwd);
  const { settings } = (await loadTeam(workingTree(repo))).config;
  const board = await loadBoard(repo, settings);
  const sources = await findPrototypeSources(repo, board, settings.remote, true);
  const source = sources.get(sourceKey(slug, member));
  const text =
    source === undefined
      ? null
      : await atCommit(repo, source.rev).read(`${prototypeFolder(slug, member)}/${file}`);
  if (text === null) {
    sendText(response, 404, 'Not found.');
    return;
  }
  response.writeHead(200, { ...PROTOTYPE_HEADERS, 'Content-Type': type });
  response.end(text);
}

/** Puts the secret token into the page, where our own JavaScript reads it. */
function withToken(html: string, token: string): string {
  return html.replace(
    '</head>',
    `  <meta name="stayonlane-token" content="${token}" />\n  </head>`,
  );
}

export async function requireBuiltPages(webDir: string): Promise<void> {
  try {
    await stat(path.join(webDir, 'index.html'));
  } catch {
    throw new LanesError(
      "the web pages aren't built (there's no dist/web/index.html).",
      'npm run build',
    );
  }
}

// ---------------------------------------------------------------------------
// Responses

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Our pages may only load our own files, and no other site may show them
  // inside a frame (which could trick you into clicking our buttons).
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  // Always fresh: the data changes, and `npm run dev:web` rebuilds the files.
  'Cache-Control': 'no-store',
};

/**
 * For a teammate's prototype. "sandbox" makes the browser run it as if it
 * came from nowhere (an opaque origin), even opened in its own tab: its
 * scripts work, but it can't read our page or its token, so it can't use the
 * API. Only our own page may show it in a frame.
 */
export const PROTOTYPE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "sandbox allow-scripts; frame-ancestors 'self'",
  'Cache-Control': 'no-store',
};

function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string | Buffer,
): void {
  response.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': contentType });
  response.end(body);
}

function sendText(response: ServerResponse, status: number, text: string): void {
  send(response, status, 'text/plain; charset=utf-8', `${text}\n`);
}

function sendJson(response: ServerResponse, status: number, data: unknown): void {
  send(response, status, 'application/json; charset=utf-8', JSON.stringify(data));
}

/** Errors as JSON in the CLI's "Error:" + "Fix:" shape, so the page can show both. */
function sendError(response: ServerResponse, error: unknown): void {
  if (response.headersSent) {
    response.end();
    return;
  }
  if (error instanceof LanesError) {
    const status = error instanceof HttpProblem ? error.status : 400;
    sendJson(response, status, { error: error.message, fix: error.fix });
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  sendJson(response, 500, {
    error: `something unexpected went wrong: ${message}`,
    fix: 'run `stayonlane ui` again with STAYONLANE_DEBUG=1 set, and report the output as a bug',
  });
}

// ---------------------------------------------------------------------------
// Starting

async function listen(server: Server, port: number, fallback: boolean): Promise<number> {
  try {
    return await listenOn(server, port);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') {
      throw error;
    }
    if (fallback) {
      return listenOn(server, 0);
    }
    throw new LanesError(
      `port ${port} is already in use (maybe stayonlane ui is already running?).`,
      'stayonlane ui --port 0   (0 = any free port)',
    );
  }
}

function listenOn(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve((server.address() as AddressInfo).port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    // 127.0.0.1, never 0.0.0.0: only this computer can connect.
    server.listen(port, '127.0.0.1');
  });
}
