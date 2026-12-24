// Talks to the `stayonlane ui` server. The server writes a secret token into
// the page (a <meta> tag), and every request sends it back: that proves the
// request comes from this page, not from another website (SPEC section 12.4).
// On the read-only site there's no server: the data is inside the page.

import type { Snapshot } from '../../core/snapshot-types.js';
import { SNAPSHOT_ELEMENT_ID } from '../../site/inline-data.js';
import type { ActionResult } from '../../ui/api-types.js';
import { bodyOf, endpoint, type ActionRequest } from './actions.js';

/** A problem the server explained, with its fix (like the CLI's Error: / Fix:). */
export class ApiError extends Error {
  readonly fix: string;

  constructor(message: string, fix: string) {
    super(message);
    this.fix = fix;
  }
}

/** What an action answers: what it did, and the board as it is now. */
export interface ActionReply {
  result: ActionResult;
  snapshot: Snapshot;
}

function token(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="stayonlane-token"]');
  return meta?.content ?? '';
}

export async function fetchSnapshot(): Promise<Snapshot> {
  // `stayonlane site` put the data in the page (SPEC section 12.5).
  const inline = document.getElementById(SNAPSHOT_ELEMENT_ID);
  if (inline !== null) {
    return JSON.parse(inline.textContent) as Snapshot;
  }
  return request<Snapshot>('./api/snapshot');
}

/** What the page gets when it checks by itself: the board only if it changed. */
export interface RefreshReply {
  key: string;
  fetchedAt: string | null;
  snapshot: Snapshot | null;
}

export async function postRefresh(key: string | null): Promise<RefreshReply> {
  return request<RefreshReply>('./api/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(key === null ? {} : { key }),
  });
}

export async function postAction(action: ActionRequest): Promise<ActionReply> {
  return request<ActionReply>(endpoint(action), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyOf(action)),
  });
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), 'X-Stayonlane-Token': token() },
    });
  } catch {
    throw new ApiError(
      "can't reach stayonlane (did `stayonlane ui` stop?).",
      'run `stayonlane ui` again',
    );
  }
  const body = (await response.json()) as unknown;
  if (!response.ok) {
    const problem = body as { error?: string; fix?: string };
    throw new ApiError(problem.error ?? 'the request failed.', problem.fix ?? 'reload the page');
  }
  return body as T;
}
