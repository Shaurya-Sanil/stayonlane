// Makes every git command in the tests ignore this computer's git settings.
// Without this, a developer's global config (commit signing, autocrlf, hooks,
// default branch names...) could change how tests behave or make them fail.
// Child processes inherit process.env, so the built CLI is isolated too.

import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const configDir = mkdtempSync(path.join(os.tmpdir(), 'sil-gitconfig-'));
const emptyGlobalConfig = path.join(configDir, 'gitconfig');
writeFileSync(emptyGlobalConfig, '');

process.env.GIT_CONFIG_GLOBAL = emptyGlobalConfig;
process.env.GIT_CONFIG_NOSYSTEM = '1';
// Never wait for a password prompt in tests.
process.env.GIT_TERMINAL_PROMPT = '0';

// The CLI adds color only on a terminal, and tests read its output through a
// pipe, so they get plain text: unless something (a CI setting, or a test
// runner) sets FORCE_COLOR. Color tests set it themselves (test/color.test.ts).
delete process.env.FORCE_COLOR;
// New teams run "npx stayonlane", whatever version (a beta, say) is being tested.
process.env.STAYONLANE_COMMAND = 'npx stayonlane';
// Tests never open a browser or leave a board running (src/cli/open-board.ts).
process.env.STAYONLANE_BROWSER = 'off';
delete process.env.NO_COLOR;
delete process.env.NODE_DISABLE_COLORS;
