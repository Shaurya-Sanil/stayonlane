// Talking to git. We run the user's own `git` program instead of using a git
// library: it's already installed, it respects their settings and credentials,
// and it keeps our dependency count at one.
//
// We always start programs directly (never through a shell). On Windows that
// matters: a shell would mangle paths with spaces, quotes or `&` in them.

import { spawn } from 'node:child_process';
import { LanesError } from './errors.js';

export interface ProgramResult {
  code: number;
  stdout: Buffer;
  stderr: string;
}

export interface ProgramOptions {
  cwd: string;
  /** Text to send to the program's standard input. */
  input?: string;
  /** Extra environment variables (added to the current ones). */
  env?: Record<string, string>;
  /**
   * Only for npm on Windows, where it's a .cmd file that Node can't start
   * directly. Never with arguments that come from a user: a shell reads them.
   */
  shell?: boolean;
}

/** Runs a program and collects its output. Rejects only if it can't start at all. */
export function runProgram(
  program: string,
  args: string[],
  options: ProgramOptions,
): Promise<ProgramResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      windowsHide: true,
      shell: options.shell ?? false,
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    // If the program exits before reading its input, writing to it fails.
    // That's harmless for us, so we ignore it instead of crashing.
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr).toString('utf8'),
      });
    });
    child.stdin.end(options.input ?? '');
  });
}

export interface GitResult {
  code: number;
  /** Standard output as text. */
  stdout: string;
  stderr: string;
  /** Standard output as raw bytes (needed when sizes are given in bytes). */
  raw: Buffer;
}

export interface GitOptions {
  input?: string;
  env?: Record<string, string>;
  /** Return a failed result instead of throwing (for failures we expect and handle). */
  allowFailure?: boolean;
}

/**
 * For `git status` in a check nobody asked for (docs/SPEC.md section 17).
 * Status normally takes a lock for a moment to save what it learned. Someone
 * committing at that very moment would get an error, so ours goes without.
 */
export const WITHOUT_LOCKS = { GIT_OPTIONAL_LOCKS: '0' };

/** A git command failed in a way we didn't expect. */
export class GitError extends LanesError {
  readonly stderr: string;

  constructor(args: string[], stderr: string) {
    const reason = firstLine(stderr) || 'no details';
    super(
      `git ${args.join(' ')} failed: ${reason}`,
      'run "git status" to check your repo, then try again',
    );
    this.name = 'GitError';
    this.stderr = stderr;
  }
}

/**
 * When an AI, a script or the board runs us, nobody sees a sign-in window: git
 * would wait for it without a word. So it fails right away instead, and
 * access.ts says how to sign in. In a person's own terminal the window opens.
 */
function nobodyToAsk(): Record<string, string> {
  return process.stdin.isTTY ? {} : { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
}

/**
 * Runs `git <args>` in `cwd`. Git's messages are forced to English (LC_ALL=C)
 * because we sometimes read them to understand what went wrong.
 */
export async function git(
  cwd: string,
  args: string[],
  options: GitOptions = {},
): Promise<GitResult> {
  let result: ProgramResult;
  try {
    result = await runProgram('git', args, {
      cwd,
      ...(options.input !== undefined && { input: options.input }),
      env: { LC_ALL: 'C', ...nobodyToAsk(), ...options.env },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new LanesError(
        "git isn't installed, or your terminal can't find it.",
        'install git from https://git-scm.com, then open a new terminal',
      );
    }
    throw error;
  }

  const output: GitResult = {
    code: result.code,
    stdout: result.stdout.toString('utf8'),
    stderr: result.stderr,
    raw: result.stdout,
  };
  if (output.code !== 0 && !options.allowFailure) {
    throw new GitError(args, output.stderr);
  }
  return output;
}

/** Runs git and returns its output trimmed, for commands that print one value. */
export async function gitValue(cwd: string, args: string[], options: GitOptions = {}) {
  return (await git(cwd, args, options)).stdout.trim();
}

/**
 * Reads many files from git in a single process. Each spec looks like
 * "<commit>:<path>". Missing files come back as null.
 *
 * One `git cat-file --batch` instead of one process per file keeps commands
 * like `brief` fast, especially on Windows where starting a process is slow.
 */
export async function readBlobs(cwd: string, specs: string[]): Promise<Map<string, string | null>> {
  const contents = new Map<string, string | null>();
  if (specs.length === 0) {
    return contents;
  }
  const { raw } = await git(cwd, ['cat-file', '--batch'], { input: `${specs.join('\n')}\n` });

  // The output is, for each spec in order, either:
  //   "<spec> missing\n"
  //   "<object id> <type> <size in bytes>\n<content>\n"
  let offset = 0;
  for (const spec of specs) {
    const lineEnd = raw.indexOf(0x0a, offset);
    const header = raw.subarray(offset, lineEnd).toString('utf8');
    offset = lineEnd + 1;

    const parts = header.split(' ');
    const size = Number(parts[2]);
    if (parts.length !== 3 || Number.isNaN(size)) {
      contents.set(spec, null); // "missing" (or anything else that isn't a file)
      continue;
    }
    const content = raw.subarray(offset, offset + size);
    offset += size + 1;
    contents.set(spec, parts[1] === 'blob' ? content.toString('utf8') : null);
  }
  return contents;
}

export function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}
