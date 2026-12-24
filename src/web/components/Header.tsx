// The bar at the top: the project, the pages, and how fresh the data is,
// with the Sync button.

import { useEffect, useRef, useState, type RefObject } from 'react';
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
  const tabsRef = useRef<HTMLElement>(null);
  const edges = useTabScroll(tabsRef, page);
  return (
    <header className="topbar">
      <div className="brand">
        <Mark />
        {/* Two names: whose board this is, and which app a newcomer is looking at. */}
        <span className="brand-names">
          <span className="project">{snapshot.project}</span>
          <span className="tool-name">on stayonlane</span>
        </span>
        {snapshot.mode === 'site' && <span className="read-only">Read-only</span>}
      </div>
      <nav ref={tabsRef} className={`tabs${edges}`} aria-label="Pages">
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

/** How wide the tab strip's fade is: 2.5rem in styles.css. */
const FADE_PX = 40;

/**
 * On a phone the tabs scroll sideways (styles.css), so the current page's tab
 * could sit out of sight, and nothing would show there are more tabs. This
 * scrolls the current tab into view, and returns which ends have more tabs
 * (" more-before", " more-after") so the strip can fade out there.
 */
function useTabScroll(ref: RefObject<HTMLElement | null>, page: Page): string {
  const [edges, setEdges] = useState('');
  useEffect(() => {
    const nav = ref.current;
    if (nav === null) {
      return;
    }
    const current = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (current !== null) {
      const navBox = nav.getBoundingClientRect();
      const tabBox = current.getBoundingClientRect();
      // Only when it's cut off or under the fade: centre it, so its neighbours show too.
      if (tabBox.left < navBox.left + FADE_PX || tabBox.right > navBox.right - FADE_PX) {
        nav.scrollLeft += tabBox.left - navBox.left - (navBox.width - tabBox.width) / 2;
      }
    }
    const update = () => {
      const before = nav.scrollLeft > 1;
      const after = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1;
      setEdges(`${before ? ' more-before' : ''}${after ? ' more-after' : ''}`);
    };
    update();
    nav.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      nav.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [ref, page]);
  return edges;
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
    (snapshot.offline ? "Can't reach the team's repo. " : '') +
    (snapshot.fetchedAt === null
      ? 'Not synced with the team yet'
      : `Synced with the team ${formatAge(new Date(snapshot.fetchedAt), now)}`);
  return (
    <div className="freshness">
      <span>{age}</span>
      <button
        type="button"
        className="button"
        title={`The board updates by itself. This also updates your own copy of main. Same as: ${sameAs(snapshot.command, sync)}`}
        disabled={running !== null}
        onClick={() => void run(sync)}
      >
        {isRunning(running, sync) ? 'Syncing...' : 'Sync now'}
      </button>
    </div>
  );
}
