// What changed in the team's shared files between two commits of main: rules,
// contracts, lanes, members, project docs. Part of the team news
// (docs/SPEC.md section 17). Task files are described from the board instead.

import { changedSections } from '../changes.js';
import { git, readBlobs } from '../git.js';
import { CONTRACTS_DIR, RULES_FILE, TEAM_DIR, TEAM_FILE } from '../paths.js';
import type { Repo } from '../repo.js';
import { parseTeamConfig } from '../team.js';

export interface FileChange {
  status: string;
  path: string;
}

/** Files under .team/ that changed on main between two commits. */
export async function mainFileChanges(
  repo: Repo,
  oldRev: string | null,
  newRev: string | null,
): Promise<FileChange[]> {
  if (oldRev === null || newRev === null || oldRev === newRev) {
    return [];
  }
  const { stdout } = await git(repo.root, [
    'diff',
    '--name-status',
    '--no-renames',
    '-z',
    oldRev,
    newRev,
    '--',
    `${TEAM_DIR}/`,
  ]);
  // -z output is "status NUL path NUL status NUL path NUL ...".
  const fields = stdout.split('\0').filter((field) => field !== '');
  const changes: FileChange[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    changes.push({ status: fields[i] ?? '', path: fields[i + 1] ?? '' });
  }
  return changes;
}

/** Lines about the shared files: rules, contracts, lanes, members, project docs. */
export async function describeFileChanges(
  repo: Repo,
  files: FileChange[],
  oldRev: string | null,
  newRev: string | null,
): Promise<string[]> {
  if (files.length === 0 || oldRev === null || newRev === null) {
    return [];
  }
  const specs = [RULES_FILE, TEAM_FILE].flatMap((file) => [
    `${oldRev}:${file}`,
    `${newRev}:${file}`,
  ]);
  const blobs = await readBlobs(repo.root, specs);
  const text = (rev: string, file: string) => blobs.get(`${rev}:${file}`) ?? '';

  const lines: string[] = [];
  for (const { status, path } of files) {
    const name = path.slice(`${TEAM_DIR}/`.length);
    if (path === RULES_FILE) {
      const sections = changedSections(text(oldRev, path), text(newRev, path));
      lines.push(sections.length > 0 ? `RULES.md (${sections.join(', ')})` : 'RULES.md');
    } else if (path === TEAM_FILE) {
      lines.push(...describeTeamFile(text(oldRev, path), text(newRev, path)));
    } else if (path.startsWith(`${CONTRACTS_DIR}/`) && path.endsWith('.md')) {
      const contract = path.slice(`${CONTRACTS_DIR}/`.length, -'.md'.length);
      lines.push(
        status === 'A'
          ? `new contract ${contract}`
          : status === 'D'
            ? `contract ${contract} removed`
            : `contract ${contract} changed`,
      );
    } else if (name.startsWith('members/') && status === 'A') {
      lines.push(`new member ${name.slice('members/'.length).replace(/\.yml$/, '')}`);
    } else if (name === 'PROJECT.md' || name === 'ARCHITECTURE.md') {
      lines.push(`${name} changed`);
    }
    // Task files are described from the board instead.
  }
  return lines;
}

/** New, removed or changed lanes; anything else in team.yml is "team settings". */
function describeTeamFile(oldText: string, newText: string): string[] {
  try {
    const before = parseTeamConfig(oldText);
    const after = parseTeamConfig(newText);
    const oldLanes = new Map(before.lanes.map((lane) => [lane.id, JSON.stringify(lane)]));
    const lines: string[] = [];
    for (const lane of after.lanes) {
      const old = oldLanes.get(lane.id);
      if (old === undefined) {
        lines.push(`new lane ${lane.id}`);
      } else if (old !== JSON.stringify(lane)) {
        lines.push(`lane ${lane.id} changed`);
      }
    }
    const newIds = new Set(after.lanes.map((lane) => lane.id));
    lines.push(
      ...[...oldLanes.keys()].filter((id) => !newIds.has(id)).map((id) => `lane ${id} removed`),
    );
    // Everything but the lanes (those were described above).
    const rest = (config: typeof before) => JSON.stringify({ ...config, lanes: [] });
    if (rest(before) !== rest(after)) {
      lines.push('team settings changed (team.yml)');
    }
    return lines;
  } catch {
    return ['team.yml changed'];
  }
}
