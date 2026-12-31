// The actions behind the page's buttons (docs/SPEC.md section 12.3). Each one
// calls the same core function as its CLI command, so it makes the same
// commit and gives the same errors. Then we describe what happened in the
// CLI's words, as plain data the page can show.

import { LanesError } from '../core/errors.js';
import { describeMainCheck } from '../core/git-help.js';
import { describeAccepted, describeAsked } from '../core/inbox.js';
import { finishTask, type DoneResult } from '../core/ops/done.js';
import { AI_HOOKS_APPROVE, describeAiHooks, installAiHooks } from '../core/ops/ai-hooks.js';
import { hookLine, installHook } from '../core/ops/hooks.js';
import {
  acceptItem,
  declineItem,
  propose,
  request,
  talkAboutItem,
  type InboxChange,
} from '../core/ops/inbox.js';
import { joinTeam, type JoinResult } from '../core/ops/join.js';
import { approvePlan, askForPlanChange } from '../core/ops/plan.js';
import { askForReport } from '../core/ops/project-report.js';
import { newRound, pickPrototype } from '../core/ops/prototype.js';
import { addLane, addMember, assignTask, newTask, type LeaderResult } from '../core/ops/leader.js';
import { startOwn, startTask, type StartResult } from '../core/ops/start.js';
import { syncRepo, type SyncResult } from '../core/ops/sync.js';
import { workingTree, type Repo } from '../core/repo.js';
import type { TeamChangeOutcome } from '../core/team-commit.js';
import { displayName, loadTeam } from '../core/team.js';
import type { ActionNote, ActionResult } from './api-types.js';

/** Which action a POST asks for, read from its path. */
export type Action =
  | { kind: 'new-task' }
  | { kind: 'assign' | 'start' | 'done'; taskId: string }
  | { kind: 'add-member' }
  | { kind: 'add-lane' }
  | { kind: 'sync' }
  | { kind: 'inbox-add' }
  | { kind: 'join' }
  | { kind: 'accept' | 'decline' | 'talk'; itemId: string }
  | { kind: 'new-round' }
  | { kind: 'approve-plan' }
  | { kind: 'change-plan' }
  | { kind: 'ask-report' }
  | { kind: 'start-own' }
  | { kind: 'pick'; slug: string };

/** What the server knows that a request doesn't say. */
export interface ActionEnv {
  /** The stayonlane script, for the lane check `join` installs (null in tests). */
  cliPath: string | null;
}

export function matchAction(pathname: string): Action | null {
  switch (pathname) {
    case '/api/tasks':
      return { kind: 'new-task' };
    case '/api/members':
      return { kind: 'add-member' };
    case '/api/lanes':
      return { kind: 'add-lane' };
    case '/api/sync':
      return { kind: 'sync' };
    case '/api/inbox':
      return { kind: 'inbox-add' };
    case '/api/join':
      return { kind: 'join' };
    case '/api/prototypes':
      return { kind: 'new-round' };
    case '/api/plan/approve':
      return { kind: 'approve-plan' };
    case '/api/plan/change':
      return { kind: 'change-plan' };
    case '/api/report':
      return { kind: 'ask-report' };
    case '/api/own':
      return { kind: 'start-own' };
  }
  const round = /^\/api\/prototypes\/([a-z0-9][a-z0-9-]*)\/pick$/.exec(pathname);
  if (round?.[1]) {
    return { kind: 'pick', slug: round[1] };
  }
  // Item ids are file names we made: lowercase letters, digits and dashes.
  const item = /^\/api\/inbox\/([a-z0-9][a-z0-9-]*)\/(accept|decline|talk)$/.exec(pathname);
  if (item?.[1] && (item[2] === 'accept' || item[2] === 'decline' || item[2] === 'talk')) {
    return { kind: item[2], itemId: item[1] };
  }
  const task = /^\/api\/tasks\/(T-\d{3,})\/(assign|start|done)$/.exec(pathname);
  if (task?.[1] && (task[2] === 'assign' || task[2] === 'start' || task[2] === 'done')) {
    return { kind: task[2], taskId: task[1] };
  }
  return null;
}

/** An AI can't be woken up from here: it hears about a button with your next message. */
const YOUR_AI_KNOWS =
  'If your AI is waiting, it goes on by itself. If not, send it any message, like "go on".';

