// Opens the board without anyone asking for it (docs/SPEC.md section 19.3):
// when a plan waits for an OK, and when someone joins. An AI usually runs
// these commands, so it's also told to say that the board is there.

import type { Repo } from '../core/repo.js';
import { ensureBoard } from '../ui/board-process.js';
import { openBrowser } from '../ui/open-browser.js';
import { thisCli } from './commands/hooks.js';
import { say } from './output.js';
import { canAsk } from './prompt.js';

/**
 * STAYONLANE_BROWSER=off: no server and no browser (tests, scripts).
 * STAYONLANE_BROWSER=server: the server, but no browser window.
 */
function browserSetting(): 'on' | 'server' | 'off' {
  const value = process.env.STAYONLANE_BROWSER;
  if (value === 'off' || (process.env.CI && value !== 'server')) {
    return 'off';
  }
  return value === 'server' ? 'server' : 'on';
}

/** Opens the board and says so. Null when it can't be opened here: it says how to instead. */
export async function openBoard(
  repo: Repo,
  command: string,
  about: string,
): Promise<string | null> {
  const setting = browserSetting();
  const board = setting === 'off' ? null : await ensureBoard(repo, thisCli());
  if (board === null) {
    say(`See your team's board in your browser:  ${command} ui`);
    return null;
  }
  if (setting === 'on' && !board.pageOpen) {
    openBrowser(board.url);
  }
  say(`Your team's board is open in your browser: ${board.url}`);
  if (!canAsk()) {
    // Our output goes to the AI, and in the trials it kept this to itself.
    say(`Tell your person it's there: ${about}`);
  }
  return board.url;
}
