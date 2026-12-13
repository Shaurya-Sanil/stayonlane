// The bar at the top: the project, the pages, and how fresh the data is,
// with the Sync button.

import { formatAge } from '../../core/staleness.js';
import type { Snapshot } from '../../core/snapshot-types.js';
import { isRunning, itemsForMe, sameAs, type ActionRequest } from '../lib/actions.js';
import type { Page } from '../lib/route.js';
import { useActions } from './Actions.js';
import { Mark } from './icons.js';

interface Props {
  snapshot: Snapshot;
}

/**
 * The pages, from daily to occasional. "My work" needs a "you", so the
 * public site doesn't have it.
 */
export function pagesFor(snapshot: Snapshot): { page: Page; label: string }[] {
  return [
    { page: 'lanes', label: 'Lanes' },
    ...(snapshot.mode === 'local' ? [{ page: 'work' as const, label: 'My work' }] : []),
    { page: 'board', label: 'Board' },
    { page: 'ideas', label: 'Ideas' },
    { page: 'prototypes', label: 'Prototypes' },
    { page: 'team', label: 'Team' },
    { page: 'report', label: 'Report' },
  ];
}

export function Header({ snapshot, page }: Props & { page: Page }) {
  const waiting = itemsForMe(snapshot);
  return (
    <header className="topbar">
      <div className="brand">
        <Mark />
        <span className="project">{snapshot.project}</span>
        {snapshot.mode === 'site' && <span className="read-only">Read-only</span>}
      </div>
      <nav className="tabs" aria-label="Pages">
        {pagesFor(snapshot).map((tab) => (
          <a
            key={tab.page}
            href={`#/${tab.page}`}
            className="tab"
            aria-current={tab.page === page ? 'page' : undefined}
          >
            {tab.label}
            {/* Ideas and requests waiting for you to decide. */}
            {tab.page === 'ideas' && waiting > 0 && (
              <span className="tab-count" aria-label={`, ${waiting} waiting for you`}>
                {waiting}
              </span>
            )}
          </a>
        ))}
      </nav>
      {/* Who the page thinks you are: it decides which buttons you see. */}
      {snapshot.me !== null && (
        <p className="you">
          <span className="you-label">You:</span> {snapshot.me.name}
        </p>
      )}
      <Freshness snapshot={snapshot} />
    </header>
  );
}

/**
 * The board only knows teammates' work as of the last download from GitHub
 * (docs/SPEC.md section 5.4), so we always say how old that is.
 */
function Freshness({ snapshot }: Props) {
  const { run, running } = useActions();
  const now = new Date();
  if (snapshot.mode === 'site') {
    return (
      <p className="freshness">Snapshot from {new Date(snapshot.generatedAt).toLocaleString()}</p>
    );
  }
  const sync: ActionRequest = { kind: 'sync' };
  // "Synced" is the word the button and the command use too.
  const age =
    snapshot.fetchedAt === null
      ? 'Not synced with the team yet'
      : `Synced with the team ${formatAge(new Date(snapshot.fetchedAt), now)}`;
  return (
    <div className="freshness">
      <span>{age}</span>
      <button
        type="button"
        className="button"
        title={`Download your team's latest work. Same as: ${sameAs(snapshot.command, sync)}`}
        disabled={running !== null}
        onClick={() => void run(sync)}
      >
        {isRunning(running, sync) ? 'Syncing...' : 'Sync now'}
      </button>
    </div>
  );
}