/** Runs one action. `body` is the JSON the page sent (see api-types.ts). */
export async function runAction(
  repo: Repo,
  action: Action,
  body: unknown,
  env: ActionEnv = { cliPath: null },
): Promise<ActionResult> {
  const input = new Input(body);
  // For the "Fix:" hints: how to run stayonlane in this repo.
  const { command } = (await loadTeam(workingTree(repo))).config.settings;

  switch (action.kind) {
    case 'new-task': {
      const owner = input.optionalText('owner');
      const goal = input.optionalText('goal');
      const result = await newTask(repo, {
        // Core checks the title itself (1-80 characters), like the CLI's.
        title: input.text('title'),
        lane: input.requiredText('lane', 'the lane'),
        dependsOn: input.list('dependsOn'),
        ...(owner !== undefined && { owner }),
        ...(goal !== undefined && { goal }),
      });
      return teamChange(`Created ${result.id}: ${result.file}`, result, command);
    }
    case 'assign': {
      const member = input.requiredText('member', 'who to assign it to');
      const result = await assignTask(repo, {
        taskId: action.taskId,
        memberId: member,
        force: input.flag('force'),
      });
      return teamChange(`Assigned ${action.taskId} to ${member}.`, result, command);
    }
    case 'add-member': {
      const id = input.requiredText('id', 'the member id');
      const github = input.optionalText('github');
      const result = await addMember(repo, {
        id,
        name: input.requiredText('name', 'their name'),
        leader: input.flag('leader'),
        ...(github !== undefined && { github }),
      });
      return teamChange(`Added ${id}.`, result, command);
    }
    case 'add-lane': {
      const id = input.requiredText('id', 'the lane id');
      const notes = input.optionalText('notes');
      const result = await addLane(repo, {
        id,
        paths: input.list('paths'),
        owners: input.list('owners'),
        ...(notes !== undefined && { notes }),
      });
      return teamChange(`Added lane ${id}.`, result, command);
    }
    case 'start':
      return describeStart(await startTask(repo, action.taskId));
    case 'start-own':
      return describeStart(await startOwn(repo, input.text('what'), input.optionalText('lane')));
    case 'done':
      return describeDone(await finishTask(repo, { taskId: action.taskId, openPr: true }));
    case 'sync':
      return describeSync(await syncRepo(repo));
    case 'inbox-add': {
      const kind = input.text('kind');
      const lane = input.optionalText('lane');
      const details = input.optionalText('details');
      const extra = { ...(details !== undefined && { details }) };
      if (kind === 'request') {
        const change = await request(repo, {
          lane: input.requiredText('lane', 'the lane to ask'),
          title: input.text('title'),
          ...extra,
        });
        return describeSent(change);
      }
      if (kind !== 'idea') {
        throw unreadable('"kind" should be idea or request');
      }
      const change = await propose(repo, {
        title: input.text('title'),
        ...(lane !== undefined && { lane }),
        ...extra,
      });
      return describeSent(change);
    }
    case 'accept': {
      const owner = input.optionalText('owner');
      const lane = input.optionalText('lane');
      const accepted = await acceptItem(repo, {
        item: action.itemId,
        ...(owner !== undefined && { owner }),
        ...(lane !== undefined && { lane }),
      });
      const described = teamChange(
        `Accepted ${accepted.item.id}: it's now ${accepted.taskId} (${accepted.taskFile}).`,
        accepted,
        command,
      );
      described.details.unshift(
        describeAccepted(accepted.team, accepted.item, accepted.owner, accepted.lane),
      );
      return described;
    }
    case 'join':
      return joinFromPage(repo, input, env, command);
    case 'decline': {
      const reason = input.optionalText('reason');
      const declined = await declineItem(repo, {
        item: action.itemId,
        ...(reason !== undefined && { reason }),
      });
      return teamChange(`Declined ${declined.item.id}: it's out of the inbox.`, declined, command);
    }
    case 'talk': {
      const note = input.optionalText('note');
      const talked = await talkAboutItem(repo, {
        item: action.itemId,
        ...(note !== undefined && { note }),
      });
      const name = displayName(talked.team, talked.item.from);
      const described = teamChange(
        `Told ${name} you want to talk about "${talked.item.title}" first.`,
        talked,
        command,
      );
      described.details.push('When you two agree, answer it on the Ideas page.');
      return described;
    }
    case 'new-round': {
      const brief = input.optionalText('brief');
      const members = input.list('members');
      const started = await newRound(repo, {
        // Core checks the title (1-60 characters) and the brief, like the CLI's.
        title: input.text('title'),
        ...(brief !== undefined && { brief }),
        ...(members.length > 0 && { members }),
      });
      const tasks = started.tasks
        .map((task) => `${task.id} ${displayName(started.team, task.member)}`)
        .join(', ');
      const described = teamChange(
        `Started the prototype round "${started.round.title}": ${tasks}.`,
        started,
        command,
      );
      described.details.push(
        'Each person says "work on my part" to their AI: it starts its task and builds only in its folder.',
      );
      return described;
    }
    case 'approve-plan': {
      const approved = await approvePlan(repo, input.requiredText('key', 'the plan you read'));
      if (approved.outcome === null) {
        return result('Nothing applied.');
      }
      const described = teamChange(
        'The plan is on.',
        { outcome: approved.outcome, warnings: [] },
        command,
      );
      described.details.push(YOUR_AI_KNOWS);
      return described;
    }
    case 'change-plan': {
      await askForPlanChange(repo, input.text('text'));
      const described = result('Sent to your AI.');
      described.details.push('The new plan shows up here when it has changed it.', YOUR_AI_KNOWS);
      return described;
    }
    case 'ask-report': {
      await askForReport(repo);
      const described = result('Your AI makes the report next.');
      described.details.push(YOUR_AI_KNOWS);
      return described;
    }
    case 'pick': {
      const member = input.requiredText('member', 'whose prototype');
      const picked = await pickPrototype(repo, {
        slug: action.slug,
        member,
        why: input.text('why'),
      });
      const described = teamChange(
        `Picked ${displayName(picked.team, member)}'s prototype as the team's direction.`,
        picked,
        command,
      );
      described.details.push(
        "Every teammate's brief now says to follow it, after their next sync.",
      );
      return described;
    }
  }
}

