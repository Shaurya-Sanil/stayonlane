// The project report (docs/SPEC.md section 19.4). Nobody gets one by itself:
// the leader presses "Create the report" on the board (or asks their AI), and
// their AI writes it from the facts in git. Saving puts it on main, so the
// whole team can read it, save it as a PDF, or hand it in.

import { readFile, rm } from 'node:fs/promises';
import { askAi } from '../asks.js';
import { LanesError } from '../errors.js';
import { handIn, renderHandIn } from '../hand-in.js';
import { REPORT_DRAFT_FILE, REPORT_FILE, toDiskPath } from '../paths.js';
import type { Repo } from '../repo.js';
import { loadSnapshot } from '../snapshot.js';
import { writeState } from '../state.js';
import { commitTeamChange, type TeamChangeOutcome } from '../team-commit.js';
import type { Team } from '../team.js';
import { fillTemplate } from '../templates.js';
import { normalizeText } from '../text.js';
import { reportAsk } from './asks.js';
import { loadTeamAndMe, mainTarget, requireLeader } from './shared.js';

/** A report is a few pages. More than this is a pasted log, not a report. */
const MAX_REPORT_CHARS = 30_000;

/** The leader pressed "Create the report" on the board. */
export async function askForReport(repo: Repo): Promise<Team> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'create the project report');
  await writeState(repo, { reportAskedAt: new Date().toISOString() });
  await askAi(repo.commonDir, reportAsk(team.config.settings.command));
  return team;
}

/** `report write`: what the leader's AI should write, and the facts to write it from. */
export async function reportRequest(repo: Repo): Promise<string> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'create the project report');
  // The same facts the public site may show: no emails in them.
  const snapshot = await loadSnapshot(repo, 'site');
  return fillTemplate('report-request.md', {
    project: team.config.project,
    command: team.config.settings.command,
    draft: REPORT_DRAFT_FILE,
    facts: renderHandIn({ ...handIn(snapshot), written: null }, snapshot.command),
  });
}

/** `report save`: puts the draft on main as the team's report, and deletes the draft. */
export async function saveReport(
  repo: Repo,
): Promise<{ outcome: TeamChangeOutcome; command: string }> {
  const { team, me } = await loadTeamAndMe(repo);
  requireLeader(team, me, 'save the project report');
  const { command } = team.config.settings;
  const draft = toDiskPath(repo.root, REPORT_DRAFT_FILE);
  const text = normalizeText(await readFile(draft, 'utf8').catch(() => '')).trim();
  if (text === '') {
    throw new LanesError(
      `there's no report to save (${REPORT_DRAFT_FILE} is missing or empty).`,
      `${command} report write   (says what to write there)`,
    );
  }
  if (text.length > MAX_REPORT_CHARS) {
    throw new LanesError(
      `the report is too long (${text.length} characters, at most ${MAX_REPORT_CHARS}).`,
      `shorten ${REPORT_DRAFT_FILE}, then run: ${command} report save`,
    );
  }
  const outcome = await commitTeamChange(repo, mainTarget(team.config.settings), {
    message: 'team: project report',
    slug: 'project-report',
    apply(files) {
      files.write(REPORT_FILE, `${text}\n`);
      return Promise.resolve();
    },
  });
  await rm(draft, { force: true });
  await writeState(repo, { reportAskedAt: null });
  return { outcome, command };
}
