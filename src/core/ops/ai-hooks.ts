// Setting up the AI tools so that team news reaches the AI by itself
// (docs/SPEC.md section 17.2). Claude Code, Codex and Antigravity can each run
// a command when a prompt is sent and while they work. We add ours,
// `news --hook <tool>`, to the project settings of all three, so nobody has
// to say which one they use.
//
// These files are personal, like the commit hook (hooks.ts): they hold the
// path of stayonlane on this computer. So git is told to ignore them in this
// clone (.git/info/exclude), and a file the team has committed is left alone.

import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { git } from '../git.js';
import { removeBlock, upsertBlock } from '../markers.js';
import { toDiskPath } from '../paths.js';
import type { Repo } from '../repo.js';

type Json = Record<string, unknown>;

interface AiTool {
  id: 'claude' | 'codex' | 'antigravity';
  name: string;
  /** Its settings file for this project, from the repo root. */
  file: string;
  /** Adds our hook to its settings, after removing an older one of ours. */
  add(settings: Json, command: string): void;
  remove(settings: Json): void;
}

/** What makes a command ours, whatever path it has. */
const OURS = /\bnews --hook (claude|codex|antigravity)\b/;
/** Seconds. A check takes a few at most; the tool goes on without it after this. */
const TIMEOUT_S = 20;
/** The tools' names for editing a file and running a command: when files change. */
const EDITS = 'Edit|Write|NotebookEdit|apply_patch|Bash|PowerShell';
/** Only the ones that name the file they change: we answer before those (SPEC 20.2). */
const FILE_EDITS = 'Edit|Write|NotebookEdit|apply_patch';
const ANTIGRAVITY_FILE_EDITS = 'write_file|edit_file';
const ANTIGRAVITY_NAME = 'stayonlane-news';

const TOOLS: AiTool[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    file: '.claude/settings.local.json',
    add: addEventHooks,
    remove: removeEventHooks,
  },
  {
    id: 'codex',
    name: 'Codex',
    file: '.codex/hooks.json',
    add: addEventHooks,
    remove: removeEventHooks,
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    file: '.agents/hooks.json',
    // Antigravity has one named entry per hook, and runs PreInvocation before each model call.
    add: (settings, command) => {
      settings[ANTIGRAVITY_NAME] = {
        PreInvocation: [{ type: 'command', command, timeout: TIMEOUT_S }],
        PreToolUse: [
          {
            matcher: ANTIGRAVITY_FILE_EDITS,
            hooks: [{ type: 'command', command, timeout: TIMEOUT_S }],
          },
        ],
      };
    },
    remove: (settings) => {
      delete settings[ANTIGRAVITY_NAME];
    },
  },
];

/** Claude Code and Codex use the same format: per event, groups of hooks with a matcher. */
function addEventHooks(settings: Json, command: string): void {
  removeEventHooks(settings);
  const hook = { type: 'command', command, timeout: TIMEOUT_S };
  const events = asObject(settings.hooks);
  const add = (event: string, group: Json) => {
    events[event] = [...(Array.isArray(events[event]) ? (events[event] as unknown[]) : []), group];
  };
  add('SessionStart', { hooks: [hook] });
  add('UserPromptSubmit', { hooks: [hook] });
  add('PreToolUse', { matcher: FILE_EDITS, hooks: [hook] });
  add('PostToolUse', { matcher: EDITS, hooks: [hook] });
  settings.hooks = events;
}

function removeEventHooks(settings: Json): void {
  const events = asObject(settings.hooks);
  for (const [event, groups] of Object.entries(events)) {
    if (!Array.isArray(groups)) {
      continue;
    }
    const kept = groups.filter((group) => !OURS.test(JSON.stringify(group)));
    if (kept.length > 0) {
      events[event] = kept;
    } else {
      delete events[event];
    }
  }
  if (Object.keys(events).length > 0) {
    settings.hooks = events;
  } else {
    delete settings.hooks;
  }
}

function asObject(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? { ...(value as Json) }
    : {};
}

// ---------------------------------------------------------------------------
// Installing and removing

/** What to say about the setup. The CLI and the page share these words. */
export interface AiHooksReport {
  /** Tools that get the news by themselves now, e.g. "Claude Code, Codex and Antigravity". */
  ready: string | null;
  problems: { message: string; fix: string }[];
}

export const AI_HOOKS_APPROVE =
  'Your AI tool may ask once if you trust this folder or this hook: say yes. In Codex, type /hooks to approve it.';

export function describeAiHooks(hooks: AiHook[], command: string): AiHooksReport {
  const names = hooks
    .filter(({ result }) => result === 'installed' || result === 'unchanged')
    .map(({ name }) => name);
  const last = names.pop();
  return {
    ready: last === undefined ? null : names.length > 0 ? `${names.join(', ')} and ${last}` : last,
    problems: hooks.flatMap(({ tool, name, file, result }) => {
      if (result === 'team-file') {
        return {
          message: `your team keeps ${file} in git, so stayonlane didn't add the team news for ${name} to it.`,
          fix: `add a hook to that file that runs: ${command} news --hook ${tool}`,
        };
      }
      if (result === 'broken') {
        return {
          message: `${file} isn't valid JSON, so ${name} doesn't get the team news yet.`,
          fix: `fix that file, then run: ${command} hooks install`,
        };
      }
      return [];
    }),
  };
}

