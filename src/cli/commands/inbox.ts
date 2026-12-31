// stayonlane inbox
// stayonlane inbox accept <item> [--owner <id>] [--lane <lane>]
// stayonlane inbox decline <item> [--reason "<why>"]
// stayonlane inbox talk <item> ["<what about>"]

import { parseArgs } from 'node:util';
import { UsageError } from '../../core/errors.js';
import { describeAccepted, renderInbox } from '../../core/inbox.js';
import {
  acceptItem,
  declineItem,
  loadInbox,
  talkAboutItem,
  type InboxChange,
} from '../../core/ops/inbox.js';
import { openRepo } from '../../core/repo.js';
import { fetchNote } from '../../core/staleness.js';
import { displayName } from '../../core/team.js';
import { parseOrExplain, requireArg } from '../args.js';
import { reportTeamChange, say, sayDone, warn } from '../output.js';
import { terminalStyle } from '../style.js';

export const usage = `Usage: stayonlane inbox
       stayonlane inbox accept <item> [--owner <member>] [--lane <lane>]
       stayonlane inbox decline <item> [--reason "<why>"]
       stayonlane inbox talk <item> ["<what about>"]

What teammates asked for (with "request"). Leaders, and the owners of an
item's lane, answer it, and the person who asked hears the answer by itself.
- accept (yes): it becomes a task that remembers whose idea it was. An idea
  goes to whoever had it unless you pass --owner; a request stays open for
  its lane.
- decline (no): it goes away, and they hear your reason.
- talk (let's talk): it stays, and they hear that you want to talk first.
<item> is its id, or the start of it.`;

const ACCEPT_USAGE = 'stayonlane inbox accept <item> [--owner <member>] [--lane <lane>]';
const DECLINE_USAGE = 'stayonlane inbox decline <item> [--reason "<why>"]';
const TALK_USAGE = 'stayonlane inbox talk <item> ["<what about>"]';

export async function run(args: string[], cwd: string): Promise<void> {
  const { values, positionals } = parseOrExplain(usage, () =>
    parseArgs({
      args,
      options: {
        owner: { type: 'string' },
        lane: { type: 'string' },
        reason: { type: 'string' },
      },
      allowPositionals: true,
      strict: true,
    }),
  );
  const [subcommand, item, ...words] = positionals;
  const repo = await openRepo(cwd);

  if (subcommand === undefined) {
    const view = await loadInbox(repo);
    say(
      renderInbox({
        ...view,
        fetchNote: fetchNote(view.fetchedAt, new Date(), view.team.config.settings.command),
        style: terminalStyle(),
      }),
    );
    return;
  }

  if (subcommand === 'accept') {
    const result = await acceptItem(repo, {
      item: requireArg(item, 'the item id (see: stayonlane inbox)', ACCEPT_USAGE),
      ...(values.owner !== undefined && { owner: values.owner }),
      ...(values.lane !== undefined && { lane: values.lane }),
    });
    const { team, taskId, taskFile, command } = result;
    sayDone(`Accepted ${result.item.id}: it's now ${taskId} (${taskFile}).`);
    say(describeAccepted(team, result.item, result.owner, result.lane));
    reportTeamChange(result.outcome, command);
    sayTheyHear(result);
    result.warnings.forEach((warning) => warn(warning));
    return;
  }

  if (subcommand === 'decline') {
    const result = await declineItem(repo, {
      item: requireArg(item, 'the item id (see: stayonlane inbox)', DECLINE_USAGE),
      ...(values.reason !== undefined && { reason: values.reason }),
    });
    sayDone(`Declined ${result.item.id}: it's out of the inbox.`);
    reportTeamChange(result.outcome, result.command);
    sayTheyHear(result);
    if (values.reason === undefined) {
      say(`Tip: say why next time with --reason "...", so ${result.item.from} knows.`);
    }
    return;
  }

  if (subcommand === 'talk') {
    const result = await talkAboutItem(repo, {
      item: requireArg(item, 'the item id (see: stayonlane inbox)', TALK_USAGE),
      note: words.join(' '),
    });
    const name = displayName(result.team, result.item.from);
    sayDone(`Told ${name} you want to talk about "${result.item.title}" first.`);
    reportTeamChange(result.outcome, result.command);
    say(`Next: talk with ${name}, then answer it: ${result.command} inbox`);
    return;
  }

  throw new UsageError(`unknown subcommand "inbox ${subcommand}".`, 'stayonlane inbox --help');
}

/** Nobody has to pass the answer on (unless you answered your own item). */
function sayTheyHear({ team, item, by }: InboxChange): void {
  if (item.from !== by) {
    say(`${displayName(team, item.from)} and their AI hear it by themselves.`);
  }
}
