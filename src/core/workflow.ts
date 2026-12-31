// The GitHub workflow that runs `stayonlane ci` on every push (docs/SPEC.md
// section 18.6). It's a generated file, ours whole: computed from team.yml.

import type { Settings } from './team.js';

export const WORKFLOW_FILE = '.github/workflows/stayonlane.yml';

/** The first line, so we know the file is ours to replace or remove. */
export const WORKFLOW_HEADER = '# stayonlane: generated from .team/team.yml; edit that instead';

/**
 * Teams that chose a size (every team from 0.3 on) get checks on push. An
 * older team keeps working as it did, until it sets one.
 */
export function wantsWorkflow(settings: Settings): boolean {
  return settings.size !== null;
}

/** The workflow for these settings, run with stayonlane `version` (major.minor is kept). */
export function workflowText(settings: Settings, version: string): string {
  const [major = '0', minor = '0'] = version.split('.');
  // "0.3" picks up every 0.3.x fix. A beta isn't in that range: "beta" is
  // npm's tag for the newest one, so a fixed beta reaches the check too.
  const pin = version.includes('-') ? 'beta' : `${major}.${minor}`;
  // A team that runs stayonlane from its own checkout (like stayonlane's own
  // repo) builds it first; everyone else gets it from npm.
  const run = settings.command.startsWith('npx ')
    ? [`      - run: npx --yes stayonlane@${pin} ci`]
    : ['      - run: npm ci', '      - run: npm run build', `      - run: ${settings.command} ci`];
  return [
    WORKFLOW_HEADER,
    'name: stayonlane',
    'on:',
    '  push:',
    `    branches: ['lanes/**', '${settings.mainBranch}']`,
    'permissions:',
    '  contents: write',
    'concurrency:',
    '  group: stayonlane-${{ github.ref }}',
    'jobs:',
    '  check:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v7',
    '        with:',
    '          fetch-depth: 0',
    '      - uses: actions/setup-node@v7',
    '        with:',
    '          node-version: lts/*',
    ...run,
    '',
  ].join('\n');
}