/**
 * `join` from the page: link this computer's git email to a member, or add
 * yourself, then install the lane check, as the CLI's join does.
 */
async function joinFromPage(
  repo: Repo,
  input: Input,
  env: ActionEnv,
  command: string,
): Promise<ActionResult> {
  const member = input.optionalText('member');
  const name = input.optionalText('name');
  if ((member === undefined) === (name === undefined)) {
    throw new LanesError(
      'pick who you are, or type your name if you are not on the list.',
      'pick yourself in "Which one are you?", then try again',
    );
  }
  const joined = await joinTeam(
    repo,
    member !== undefined ? { memberId: member } : { newMember: { name: name ?? '' } },
  );
  const headlines: Record<JoinResult['kind'], string> = {
    'already-linked': `You're already linked as ${joined.member.name}. Nothing to change.`,
    linked: `Welcome, ${joined.member.name}! This computer's git email is now linked to you.`,
    created: `Welcome, ${joined.member.name}! You're on the team as ${joined.member.id}.`,
  };
  const described =
    joined.outcome === null
      ? result(headlines[joined.kind])
      : teamChange(headlines[joined.kind], { outcome: joined.outcome, warnings: [] }, command);
  described.warnings.push(...joined.warnings.map((warning) => note(warning)));
  await installCheck(repo, env, command, described);
  await installAiNews(repo, env, command, described);
  return described;
}

/** The lane check `join` installs; a problem with it is a warning, not a failed join. */
async function installCheck(
  repo: Repo,
  env: ActionEnv,
  command: string,
  described: ActionResult,
): Promise<void> {
  const later = `${command} hooks install`;
  if (env.cliPath === null) {
    described.warnings.push(note("the lane check isn't installed in this clone yet.", later));
    return;
  }
  try {
    const { result: installed } = await installHook(repo, env.cliPath, command);
    if (installed === 'installed' || installed === 'updated') {
      described.details.push(
        "Installed the lane check: before each commit, it warns if you change someone else's lane.",
      );
    } else if (installed === 'foreign') {
      described.warnings.push(
        note(
          "you already have a commit-msg hook, so stayonlane didn't touch it and commits aren't checked against the lanes.",
          `add this line to that hook to check them too: ${hookLine(env.cliPath)}`,
        ),
      );
    }
  } catch (error) {
    described.warnings.push(
      note(
        `couldn't install the lane check: ${error instanceof Error ? error.message : String(error)}`,
        later,
      ),
    );
  }
}

