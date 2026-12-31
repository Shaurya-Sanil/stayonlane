// Our own version, from package.json, for the workflow file (which runs the
// same major.minor version of stayonlane on GitHub).

import { readFileSync } from 'node:fs';

export function packageVersion(): string {
  // This file runs from dist/core/ (built) or src/core/ (tests): both are two
  // folders below the project root, where package.json lives.
  const url = new URL('../../package.json', import.meta.url);
  return (JSON.parse(readFileSync(url, 'utf8')) as { version: string }).version;
}

/** Is this a beta (0.3.0-beta.0)? A beta is published under npm's "beta" tag. */
export function isBeta(version: string = packageVersion()): boolean {
  return version.includes('-');
}

/**
 * How a new team runs stayonlane. Plain npx gets the last real release, so a
 * team set up by a beta runs "npx stayonlane@beta": every AI in the group then
 * runs the newest beta. STAYONLANE_COMMAND overrides it (the tests use it, so
 * their expected output doesn't change with each beta).
 */
export function newTeamCommand(): string {
  const override = process.env.STAYONLANE_COMMAND;
  if (override !== undefined && override !== '') {
    return override;
  }
  return isBeta() ? 'npx stayonlane@beta' : 'npx stayonlane';
}
