// What `invite`, `plan apply` and the board show the leader: a message for
// each person who hasn't joined yet, or why it's too early to send one
// (docs/SPEC.md section 19.2). Read-only and offline.

import { readProjectFile } from '../hand-in.js';
import { accessPage, hasWork, notJoined, personInvite, type PersonInvite } from '../invite.js';
import { PLAN_FILE } from '../paths.js';
import { workingTree, type Repo } from '../repo.js';
import { skeletonSteps, type StartStage } from '../start-stage.js';
import { loadStart, type Start } from './start-stage.js';

export interface Invites {
  /** Ready to send, in team order. Empty when it's too early, or when everyone has joined. */
  people: PersonInvite[];
  /** Names of people who haven't joined and have nothing to build yet. */
  withoutWork: string[];
  /** Why there's nothing to send yet, and what to do about it; null when it's time. */
  blocked: { message: string; fix: string } | null;
  accessUrl: string | null;
  stage: StartStage;
  command: string;
}

export async function loadInvites(repo: Repo, loaded?: Start): Promise<Invites> {
  const start = loaded ?? (await loadStart(repo));
  const { team, tasks, stage, remoteUrl } = start;
  const { command } = team.config.settings;
  const waiting = notJoined(team);
  const ready = waiting.filter((member) => hasWork(team, tasks, member));
  const withoutWork = waiting.filter((member) => !ready.includes(member)).map(({ name }) => name);
  const blocked =
    waiting.length === 0
      ? null
      : (tooEarly(stage, command, (await workingTree(repo).read(PLAN_FILE)) !== null, remoteUrl) ??
        (ready.length === 0
          ? {
              message: `${withoutWork.join(' and ')} would join to nothing: they have no work yet.`,
              fix: `${command} task new "<title>" --lane <lane> --owner <member>   (or plan it: ${command} plan)`,
            }
          : null));
  const { about } = readProjectFile(start.projectText);
  return {
    people:
      blocked === null
        ? ready.map((member) => personInvite({ team, tasks, about, remoteUrl }, member))
        : [],
    withoutWork,
    blocked,
    accessUrl: accessPage(remoteUrl),
    stage,
    command,
  };
}

/** Sent too early, a message leads to an empty repo: each step before it, and its fix. */
function tooEarly(
  stage: StartStage,
  command: string,
  draftExists: boolean,
  remoteUrl: string | null,
): { message: string; fix: string } | null {
  switch (stage.kind) {
    case 'plan':
      return {
        message:
          "it's too early to invite anyone: the work isn't split yet, so they'd join to nothing.",
        fix: draftExists
          ? `${command} plan review   (your person says OK to the plan first)`
          : `${command} plan --idea "<what you're building>"   (your AI splits the work, you say OK)`,
      };
    case 'skeleton':
      return {
        message:
          "it's too early to invite anyone: the plan is there, but there's no code to build on.",
        fix: skeletonSteps(stage.missing, command),
      };
    case 'push':
      return {
        message:
          "it's too early to invite anyone: the plan and the skeleton are only on this computer.",
        fix:
          remoteUrl === null
            ? `make an empty repo on GitHub, then: git remote add origin <its URL> && git push -u origin HEAD, then: ${command} invite`
            : `git push   (from main), then: ${command} invite`,
      };
    case 'ready':
      return null;
  }
}