export interface AiHook {
  tool: AiTool['id'];
  name: string;
  file: string;
  /**
   * installed: news reaches this AI by itself now. unchanged: it already did.
   * team-file: the team committed this file, so it isn't ours to change.
   * broken: the file isn't valid JSON.
   */
  result: 'installed' | 'unchanged' | 'team-file' | 'broken';
}

/** Sets up every tool. `cli` is the absolute path of stayonlane's main.js. */
export async function installAiHooks(repo: Repo, cli: string): Promise<AiHook[]> {
  await ignoreInThisClone(repo);
  const committed = await committedFiles(repo);
  const hooks: AiHook[] = [];
  for (const tool of TOOLS) {
    const { id, name, file } = tool;
    hooks.push({
      tool: id,
      name,
      file,
      result: committed.has(file)
        ? 'team-file'
        : await change(repo, file, (settings) => tool.add(settings, hookCommand(cli, id))),
    });
  }
  return hooks;
}

/** Takes our hook out again. Returns the files it was in. */
export async function uninstallAiHooks(repo: Repo): Promise<string[]> {
  const removed: string[] = [];
  const committed = await committedFiles(repo);
  for (const tool of TOOLS) {
    if (!committed.has(tool.file) && (await installedCli(repo, tool)) !== null) {
      await change(repo, tool.file, (settings) => tool.remove(settings));
      removed.push(tool.file);
    }
  }
  const exclude = excludeFile(repo);
  const text = await readFile(exclude, 'utf8').catch(() => null);
  if (text !== null) {
    await writeFile(exclude, removeBlock(text, 'hash') ?? '');
  }
  return removed;
}

/**
 * The hooks run the stayonlane that installed them. If that copy has gone
 * (reinstalled, npx cache cleared), `sync` points them at this one. It also adds
 * the stop before an edit to hooks from before 0.3.0-beta.2, which had only the news.
 */
export async function repointAiHooks(repo: Repo, cli: string): Promise<void> {
  for (const tool of TOOLS) {
    const current = await installedCli(repo, tool);
    if (current !== null && (!(await exists(current)) || !(await stopsEdits(repo, tool)))) {
      await installAiHooks(repo, cli);
      return;
    }
  }
}

async function stopsEdits(repo: Repo, tool: AiTool): Promise<boolean> {
  const text = await readFile(toDiskPath(repo.root, tool.file), 'utf8').catch(() => '');
  return text.includes('"PreToolUse"');
}

/** Works in sh, PowerShell and cmd.exe alike: the tools use different ones on Windows. */
function hookCommand(cli: string, tool: AiTool['id']): string {
  return `node "${cli.split(path.sep).join('/')}" news --hook ${tool}`;
}

/** The stayonlane a tool's hook runs now, or null if ours isn't there. */
async function installedCli(repo: Repo, tool: AiTool): Promise<string | null> {
  const text = await readFile(toDiskPath(repo.root, tool.file), 'utf8').catch(() => '');
  // In the JSON text, the quotes around the path are written \".
  return new RegExp(`node \\\\"([^"]+)\\\\" news --hook ${tool.id}\\b`).exec(text)?.[1] ?? null;
}

/** Changes a settings file and keeps everything else in it. An empty result removes the file. */
async function change(
  repo: Repo,
  file: string,
  edit: (settings: Json) => void,
): Promise<'installed' | 'unchanged' | 'broken'> {
  const diskPath = toDiskPath(repo.root, file);
  const before = await readFile(diskPath, 'utf8').catch(() => '');
  let settings: Json;
  try {
    settings = asObject(before.trim() === '' ? {} : JSON.parse(before));
  } catch {
    return 'broken'; // Theirs to fix; writing it would lose what's in it.
  }
  const old = JSON.stringify(settings);
  edit(settings);
  if (JSON.stringify(settings) === old) {
    return 'unchanged';
  }
  if (Object.keys(settings).length === 0) {
    await rm(diskPath, { force: true });
  } else {
    await mkdir(path.dirname(diskPath), { recursive: true });
    await writeFile(diskPath, `${JSON.stringify(settings, null, 2)}\n`);
  }
  return 'installed';
}

async function committedFiles(repo: Repo): Promise<Set<string>> {
  const { stdout } = await git(repo.root, ['ls-files', '-z', '--', ...TOOLS.map((t) => t.file)]);
  return new Set(stdout.split('\0').filter((file) => file !== ''));
}

/** .git/info/exclude is a .gitignore only for this clone. */
function excludeFile(repo: Repo): string {
  return path.join(repo.commonDir, 'info', 'exclude');
}

async function ignoreInThisClone(repo: Repo): Promise<void> {
  const file = excludeFile(repo);
  const before = await readFile(file, 'utf8').catch(() => null);
  const after = upsertBlock(
    before,
    'hash',
    "team news for your AI tools: these files are yours, not the team's",
    TOOLS.map((tool) => `/${tool.file}`).join('\n'),
    'bottom',
  );
  if (after !== before) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, after);
  }
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}
