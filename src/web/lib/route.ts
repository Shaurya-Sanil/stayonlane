// Which page the address bar points at. We use the part after "#"
// (#/lanes/T-004), so the server needs no routes for pages, and the same
// links work in the read-only site on GitHub Pages. No DOM here.

// "hand-in" has no tab: Report's "Make the hand-in report" button opens it.
export const PAGES = [
  'lanes',
  'work',
  'board',
  'ideas',
  'prototypes',
  'team',
  'report',
  'hand-in',
] as const;
export type Page = (typeof PAGES)[number];

export interface Route {
  page: Page;
  /** The task whose details are open (over any page), e.g. "T-004". */
  taskId: string | null;
}

export function parseRoute(hash: string): Route {
  const [page, taskId] = hash.replace(/^#\/?/, '').split('/');
  return {
    page: PAGES.find((known) => known === page) ?? 'lanes',
    taskId: taskId !== undefined && /^T-\d{3,}$/.test(taskId) ? taskId : null,
  };
}

export function routeToHash(route: Route): string {
  return route.taskId === null ? `#/${route.page}` : `#/${route.page}/${route.taskId}`;
}
