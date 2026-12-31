// TODO.md (docs/SPEC.md section 18.3): each person's tasks, and the one prompt
// they paste into their AI. It's a view of main, like the site: written by
// every team change and by `ci` on main, never on a task branch, so two
// people finishing at once can't conflict over it.
//
// Like the other generated files, it's computed only from what's on main (and
// the GitHub link, which is the same from every clone), so it comes out the
// same bytes wherever it's written.

// The one place the minimum Node version lives (see invite.ts for why this import is safe).
import { MIN_NODE_VERSION } from '../cli/node-version.js';
import { readTaskBody } from './brief.js';
import { githubRepoPath } from './github.js';
import { upsertBlock } from './markers.js';
import { ARCHIVE_DIR, TASKS_DIR } from './paths.js';
export { TODO_FILE } from './paths.js';
import { parseTask, taskNumber, type Task } from './tasks.js';
import { displayName, lanesOf, type FileSource, type Member, type Team } from './team.js';

const NOTE = 'generated: edit .team/ instead';

/** The tasks on main: open ones in tasks/, finished ones in archive/. */
export interface MainTasks {
  open: Task[];
  done: Task[];
}

export async function readMainTasks(source: FileSource): Promise<MainTasks> {
  const read = async (dir: string) => {
    const names = (await source.list(dir)).filter((name) => name.endsWith('.md'));
    const texts = await Promise.all(names.map((name) => source.read(`${dir}/${name}`)));
    return names.flatMap((name, index) => {
      const text = texts[index];
      return text === null || text === undefined ? [] : [parseTask(text, `${dir}/${name}`)];
    });
  };
  const [inTasks, archived] = await Promise.all([read(TASKS_DIR), read(ARCHIVE_DIR)]);
  // On main, archive/ means done; a task file in tasks/ may say done too.
  const isDone = (task: Task) => task.status === 'done';
  return {
    open: byNumber(inTasks.filter((task) => !isDone(task))),
    done: byNumber([...archived, ...inTasks.filter(isDone)]),
  };
}

export interface TodoInput {
  team: Team;
  tasks: MainTasks;
  /** The repo's GitHub path ("campus/campus-eats"), or null off GitHub. */
  githubPath: string | null;
}

/** The GitHub path of a remote URL, for TodoInput (null when there's no GitHub remote). */
export function todoGithubPath(remoteUrl: string | null): string | null {
  // Lowercase: GitHub links ignore case, and two clones (or GitHub's runner)
  // may spell the remote differently, but must all write the same TODO.md.
  return remoteUrl === null ? null : (githubRepoPath(remoteUrl)?.toLowerCase() ?? null);
}

/** TODO.md with our block at the top, keeping whatever the team wrote below it. */
export function todoFileText(existing: string | null, input: TodoInput): string {
  return upsertBlock(existing, 'html', NOTE, todoBody(input), 'top');
}

/**
 * GitHub's anchor for a heading: lowercase, spaces become "-", and other
 * punctuation is dropped. A repeated heading gets "-1", "-2"... like GitHub does.
 */
export function headingAnchor(text: string, taken: Map<string, number> = new Map()): string {
  const base = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
  const seen = taken.get(base) ?? 0;
  taken.set(base, seen + 1);
  return seen === 0 ? base : `${base}-${seen}`;
}

/** Each member's anchor in TODO.md, in team order (what `invite` links to). */
export function todoAnchors(team: Team): Map<string, string> {
  const taken = new Map<string, number>();
  // The page's own heading comes first, so a person can't take its anchor.
  headingAnchor(`To do: ${team.config.project}`, taken);
  return new Map(team.members.map((member) => [member.id, headingAnchor(member.name, taken)]));
}

