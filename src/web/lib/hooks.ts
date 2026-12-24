// React hooks: loading the team's data, and following the address bar.

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { Snapshot } from '../../core/snapshot-types.js';
import { ApiError, fetchSnapshot, postRefresh } from './api.js';
import { parseLaneView, type LaneViewName } from './lane-view.js';
import { parseRoute, routeToHash, type Route } from './route.js';

export type Loading =
  | { status: 'loading' }
  | { status: 'ready'; snapshot: Snapshot }
  | { status: 'failed'; error: string; fix: string };

/**
 * The team's data, loaded from the server. It loads again when you come
 * back to the window (say, after running a command in the terminal) and
 * when you call reload(). While you look at it, it also checks by itself for
 * teammates' work (useRefresh). After an action, replace() shows the snapshot
 * the server sent back.
 */
export function useSnapshot(): {
  loading: Loading;
  reload: () => void;
  replace: (snapshot: Snapshot) => void;
} {
  const [loading, setLoading] = useState<Loading>({ status: 'loading' });
  // Changing this number is how we ask the effect below to load again.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    // If a newer load starts before this one answers, ignore this answer.
    let cancelled = false;
    fetchSnapshot().then(
      (snapshot) => {
        if (!cancelled) setLoading({ status: 'ready', snapshot });
      },
      (error: unknown) => {
        if (!cancelled) setLoading(failure(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const replace = useCallback(
    (snapshot: Snapshot) => setLoading({ status: 'ready', snapshot }),
    [],
  );

  useEffect(() => {
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);

  useRefresh(loading.status === 'ready' && loading.snapshot.mode === 'local', setLoading);
  return { loading, reload, replace };
}

/** How often the open page asks the server on this computer. That one downloads less often. */
const REFRESH_EVERY_MS = 10_000;

/**
 * Keeps the open page up to date without anyone pressing "Sync now"
 * (docs/SPEC.md section 17.1). A hidden tab asks nothing: it catches up when
 * you come back to it. A check that fails is skipped without a word. The next
 * one is seconds away, and the page still shows how old its data is.
 */
function useRefresh(
  active: boolean,
  setLoading: (update: (current: Loading) => Loading) => void,
): void {
  useEffect(() => {
    if (!active) {
      return;
    }
    let key: string | null = null;
    let busy = false;
    let stopped = false;
    const check = async () => {
      if (busy || document.visibilityState !== 'visible') {
        return;
      }
      busy = true;
      try {
        const reply = await postRefresh(key);
        if (stopped) {
          return;
        }
        key = reply.key;
        setLoading((current) => {
          if (reply.snapshot !== null) {
            return { status: 'ready', snapshot: reply.snapshot };
          }
          // Nothing new, but it was checked just now: say so in the header.
          return current.status === 'ready'
            ? { ...current, snapshot: { ...current.snapshot, fetchedAt: reply.fetchedAt } }
            : current;
        });
      } catch {
        // Offline, or `ui` was stopped: the next click says which.
      } finally {
        busy = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), REFRESH_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [active, setLoading]);
}

function failure(error: unknown): Loading {
  if (error instanceof ApiError) {
    return { status: 'failed', error: error.message, fix: error.fix };
  }
  return { status: 'failed', error: String(error), fix: 'reload the page' };
}

function subscribeToHash(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The current page (from the "#/..." part of the address) and a way to go elsewhere. */
export function useRoute(): [Route, (route: Route) => void] {
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash);
  const navigate = useCallback((route: Route) => {
    window.location.hash = routeToHash(route);
  }, []);
  return [parseRoute(hash), navigate];
}

/** Where each person's Lines/Tiles choice is kept, in their own browser only. */
const LANE_VIEW_KEY = 'stayonlane:lanes-view';

/**
 * Which view of the Lanes page you picked last time (docs/SPEC.md section
 * 12.2). It stays in this browser: nobody else's page changes.
 */
export function useLaneView(): [LaneViewName, (view: LaneViewName) => void] {
  const [view, setView] = useState<LaneViewName>(() => parseLaneView(readStored(LANE_VIEW_KEY)));
  const choose = useCallback((next: LaneViewName) => {
    setView(next);
    try {
      window.localStorage.setItem(LANE_VIEW_KEY, next);
    } catch {
      // Storage can be turned off (private windows, some file:// pages): the choice just isn't kept.
    }
  }, []);
  return [view, choose];
}

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
