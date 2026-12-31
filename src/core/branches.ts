// Everyone has one branch: "lanes/<their id>", like lanes/riya
// (docs/SPEC.md section 22.1). They stay on it from task to task, so nobody
// has to think about branches. No imports, so the web page can use it too.

const PREFIX = 'lanes/';

/** Before 0.3.0 every task had its own branch: lanes/T-012-login-page. */
const OLD_TASK_BRANCH = /^lanes\/(T-\d{3,})(?:-|$)/;

/** The branch a person works on. */
export function memberBranch(memberId: string): string {
  return `${PREFIX}${memberId}`;
}

/** Whose branch this is ("lanes/riya" -> "riya"), or null for main and every other branch. */
export function branchMember(branch: string | null): string | null {
  if (branch === null || !branch.startsWith(PREFIX) || OLD_TASK_BRANCH.test(branch)) {
    return null;
  }
  return branch.slice(PREFIX.length);
}

/** The task an old-style branch was for, or null if it isn't one. */
export function oldBranchTask(branch: string): string | null {
  return OLD_TASK_BRANCH.exec(branch)?.[1] ?? null;
}
