// The lane rules, and the commit hook's check (docs/SPEC.md section 14.3).
//
// The point is to catch the classic group-project accident early: someone's
// AI "helpfully" edits files in another person's lane, and the other person
// finds out when their code breaks. A lane violation is a warning by default
// (people sometimes have good reasons) and a refusal with `strict: true`.
//
// The hook runs before every commit, so this file imports as little as it
// can: it loads in a moment, and the full `check` (./check.ts) stays apart.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { git } from './git.js';
import { lanesForPath } from './lanes.js';
import { isPrototypeLane } from './prototypes.js';
import { RULES_FILE, TEAM_FILE } from './paths.js';
import { listRefs, workingTree, type Repo } from './repo.js';
import { displayName, loadTeam, type Lane, type Member, type Settings, type Team } from './team.js';
import { taskIdFromName } from './tasks.js';

/** The exit code `check --commit` uses to refuse a commit (docs/SPEC.md section 7). */
export const COMMIT_BLOCKED_EXIT = 3;

/** One problem, with the command (or step) that fixes it. */
export interface Finding {
  message: string;
  fix: string | null;
}

// ---------------------------------------------------------------------------
// Lane rules shared by `check`, the hook and `done`

export interface LaneViolation {
  file: string;
  lane: Lane;
}

/** True if a file is one of the shared files in team.yml (globs allowed). */
export function isShared(team: Team, file: string): boolean {
  return team.config.shared.some((glob) => path.posix.matchesGlob(file, glob));
}

/**
 * Changed files that belong to a lane `memberId` doesn't own. Shared files,
 * .team/ files and files no lane owns are fine: anyone may edit those.
 */
export function laneViolations(team: Team, memberId: string, files: string[]): LaneViolation[] {
  const violations: LaneViolation[] = [];
  for (const file of files) {
    if (file.startsWith('.team/') || isShared(team, file)) {
      continue;
    }
    const lanes = lanesForPath(team, file);
    const first = lanes[0];
    if (first !== undefined && !lanes.some((lane) => lane.owners.includes(memberId))) {
      violations.push({ file, lane: first });
    }
  }
  return violations;
}

/**
 * The second way out of a lane violation: ask the lane for the change. A
 * prototype folder takes no requests: it's one person's take, so you make
 * your own instead.
 */
export function askOwnerFix(command: string, lane: Lane | undefined): string {
  if (lane !== undefined && isPrototypeLane(lane)) {
    return "or leave it: that's their prototype, and yours goes in prototypes/<round>/<your id>/";
  }
  return `or ask the owner: ${command} request ${lane?.id ?? '<lane>'} "<what you need>"`;
}

/** "src/pages/Menu.tsx (lane web, owner Riya)", one per line, at most `max`. */
export function violationLines(team: Team, violations: LaneViolation[], max = 5): string[] {
  const lines = violations.slice(0, max).map(({ file, lane }) => {
    const label = lane.owners.length === 1 ? 'owner' : 'owners';
    const owners = lane.owners.map((id) => displayName(team, id)).join(', ');
    return `  ${file} (lane ${lane.id}, ${label} ${owners})`;
  });
  if (violations.length > max) {
    lines.push(`  ...and ${violations.length - max} more`);
  }
  return lines;
}

/** Changed files that are shared but not mentioned as "shared: <file>" in `messages`. */
export function sharedWithoutNote(team: Team, files: string[], messages: string): string[] {
  const noted = notedSharedFiles(messages);
  return files.filter((file) => isShared(team, file) && !noted.has(file.toLowerCase()));
}

/**
 * The files a message notes as shared. People write one per line, or a list:
 * "shared: CLAUDE.md, package.json" or "(shared: package.json)". Lowercase.
 */
