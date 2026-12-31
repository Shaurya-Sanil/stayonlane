// What a button on the board left for this person's AI and isn't done yet
// (docs/SPEC.md section 19.3). The AI hears it as team news too, but not every
// AI tool has hooks, and a new chat has missed the news: `brief` always says it.

import { PLAN_FILE } from '../paths.js';
import { workingTree, type Repo } from '../repo.js';
import type { LocalState } from '../state.js';

export function reportAsk(command: string): string {
  return `Make the project report: run "${command} report write" and do what it says.`;
}

export function planChangeAsk(text: string, command: string): string {
  return `They want this changed in ${PLAN_FILE}: "${text}". Change it, then run: ${command} plan check, and ${command} plan review.`;
}

export async function pendingAsks(
  repo: Repo,
  state: LocalState,
  command: string,
): Promise<string[]> {
  const asks: string[] = [];
  // Without a plan there's nothing left to change: someone deleted the draft.
  if (state.planNote !== null && (await workingTree(repo).read(PLAN_FILE)) !== null) {
    asks.push(planChangeAsk(state.planNote, command));
  }
  if (state.reportAskedAt !== null) {
    asks.push(reportAsk(command));
  }
  return asks;
}