function todoBody({ team, tasks, githubPath }: TodoInput): string {
  const anchors = todoAnchors(team);
  const people = team.members
    .map((member) => `[${member.name}](#${anchors.get(member.id) ?? ''})`)
    .join(' | ');
  const lines = [
    `# To do: ${team.config.project}`,
    '',
    'Find your name, copy the prompt into your AI, and it does the rest. stayonlane updates this list when work lands in main.',
    '',
    `People: ${people}`,
  ];
  for (const member of team.members) {
    lines.push('', ...personSection(team, member, tasks, githubPath));
  }
  const unowned = tasks.open.filter((task) => task.owner === undefined);
  if (unowned.length > 0) {
    lines.push('', '## Anyone in the lane can take these', '');
    for (const task of unowned) {
      const waits = waitingOn(team, task, tasks, null);
      const detail = [task.lane, ...(waits === null ? [] : [`after ${waits}`])].join(', ');
      lines.push(`- ${task.id} ${task.title} (${detail})`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function personSection(team: Team, member: Member, tasks: MainTasks, githubPath: string | null) {
  const lanes = lanesOf(team, member.id);
  const part =
    lanes.length === 0
      ? 'none yet'
      : lanes.map((lane) => `${lane.id} (${lane.paths.join(', ')})`).join(', ');
  const clone = githubPath === null ? null : `https://github.com/${githubPath}.git`;
  // A prompt with nothing behind it got sent to a teammate once, before there
  // was a plan. So there's no prompt to send until the work is split.
  const planned = team.config.lanes.length > 0 && tasks.open.length + tasks.done.length > 0;
  const paste = planned
    ? [
        'Paste this into your AI:',
        '',
        '```text',
        ...personPrompt(team, member, clone),
        '```',
        '',
        ...taskLines(team, member, tasks),
      ]
    : ["Nothing to do yet: the work isn't planned. Your prompt shows up here when it is."];
  return [`## ${member.name}`, '', `Your part: ${part}`, '', ...paste];
}

/**
 * The one prompt a person gives their AI, here and in their invite: the same
 * for all their tasks, so it's pasted once. It starts with the person, not the
 * task list: it's their part, and they'll have their own ideas for it.
 */
export function personPrompt(team: Team, member: Member, cloneFrom: string | null): string[] {
  const { project, settings } = team.config;
  // "22.20.0" reads better as "22.20".
  const node = MIN_NODE_VERSION.replace(/\.0$/, '');
  const clone = cloneFrom === null ? 'clone this repo' : `git clone ${cloneFrom}`;
  return [
    `I'm ${member.name} (${member.id}) on the ${project} team, and you're my AI. We use stayonlane.`,
    `1. If this folder isn't the repo yet: ${clone} and work in it. It needs Node.js ${node}+ and git; if one is missing, tell me how to install it.`,
    `2. Run: ${settings.command} join ${member.id}   Our team's board opens in my browser: tell me it's there and what I can do on it.`,
    '3. Tell me in a few sentences what I am building and how it fits with the others, and ask me how I want it to look and work.',
    '4. Read AGENTS.md and follow it: build my tasks one at a time (start, build, done), showing me each one, until none are left.',
  ];
}

function taskLines(team: Team, member: Member, tasks: MainTasks): string[] {
  const mine = tasks.open.filter((task) => task.owner === member.id);
  const done = tasks.done.filter((task) => task.owner === member.id);
  const lines: string[] = [];
  // Next is the first task that waits on nothing; the rest follow in order.
  const next = mine.find((task) => waitingOn(team, task, tasks, member.id) === null);
  if (next !== undefined) {
    const goal = readTaskBody(next.body).goal;
    lines.push(`- Next: ${next.id} ${next.title}${goal === null ? '' : `. ${goal}`}`);
  } else if (mine.length > 0) {
    lines.push('- Next: nothing yet: each of your tasks waits on another one.');
  }
  const then = mine
    .filter((task) => task !== next)
    .map((task) => {
      const waits = waitingOn(team, task, tasks, member.id);
      return `${task.id} ${task.title}${waits === null ? '' : ` (after ${waits})`}`;
    });
  if (then.length > 0) {
    lines.push(`- Then: ${then.join('; ')}`);
  }
  if (done.length > 0) {
    lines.push(`- Done: ${done.map((task) => task.id).join(', ')}`);
  }
  if (lines.length === 0) {
    lines.push('- No tasks yet: your leader adds them.');
  }
  return lines;
}

/**
 * What a task still waits on, like "T-004, Shaurya's", or null when it can
 * start. A dependency that isn't on main at all doesn't hold anything up.
 */
function waitingOn(team: Team, task: Task, tasks: MainTasks, me: string | null): string | null {
  const waits = task.dependsOn.flatMap((id) => {
    const open = tasks.open.find((other) => other.id === id);
    if (open === undefined) {
      return [];
    }
    if (open.owner === undefined) {
      return [id];
    }
    return [`${id}, ${open.owner === me ? 'yours' : `${displayName(team, open.owner)}'s`}`];
  });
  return waits.length === 0 ? null : waits.join('; ');
}

function byNumber(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => (taskNumber(a.id) ?? 0) - (taskNumber(b.id) ?? 0));
}