export function notedSharedFiles(messages: string): Set<string> {
  const noted = new Set<string>();
  for (const match of messages.matchAll(/shared:([^\n]*)/gi)) {
    for (const word of (match[1] ?? '').split(/[\s,]+/)) {
      // Drop brackets, quotes and a full stop around the name.
      const file = word.replace(/^[("'`]+/, '').replace(/[)"'`.;:]+$/, '');
      if (file !== '') {
        noted.add(file.toLowerCase());
      }
    }
  }
  return noted;
}

// ---------------------------------------------------------------------------
// The commit hook: `check --commit <message file>`

export interface CommitCheck {
  /** Why nothing was checked (a merge, no team here...), or null. */
  skipped: string | null;
  warnings: Finding[];
  /** With strict: true, the lane violation that refuses the commit. */
  blocked: Finding | null;
}

/** "setup: skeleton": the commit that lays out the project before the first task. */
export function isSetupCommit(subject: string): boolean {
  return subject.startsWith('setup:');
}

/** Files git writes next to the message while a merge, cherry-pick or revert is going on. */
const IN_PROGRESS = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'];

/**
 * Checks a commit that's about to be made. Git runs hooks from the top of the
 * working tree, with the message file inside the git dir, so this needs no
 * `rev-parse`: just two git calls side by side, to stay quick.
 */
export async function checkCommit(root: string, messageFile: string): Promise<CommitCheck> {
  const result: CommitCheck = { skipped: null, warnings: [], blocked: null };
  const gitDir = path.dirname(path.resolve(root, messageFile));
  for (const marker of IN_PROGRESS) {
    if (await exists(path.join(gitDir, marker))) {
      // Merging main brings in everyone's work: that's not you editing their lane.
      result.skipped = `a ${marker.split('_')[0]?.toLowerCase()} is in progress`;
      return result;
    }
  }

  const source = workingTree({ root, commonDir: gitDir, branch: null });
  if ((await source.read(TEAM_FILE)) === null) {
    result.skipped = 'this repo has no stayonlane team';
    return result;
  }
  const [team, email, staged, message, head] = await Promise.all([
    loadTeam(source),
    git(root, ['config', 'user.email'], { allowFailure: true }),
    git(root, ['diff', '--cached', '--name-only', '-z']),
    readFile(path.resolve(root, messageFile), 'utf8'),
    readFile(path.join(gitDir, 'HEAD'), 'utf8').catch(() => ''),
  ]);
  const { command, strict } = team.config.settings;
  const files = staged.stdout.split('\0').filter((file) => file !== '');
  const me = findMember(team, email.stdout.trim().toLowerCase());
  if (me === null) {
    result.warnings.push({
      message:
        "couldn't check this commit against the lanes: your git email isn't linked to a team member.",
      fix: `${command} join`,
    });
    return result;
  }

  const text = messageText(message);
  // The skeleton (docs/SPEC.md section 18.2) is a leader's AI laying out every
  // lane's folder before anyone starts: that's setting up, not editing a lane.
  const settingUp = me.role === 'leader' && isSetupCommit(text);
  const violations = settingUp ? [] : laneViolations(team, me.id, files);
  if (violations.length > 0) {
    const fix =
      `git restore --staged ${violations.map((v) => quoteFile(v.file)).join(' ')}   ` +
      `(keeps your edits, leaves them out of this commit), ${askOwnerFix(command, violations[0]?.lane)}`;
    const what = [
      "this commit changes files in someone else's lane:",
      ...violationLines(team, violations),
    ].join('\n');
    if (strict) {
      result.blocked = { message: `commit blocked: ${what}`, fix };
    } else {
      result.warnings.push({ message: what, fix });
    }
  }

  // The skeleton lays out the shared files too: that's what it's for.
  const unnoted = settingUp ? [] : sharedWithoutNote(team, files, text);
  if (unnoted.length > 0) {
    result.warnings.push({
      message: `this commit changes shared files without a note: ${unnoted.join(', ')}.`,
      fix: `add a line "shared: ${unnoted[0] ?? ''}" to the commit message, so reviewers notice`,
    });
  }

  const taskId = taskIdFromName(head.trim().replace(/^ref: refs\/heads\/lanes\//, ''));
  if (taskId !== null && head.includes('refs/heads/lanes/') && !text.startsWith(`${taskId}:`)) {
    result.warnings.push({
      message: `the commit message doesn't start with the task id ${taskId}.`,
      fix: `start it like: ${taskId}: <what you did>`,
    });
  }

  const leaderOnly = files.filter((file) => isLeaderFile(file, me));
  if (leaderOnly.length > 0 && me.role !== 'leader') {
    result.warnings.push({
      message: `only leaders change ${leaderOnly.join(', ')}.`,
      fix: `git restore --staged ${leaderOnly.map(quoteFile).join(' ')}, then suggest the change: ${command} propose "<what>"`,
    });
  }
  return result;
}

/** The message without git's "# ..." help lines. */
function messageText(message: string): string {
  return message
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();
}

/** Team files only leaders change. Your own member file is fine. */
function isLeaderFile(file: string, me: Member): boolean {
  return (
    file === TEAM_FILE ||
    file === RULES_FILE ||
    file.startsWith('.team/contracts/') ||
    (file.startsWith('.team/members/') && file !== `.team/members/${me.id}.yml`)
  );
}

function findMember(team: Team, email: string): Member | null {
  return email === '' ? null : (team.members.find((m) => m.emails.includes(email)) ?? null);
}

/** Quotes a path for a copy-pasted command if it has spaces. */
function quoteFile(file: string): string {
  return /\s/.test(file) ? `"${file}"` : file;
}

async function exists(file: string): Promise<boolean> {
  try {
    await readFile(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * What your branch changed since it left main: committed files and their
 * messages (one git log), plus anything not committed yet.
 */
export async function branchChanges(
  repo: Repo,
  settings: Settings,
): Promise<{ files: string[]; messages: string }> {
  const mains = await listRefs(repo, [
    `refs/heads/${settings.mainBranch}`,
    `refs/remotes/${settings.remote}/${settings.mainBranch}`,
  ]);
  const [log, status] = await Promise.all([
    // Each commit: \0, its message, \1, then the files it touched. The two
    // marker bytes can't appear in a message, so splitting on them is safe.
    git(repo.root, [
      'log',
      '--no-merges',
      '--format=%x00%B%x01',
      '--name-only',
      'HEAD',
      '--not',
      ...mains.map((ref) => ref.oid),
    ]),
    git(repo.root, ['status', '--porcelain', '-z', '--untracked-files=all']),
  ]);
  const files = new Set<string>();
  const messages: string[] = [];
  for (const block of log.stdout.split('\0').slice(1)) {
    const [message = '', names = ''] = block.split('\u0001');
    messages.push(message);
    names
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .forEach((file) => files.add(file));
  }
  // Entries are "XY path". A rename or copy is followed by its old path as
  // an extra entry, which we skip.
  const entries = status.stdout.split('\0');
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index] ?? '';
    if (entry.length < 4) {
      continue;
    }
    files.add(entry.slice(3));
    if (entry[0] === 'R' || entry[0] === 'C') {
      index++;
    }
  }
  return { files: [...files].sort(), messages: messages.join('\n') };
}
