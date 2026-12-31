// The moment before an AI edits a file (docs/SPEC.md section 20.2). Claude
// Code, Codex and Antigravity each ask our hook first, and each one names
// things its own way. This file knows those names; core/stop-edit.ts decides.
//
// Field names checked in each tool's docs on 2026-12-31 (SPEC section 11).

import path from 'node:path';
import { openRepo } from '../core/repo.js';
import { stopEdit } from '../core/stop-edit.js';
import type { HookTool } from './news-hook.js';

type Json = Record<string, unknown>;

/** Is this the "may I?" before a tool call, and not a moment for news? */
export function isBeforeEdit(raw: Json): boolean {
  return raw.hook_event_name === 'PreToolUse' || raw.hookEventName === 'PreToolUse';
}

/** The answer for the tool, or null to let the edit happen. */
export async function answerBeforeEdit(tool: HookTool, raw: Json, cwd: string): Promise<unknown> {
  const folder = text(raw.cwd) ?? firstText(raw.workspacePaths) ?? cwd;
  const files = editedFiles(tool, raw).map((file) => path.resolve(folder, file));
  if (files.length === 0) {
    return null;
  }
  const reason = await stopEdit(await openRepo(folder), files);
  return reason === null ? null : denial(tool, reason);
}

/** The files this call would change, as the tool wrote them. */
export function editedFiles(tool: HookTool, raw: Json): string[] {
  if (tool === 'antigravity') {
    const file = text(object(object(raw.toolCall).args).Path);
    return file === null ? [] : [file];
  }
  const input = object(raw.tool_input);
  if (raw.tool_name === 'apply_patch') {
    return patchedFiles(text(input.command) ?? '');
  }
  const file = text(input.file_path) ?? text(input.notebook_path);
  return file === null ? [] : [file];
}

/** Codex sends one patch for several files, each with a line like "*** Update File: src/a.ts". */
function patchedFiles(patch: string): string[] {
  return [...patch.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)].map(
    (match) => (match[1] ?? '').trim(),
  );
}

function denial(tool: HookTool, reason: string): unknown {
  return tool === 'antigravity'
    ? { decision: 'deny', reason }
    : {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: reason,
        },
      };
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function firstText(value: unknown): string | null {
  return Array.isArray(value) ? text(value[0]) : null;
}

function object(value: unknown): Json {
  return typeof value === 'object' && value !== null ? (value as Json) : {};
}
