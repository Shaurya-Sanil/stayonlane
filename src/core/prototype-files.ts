// Where the board reads each prototype from (docs/SPEC.md section 16.6):
// main once it's merged, the task branch while it's in review, so the leader
// can look before merging. The snapshot uses it for which page to show and
// the note, `ui` to serve the files, and `site` to copy the merged ones.
//
// Prototypes are read straight from git (never from this folder's files), so
// what the board shows is what was committed.

import type { Board } from './board.js';
import { git, readBlobs } from './git.js';
import { PROTOTYPE_NOTE, PROTOTYPE_PAGE, prototypeFolder, roundEntries } from './prototypes.js';
import { listRefs, type Repo } from './repo.js';

/** The files a prototype may have that we serve or copy: text only, by extension. */
export const PROTOTYPE_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/** A note longer than this is cut on the board (the file has the rest). */
const MAX_NOTE = 600;

export interface PrototypeSource {
  slug: string;
  member: string;
  /** The commit to read the folder from. */
  rev: string;
  from: 'main' | 'branch';
  /** note.md as written (cut to MAX_NOTE), or null. */
  note: string | null;
}

/** "first-look" + "riya" -> "first-look/riya", the key in the map below. */
export function sourceKey(slug: string, member: string): string {
  return `${slug}/${member}`;
}

/**
 * Every prototype that has an index.html to show, by sourceKey. Main wins
 * once it has the page; with `branches`, a prototype in review is read from
 * its task branch (the pushed copy first: that's what the pull request
 * shows). Two git processes at most, however many prototypes there are.
 */
export async function findPrototypeSources(
  repo: Repo,
  board: Board,
  remote: string,
  branches: boolean,
): Promise<Map<string, PrototypeSource>> {
  const entries = board.rounds.flatMap((round) =>
    roundEntries(round, board).map((entry) => ({ slug: round.slug, ...entry })),
  );
  const branchOf = new Map(board.tasks.map((task) => [task.task.id, task.branch] as const));
  const reviewRefs = branches
    ? entries
        .filter((entry) => entry.state === 'in-review')
        .map((entry) => (entry.taskId === null ? null : branchOf.get(entry.taskId)))
        .filter((branch) => branch !== null && branch !== undefined)
        .flatMap((branch) => [`refs/remotes/${remote}/${branch}`, `refs/heads/${branch}`])
    : [];
  // for-each-ref with no patterns lists every ref, so only ask when there are some.
  const refs = reviewRefs.length > 0 ? await listRefs(repo, reviewRefs) : [];
  const oidOf = (ref: string) => refs.find((candidate) => candidate.name === ref)?.oid ?? null;

  // Each prototype's possible sources, best first.
  const candidates = entries.map((entry) => {
    const revs: { rev: string; from: 'main' | 'branch' }[] = [];
    if (board.mainRev !== null) {
      revs.push({ rev: board.mainRev, from: 'main' });
    }
    const branch = entry.taskId === null ? undefined : branchOf.get(entry.taskId);
    if (branches && entry.state === 'in-review' && branch) {
      for (const ref of [`refs/remotes/${remote}/${branch}`, `refs/heads/${branch}`]) {
        const oid = oidOf(ref);
        if (oid !== null) {
          revs.push({ rev: oid, from: 'branch' });
        }
      }
    }
    return { entry, revs };
  });

  const specs = candidates.flatMap(({ entry, revs }) =>
    revs.flatMap(({ rev }) => [
      `${rev}:${entry.folder}/${PROTOTYPE_PAGE}`,
      `${rev}:${entry.folder}/${PROTOTYPE_NOTE}`,
    ]),
  );
  const blobs = await readBlobs(repo.root, specs);

  const sources = new Map<string, PrototypeSource>();
  for (const { entry, revs } of candidates) {
    // A string, even an empty one, means the file is there.
    const found = revs.find(
      ({ rev }) => typeof blobs.get(`${rev}:${entry.folder}/${PROTOTYPE_PAGE}`) === 'string',
    );
    if (found === undefined) {
      continue;
    }
    const note = noteText(blobs.get(`${found.rev}:${entry.folder}/${PROTOTYPE_NOTE}`) ?? '');
    sources.set(sourceKey(entry.slug, entry.member), {
      slug: entry.slug,
      member: entry.member,
      rev: found.rev,
      from: found.from,
      note: note === '' ? null : cut(note),
    });
  }
  return sources;
}

/**
 * note.md as plain text, for the card and the hand-in report. AIs tend to
 * start it with a heading like "# First look: Riya (web)", which the card
 * already says, so a heading on the first line is dropped; any other
 * heading just loses its "#"s.
 */
export function noteText(markdown: string): string {
  const lines = markdown.trim().split(/\r?\n/);
  const heading = /^#{1,6}\s+/;
  const body = heading.test(lines[0] ?? '') ? lines.slice(1) : lines;
  return body
    .map((line) => line.replace(heading, ''))
    .join('\n')
    .trim();
}

function cut(text: string): string {
  return text.length <= MAX_NOTE ? text : `${text.slice(0, MAX_NOTE - 3).trimEnd()}...`;
}

/**
 * The file a request asks for inside a prototype folder ("css/app.css"),
 * or null if it isn't one we serve: only plain path segments (no "..", no
 * backslashes) and only the text types above.
 */
export function servablePath(rest: string): string | null {
  const segments = rest.split('/');
  const plain = segments.every(
    (segment) => segment !== '' && segment !== '.' && segment !== '..' && !/[\\\0:]/.test(segment),
  );
  return plain && contentTypeOf(rest) !== null ? rest : null;
}

/** The content type for a file we serve, or null if we don't serve that kind. */
export function contentTypeOf(file: string): string | null {
  const dot = file.lastIndexOf('.');
  const extension = dot === -1 ? '' : file.slice(dot).toLowerCase();
  return PROTOTYPE_TYPES[extension] ?? null;
}

/**
 * The files of one prototype at a commit that we serve or copy, as paths
 * inside its folder ("index.html", "css/app.css"), with their text.
 */
export async function prototypeFiles(
  repo: Repo,
  source: PrototypeSource,
): Promise<Map<string, string>> {
  const folder = prototypeFolder(source.slug, source.member);
  const { stdout } = await git(
    repo.root,
    ['ls-tree', '-r', '-z', '--name-only', source.rev, '--', `${folder}/`],
    { allowFailure: true },
  );
  const inside = stdout
    .split('\0')
    .filter((file) => file.startsWith(`${folder}/`))
    .map((file) => file.slice(folder.length + 1))
    .filter((file) => servablePath(file) !== null);
  const blobs = await readBlobs(
    repo.root,
    inside.map((file) => `${source.rev}:${folder}/${file}`),
  );
  const files = new Map<string, string>();
  for (const file of inside) {
    const text = blobs.get(`${source.rev}:${folder}/${file}`);
    if (text !== null && text !== undefined) {
      files.set(file, text);
    }
  }
  return files;
}
