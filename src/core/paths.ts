// Where things live. Paths in our data are always POSIX ("a/b/c") and
// relative to the repo root, exactly as git prints them. We only convert
// to the OS format (backslashes on Windows) at the moment we touch the disk.

import path from 'node:path';

export const TEAM_DIR = '.team';
export const TEAM_FILE = '.team/team.yml';
export const MEMBERS_DIR = '.team/members';
export const TASKS_DIR = '.team/tasks';
export const ARCHIVE_DIR = '.team/archive';
export const CONTRACTS_DIR = '.team/contracts';
/** The ideas inbox (docs/SPEC.md section 14.5): one file per idea or request. */
export const INBOX_DIR = '.team/inbox';
/** Prototype rounds (docs/SPEC.md section 16): one file per round. */
export const PROTOTYPES_DIR = '.team/prototypes';
export const RULES_FILE = '.team/RULES.md';
export const PROJECT_FILE = '.team/PROJECT.md';
/** Drafts from `stayonlane plan` (docs/SPEC.md section 13): never committed. */
export const PLAN_FILE = '.team/plan.yml';
export const PLAN_REQUEST_FILE = '.team/plan-request.md';
/** The project report your AI wrote (docs/SPEC.md section 19.4), and its draft (never committed). */
export const REPORT_FILE = '.team/REPORT.md';
export const REPORT_DRAFT_FILE = '.team/report-draft.md';
/** Each person's tasks and prompt, at the repo root (docs/SPEC.md section 18.3). */
export const TODO_FILE = 'TODO.md';

/** Turns a repo path like ".team/team.yml" into a full path on this computer. */
export function toDiskPath(repoRoot: string, repoPath: string): string {
  return path.join(repoRoot, ...repoPath.split('/'));
}

/** The member file for a member id, e.g. ".team/members/riya.yml". */
export function memberFile(memberId: string): string {
  return `${MEMBERS_DIR}/${memberId}.yml`;
}
