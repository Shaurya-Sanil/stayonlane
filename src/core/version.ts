// Our own version, from package.json, for the workflow file (which runs the
// same major.minor version of stayonlane on GitHub).

import { readFileSync } from 'node:fs';

export function packageVersion(): string {
  // This file runs from dist/core/ (built) or src/core/ (tests): both are two
  // folders below the project root, where package.json lives.
  const url = new URL('../../package.json', import.meta.url);
  return (JSON.parse(readFileSync(url, 'utf8')) as { version: string }).version;
}
