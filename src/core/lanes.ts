// Lanes are defined by path globs like "src/auth/**" (docs/SPEC.md section 9).

import path from 'node:path';
import type { Lane, Team } from './team.js';

/** The part of a glob before any wildcard: "src/auth/**" -> "src/auth/". */
export function literalPrefix(glob: string): string {
  const wildcard = glob.search(/[*?[{]/);
  return wildcard === -1 ? glob : glob.slice(0, wildcard);
}

/**
 * True if two globs could match the same file. We compare their fixed
 * prefixes: if one is inside the other, they may overlap. It can be cautious
 * (warn when they don't really overlap), which is fine for a warning.
 */
export function globsMayOverlap(a: string, b: string): boolean {
  const prefixA = literalPrefix(a);
  const prefixB = literalPrefix(b);
  return prefixA.startsWith(prefixB) || prefixB.startsWith(prefixA);
}

/** Existing lanes whose paths may overlap with `paths`. */
export function overlappingLanes(lanes: Lane[], paths: string[]): Lane[] {
  return lanes.filter((lane) =>
    lane.paths.some((existing) => paths.some((candidate) => globsMayOverlap(existing, candidate))),
  );
}

/**
 * The warning for a new lane whose paths may overlap `other`. `file` is where
 * the leader would fix it: team.yml, or the plan being checked.
 */
export function overlapWarning(laneId: string, other: Lane, file: string): string {
  return (
    `lane ${laneId} may overlap lane ${other.id} (${other.paths.join(', ')}). ` +
    `Files in both would belong to both lanes; adjust the paths in ${file} if that's not intended.`
  );
}

/** The warning when a task goes to someone who doesn't own its lane, or null if they do. */
export function notOwnerWarning(lane: Lane, memberId: string, file: string): string | null {
  if (lane.owners.includes(memberId)) {
    return null;
  }
  return (
    `${memberId} doesn't own lane ${lane.id}, so their commits there will count as outside their lane. ` +
    `To make them an owner, add them to "owners" of lane ${lane.id} in ${file}.`
  );
}

/** Every lane whose globs match a repo path (POSIX, relative to the root). */
export function lanesForPath(team: Team, file: string): Lane[] {
  return team.config.lanes.filter((lane) =>
    lane.paths.some((glob) => path.posix.matchesGlob(file, glob)),
  );
}

/**
 * "src/{pages,components}/**" -> ["src/pages/**", "src/components/**"].
 * Our lane globs may use braces (Node's matchesGlob understands them), but
 * CODEOWNERS and Antigravity's globs aren't documented to, so the files we
 * generate for them get each pattern written out. Nested and repeated groups
 * work; a brace with no comma inside ("{x}") is left as it is.
 */
export function expandBraces(glob: string): string[] {
  const open = glob.indexOf('{');
  if (open === -1) {
    return [glob];
  }
  let depth = 0;
  let close = -1;
  const commas: number[] = [];
  for (let index = open; index < glob.length; index++) {
    const char = glob[index];
    if (char === '{') {
      depth++;
    } else if (char === '}') {
      depth--;
      if (depth === 0) {
        close = index;
        break;
      }
    } else if (char === ',' && depth === 1) {
      commas.push(index);
    }
  }
  if (close === -1 || commas.length === 0) {
    return [glob];
  }
  const head = glob.slice(0, open);
  const tail = glob.slice(close + 1);
  const bounds = [open, ...commas, close];
  const options = bounds.slice(0, -1).map((start, i) => glob.slice(start + 1, bounds[i + 1]));
  return options.flatMap((option) => expandBraces(head + option + tail));
}