/** Sets up the AI tools to get the team news by themselves, like the CLI's join. */
async function installAiNews(
  repo: Repo,
  env: ActionEnv,
  command: string,
  described: ActionResult,
): Promise<void> {
  if (env.cliPath === null) {
    return; // installCheck already said how to install both.
  }
  try {
    const { ready, problems } = describeAiHooks(await installAiHooks(repo, env.cliPath), command);
    if (ready !== null) {
      described.details.push(
        `Your AI gets team news by itself now, in ${ready}.`,
        AI_HOOKS_APPROVE,
      );
    }
    described.warnings.push(...problems.map(({ message, fix }) => note(message, fix)));
  } catch (error) {
    described.warnings.push(
      note(
        `couldn't set up the team news for your AI: ${error instanceof Error ? error.message : String(error)}`,
        `${command} hooks install`,
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Reading the request

/**
 * The fields of the JSON the page sent. A field of the wrong type means the
 * page is out of date (or not ours), so the fix is to reload it.
 */
class Input {
  private readonly fields: Record<string, unknown>;

  constructor(body: unknown) {
    this.fields =
      typeof body === 'object' && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
  }

  /** Text that must be sent, possibly empty (core explains what's wrong with it). */
  text(name: string): string {
    const value = this.fields[name];
    if (typeof value !== 'string') {
      throw unreadable(`"${name}" should be text`);
    }
    return value.trim();
  }

  /** Text someone has to fill in, like a required argument in the CLI. */
  requiredText(name: string, what: string): string {
    const value = this.optionalText(name);
    if (value === undefined) {
      throw new LanesError(`${what} is missing.`, `fill in ${what}, then try again`);
    }
    return value;
  }

  /** Text that may be left out; blank counts as left out. */
  optionalText(name: string): string | undefined {
    const value = this.fields[name];
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value !== 'string') {
      throw unreadable(`"${name}" should be text`);
    }
    return value.trim() === '' ? undefined : value.trim();
  }

  list(name: string): string[] {
    const value = this.fields[name];
    if (value === undefined || value === null) {
      return [];
    }
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
      throw unreadable(`"${name}" should be a list of text`);
    }
    return (value as string[]).map((item) => item.trim()).filter((item) => item !== '');
  }

  flag(name: string): boolean {
    const value = this.fields[name];
    if (value === undefined || value === null) {
      return false;
    }
    if (typeof value !== 'boolean') {
      throw unreadable(`"${name}" should be true or false`);
    }
    return value;
  }
}

function unreadable(problem: string): LanesError {
  return new LanesError(
    `the page sent something stayonlane can't read (${problem}).`,
    'reload the page that `stayonlane ui` opened',
  );
}

// ---------------------------------------------------------------------------
// Describing what happened (the same words as src/cli/commands/*)

function result(message: string): ActionResult {
  return { message, details: [], warnings: [], link: null };
}

function note(message: string, fix: string | null = null): ActionNote {
  return { message: capitalize(message), fix };
}

/** Where a team change went (docs/SPEC.md section 5.2), like the CLI's reportTeamChange. */
/** After asking: who answers, and that the answer comes back by itself. */
function describeSent(change: InboxChange): ActionResult {
  const { done, next } = describeAsked(change.team, change.item);
  const described = teamChange(done, change, change.command);
  described.details.push(next);
  return described;
}

function teamChange(message: string, change: LeaderResult, command: string): ActionResult {
  const described = result(message);
  const outcome: TeamChangeOutcome = change.outcome;
  switch (outcome.kind) {
    case 'pushed':
      described.details.push('Shared with the team (pushed to main).');
      break;
    case 'saved-locally':
      described.warnings.push(
        note(
          `saved on this computer only: ${outcome.reason}.`,
          outcome.reason === 'no remote'
            ? `git remote add origin <your GitHub repo URL>, then: ${command} sync`
            : `${command} sync   (shares it once the remote is reachable)`,
        ),
      );
      break;
    case 'pull-request':
      described.details.push(`Main is protected, so this change is on branch ${outcome.branch}.`);
      if (outcome.url) {
        described.link = { url: outcome.url, label: 'Open a pull request to share it' };
      } else {
        described.details.push(`Open a pull request from ${outcome.branch} into main to share it.`);
      }
      break;
    case 'no-change':
      described.details.push('Nothing to change: it was already like that.');
      break;
  }
  described.warnings.push(...change.warnings.map((warning) => note(warning)));
  return described;
}

function describeStart(start: StartResult): ActionResult {
  const { task, branch, settings } = start;
  const name = `${task.id} ${task.title}`;
  const headlines: Record<StartResult['kind'], string> = {
    started: `Started ${name} on branch ${branch}.`,
    'taken-over': `Took over ${name} (your leader assigned it to you) on branch ${branch}.`,
    switched: `${name} is already yours. Switched to ${branch}.`,
    'already-on-it': `You're already on ${branch} (${name}).`,
  };
  const described = result(headlines[start.kind]);
  if (start.carriedChanges) {
    described.details.push(`Your uncommitted changes came along to ${branch}.`);
  }
  if (start.push?.ok) {
    described.details.push(`Your teammates can see your claim (pushed ${branch}).`);
  } else if (start.push) {
    described.warnings.push(
      note(
        `your claim is saved on this computer only: ${start.push.reason}.`,
        start.push.reason === 'no remote'
          ? `git remote add origin <your GitHub repo URL>, then: git push -u origin ${branch}`
          : `git push -u ${settings.remote} ${branch}   (once you're online)`,
      ),
    );
  }
  described.details.push(
    `Commit your work as "${task.id}: <what you did>". When it's finished, press Done.`,
  );
  described.warnings.push(...start.warnings.map((warning) => note(warning)));
  return described;
}

function describeDone(done: DoneResult): ActionResult {
  const { task, branch, settings, pr } = done;
  const described = result(
    done.committed
      ? `Marked ${task.id} ${task.title} as done (moved to .team/archive/).`
      : `${task.id} ${task.title} was already marked done on this branch.`,
  );
  if (done.push.ok) {
    described.details.push(`Pushed ${branch}.`);
  } else {
    described.warnings.push(
      note(
        `couldn't push ${branch}: ${done.push.reason}.`,
        `git push -u ${settings.remote} ${branch}, then press Done again`,
      ),
    );
  }
  switch (pr.kind) {
    case 'created':
      described.link = { url: pr.url, label: 'Open the pull request' };
      break;
    case 'already-open':
      if (pr.url) {
        described.link = { url: pr.url, label: 'Open the pull request' };
      }
      break;
    case 'compare':
      described.link = { url: pr.url, label: 'Create the pull request' };
      break;
    case 'manual':
      described.details.push(`Open a pull request from ${branch} into ${settings.mainBranch}.`);
      break;
    case 'skipped':
      break;
  }
  if (pr.kind !== 'skipped') {
    described.details.push(`When it's merged, ${task.id} counts as done for everyone.`);
  }
  described.warnings.push(...done.warnings.map((warning) => note(warning)));
  const conflict = done.main && describeMainCheck(done.main, 'press Done again').warning;
  if (conflict) {
    described.warnings.push(note(conflict.message, conflict.fix));
  }
  return described;
}

function describeSync(sync: SyncResult): ActionResult {
  const { main, settings } = sync;
  if (sync.offlineReason !== null) {
    // Nothing was synced, so it's an error, as in the CLI.
    throw new LanesError(
      `couldn't sync: ${sync.offlineReason}.`,
      sync.offlineReason === 'no remote'
        ? 'git remote add origin <your GitHub repo URL>, then sync again'
        : 'check your internet connection, then sync again',
    );
  }
  const branch = settings.mainBranch;
  const commits = (count: number) => `${count} commit${count === 1 ? '' : 's'}`;
  let described: ActionResult;
  switch (main.kind) {
    case 'up-to-date':
      described = result(`Your ${branch} is up to date.`);
      break;
    case 'fast-forwarded':
      described = result(`Updated your ${branch} (${commits(main.commits)} from your team).`);
      break;
    case 'pushed':
      described = result(
        `Shared your saved team changes (${commits(main.commits)} pushed to ${branch}).`,
      );
      break;
    case 'pull-request':
      described = result(
        `${branch} is protected, so your saved team changes are on branch ${main.branch}.`,
      );
      if (main.url) {
        described.link = { url: main.url, label: 'Open a pull request to share them' };
      } else {
        described.details.push(
          `Open a pull request from ${main.branch} into ${branch} to share them.`,
        );
      }
      break;
    case 'stuck':
      described = result(`Downloaded your team's work, but couldn't update your ${branch}.`);
      described.warnings.push(note(`${main.reason}.`, main.fix));
      break;
  }
  // The page lists these lines under the headline.
  described.details.push(
    ...(sync.changes.length > 0 ? sync.changes : ['Nothing new from your team.']),
  );
  if (sync.taskHints.length > 0) {
    described.warnings.push(
      note(
        sync.taskHints.join(' '),
        `git merge ${settings.remote}/${branch}   (brings main into your branch; a merge, nothing rewritten)`,
      ),
    );
  }
  if (sync.yourBranch !== null) {
    const check = describeMainCheck(sync.yourBranch);
    if (check.note !== null) {
      described.details.push(check.note);
    }
    if (check.warning !== null) {
      described.warnings.push(note(check.warning.message, check.warning.fix));
    }
  }
  return described;
}

/** Core's messages start lowercase, because the CLI prints them after "Error: ". */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
