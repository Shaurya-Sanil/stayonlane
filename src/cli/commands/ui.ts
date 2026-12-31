// stayonlane ui [--port <number>] [--no-open] [--stop]

import { access } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { UsageError } from '../../core/errors.js';
import { openRepo } from '../../core/repo.js';
import { loadSnapshot } from '../../core/snapshot.js';
import { findBoard, forgetBoardInfo, saveBoardInfo, stopBoard } from '../../ui/board-process.js';
import { openBrowser } from '../../ui/open-browser.js';
import { DEFAULT_PORT, startUiServer, type UiServer } from '../../ui/server.js';
import { parseOrExplain } from '../args.js';
import { thisCli } from './hooks.js';
import { say } from '../output.js';

export const usage = `Usage: stayonlane ui [--port <number>] [--no-open]
       stayonlane ui --stop

Opens your team's board in your browser. Its buttons (new task, assign, start,
done, sync...) do what the same commands do here, and show you the command.
The page is served by this computer only (http://127.0.0.1) and stops when you
press Ctrl+C. The board also opens by itself when a plan waits for your OK and
when you join: that one runs in the background, and stops after 8 hours unused.
  --port     the port to use (default ${DEFAULT_PORT}; 0 = any free port)
  --no-open  print the address without opening a browser
  --stop     stop the board that runs in the background`;

/** A background board nobody has looked at for this long stops by itself. */
const UNUSED_MS = 8 * 60 * 60_000;
const LOOK_EVERY_MS = 60_000;

export async function run(args: string[], cwd: string): Promise<void> {
  const { values } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: {
        port: { type: 'string' },
        'no-open': { type: 'boolean' },
        stop: { type: 'boolean' },
        // Only for board-process.ts, which starts us outside the project folder.
        background: { type: 'boolean' },
        folder: { type: 'string' },
      },
      strict: true,
    }),
  );
  const repo = await openRepo(values.folder ?? cwd);
  if (values.stop) {
    say((await stopBoard(repo)) ? 'Stopped the board.' : "The board isn't running.");
    return;
  }
  const port = values.port === undefined ? DEFAULT_PORT : parsePort(values.port);

  if (!values.background && values.port === undefined) {
    const running = await findBoard(repo);
    if (running !== null) {
      say(`The board is running already: ${running.url}`);
      if (!values['no-open']) {
        openBrowser(running.url);
      }
      return;
    }
  }

  // Read the team once here, so problems (no .team/, not a git repo) show up
  // in the terminal with their fix, not as a broken page.
  const snapshot = await loadSnapshot(repo, 'local');
  let stopAsked: () => void = () => undefined;
  const asked = new Promise<void>((resolve) => {
    stopAsked = resolve;
  });
  const server = await startUiServer({
    cwd: repo.root,
    port,
    // Only the default port may be swapped for a free one; a port you chose is a promise.
    fallbackToFreePort: values.port === undefined,
    // Joining from the page installs the lane check, which runs this same script.
    cliPath: thisCli(),
    onStop: () => stopAsked(),
  });
  await saveBoardInfo(repo, { url: server.url, token: server.token });

  say(`stayonlane UI for ${snapshot.project}: ${server.url}`);
  say('It runs on this computer only. Press Ctrl+C to stop it.');
  if (!values['no-open']) {
    openBrowser(server.url);
  }

  await Promise.race([
    asked,
    untilStopped(),
    ...(values.background ? [untilUnused(server, repo.root)] : []),
  ]);
  await forgetBoardInfo(repo, server.url);
  await server.close();
  say('Stopped.');
}

function parsePort(text: string): number {
  const port = Number(text);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new UsageError(
      `"${text}" isn't a port number (0 to 65535).`,
      `stayonlane ui --port ${DEFAULT_PORT}`,
    );
  }
  return port;
}

/** Resolves when you press Ctrl+C (SIGINT) or the system asks us to stop. */
function untilStopped(): Promise<void> {
  return new Promise((resolve) => {
    process.once('SIGINT', () => resolve());
    process.once('SIGTERM', () => resolve());
  });
}

/** Resolves when nobody has used the board for a long time, or the project is gone. */
function untilUnused(server: UiServer, folder: string): Promise<void> {
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      const unused = Date.now() - server.lastRequestAt() > UNUSED_MS;
      void access(folder)
        .then(() => unused)
        .catch(() => true)
        .then((stop) => {
          if (stop) {
            clearInterval(timer);
            resolve();
          }
        });
    }, LOOK_EVERY_MS);
    // While the board runs, its server keeps the program alive. Once that's
    // stopped, this timer shouldn't: the program stayed in memory for hours.
    timer.unref();
  });
}
