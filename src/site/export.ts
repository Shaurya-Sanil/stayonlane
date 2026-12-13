// `stayonlane site`: the same pages as `ui`, as a read-only website in a
// folder (docs/SPEC.md section 12.5). Everything goes inside one index.html
// (the team's data, the JavaScript and the CSS), so it works on GitHub Pages
// under any sub-path, on any other static host, and opened straight from disk.

import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Board } from '../core/board.js';
import { LanesError } from '../core/errors.js';
import { git } from '../core/git.js';
import { OLD_NAME } from '../core/legacy.js';
import { loadView } from '../core/ops/view.js';
import { findPrototypeSources, prototypeFiles } from '../core/prototype-files.js';
import { prototypeFolder } from '../core/prototypes.js';
import type { Repo } from '../core/repo.js';
import { loadSnapshot } from '../core/snapshot.js';
import type { Snapshot } from '../core/snapshot-types.js';
import { WEB_DIR, requireBuiltPages } from '../ui/server.js';
import { SNAPSHOT_ELEMENT_ID } from './inline-data.js';

/** The file that marks a folder as ours: we may replace what's in it. */
export const SITE_MARKER = '.stayonlane-site';
/** A folder `site` wrote before the rename is still ours to replace. */
const OLD_SITE_MARKER = `.${OLD_NAME}-site`;

const MARKER_TEXT =
  'This folder was made by `stayonlane site`. Each run replaces everything in it,\n' +
  'so keep your own files somewhere else.\n';

export interface SiteOptions {
  /** The folder to write, absolute or relative to `cwd`. */
  out: string;
  /** Where `out` is relative to (the folder the command runs in). */
  cwd: string;
  /** Where the built pages are (tests may point elsewhere). */
  webDir?: string;
  now?: Date;
}

export interface SiteResult {
  snapshot: Snapshot;
  /** The files written, relative to the folder, POSIX style, sorted. */
  files: string[];
  /**
   * The folder as a repo path (e.g. "_site/") if it's inside the repo and
   * not in .gitignore: git then sees it as new files. Otherwise null.
   */
  notIgnored: string | null;
}

export async function exportSite(repo: Repo, options: SiteOptions): Promise<SiteResult> {
  const webDir = options.webDir ?? WEB_DIR;
  await requireBuiltPages(webDir);
  const view = await loadView(repo);
  const snapshot = await loadSnapshot(repo, 'site', options.now, view);
  const out = path.resolve(options.cwd, options.out);
  // For messages: the folder as you'd type it, e.g. "_site/".
  const shown = `${path.relative(options.cwd, out).split(path.sep).join('/') || '.'}/`;

  await prepareFolder(out, shown, snapshot.command);
  const html = await readFile(path.join(webDir, 'index.html'), 'utf8');
  // The data first: the JavaScript could contain the text "</head>".
  const page = await inlineAssets(withSnapshot(html, snapshot), webDir);
  await writeFile(path.join(out, 'index.html'), page);
  await writeFile(path.join(out, SITE_MARKER), MARKER_TEXT);
  await copyPrototypes(repo, view.board, view.team.config.settings.remote, out);

  return {
    snapshot,
    files: (await listFiles(out)).sort(),
    notIgnored: await notIgnored(repo, out),
  };
}

/**
 * The merged prototypes, as files next to the page (prototypes/<round>/<id>/),
 * so the page can show them in frames. Read from main's commit, never from
 * this folder's files; only the text files `ui` would serve.
 */
async function copyPrototypes(repo: Repo, board: Board, remote: string, out: string) {
  const sources = await findPrototypeSources(repo, board, remote, false);
  for (const source of sources.values()) {
    const folder = path.join(out, ...prototypeFolder(source.slug, source.member).split('/'));
    for (const [file, text] of await prototypeFiles(repo, source)) {
      const target = path.join(folder, ...file.split('/'));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, text);
    }
  }
}

/** The folder as a repo path, if git would see its files as new (inside the repo, not ignored). */
async function notIgnored(repo: Repo, out: string): Promise<string | null> {
  const relative = path.relative(repo.root, out);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  const folder = `${relative.split(path.sep).join('/')}/`;
  // Exit code 0: a .gitignore rule covers it.
  const check = await git(repo.root, ['check-ignore', '-q', folder], { allowFailure: true });
  return check.code === 0 ? null : folder;
}

/**
 * Makes sure we may write into `out`: it's new, empty, or made by us (it has
 * the marker). We never write into a folder holding someone's own files.
 */
async function prepareFolder(out: string, shown: string, command: string): Promise<void> {
  let entries: string[];
  try {
    if (!(await stat(out)).isDirectory()) {
      throw new LanesError(
        `${shown.slice(0, -1)} is a file, not a folder.`,
        `${command} site --out <a new folder>`,
      );
    }
    entries = await readdir(out);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      await mkdir(out, { recursive: true });
      return;
    }
    throw error;
  }
  if (entries.length > 0 && !entries.includes(SITE_MARKER) && !entries.includes(OLD_SITE_MARKER)) {
    throw new LanesError(
      `${shown} already has files that stayonlane didn't write, so it won't touch them.`,
      `${command} site --out <a new or empty folder>   (e.g. _site)`,
    );
  }
  // Ours: empty it, so files from an older build (assets get new names) don't pile up.
  await Promise.all(
    entries.map((entry) => rm(path.join(out, entry), { recursive: true, force: true })),
  );
}

/**
 * Puts the data into the page, where the page's JavaScript looks for it.
 * Every "<" in the JSON becomes "<" (the same character, as JSON reads
 * it), so a task titled "</script>" can't end the tag early.
 */
export function withSnapshot(html: string, snapshot: Snapshot): string {
  const json = JSON.stringify(snapshot).replace(/</g, '\\u003c');
  const tag = `<script type="application/json" id="${SNAPSHOT_ELEMENT_ID}">${json}</script>`;
  if (!html.includes('</head>')) {
    throw new Error('the built index.html has no </head>');
  }
  // A function, not a string: a "$" in the data must not be read as a pattern.
  return html.replace('</head>', () => `  ${tag}\n  </head>`);
}

// <script type="module" crossorigin src="./assets/index-x.js"></script>, as Vite writes it.
const SCRIPT_TAG = /<script\b[^>]*\bsrc="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/g;
// <link rel="stylesheet" crossorigin href="./assets/index-x.css">
const STYLE_TAG = /<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\.\/(assets\/[^"]+\.css)"[^>]*>/g;

/**
 * Writes the page's JavaScript and CSS into the page itself, so the site is
 * one file. A browser won't load a script file next to a page opened from
 * disk (file://), but it runs a script written inside the page.
 */
export async function inlineAssets(html: string, webDir: string): Promise<string> {
  const read = (asset: string) => readFile(path.join(webDir, ...asset.split('/')), 'utf8');
  const leftover = html.replace(SCRIPT_TAG, '').replace(STYLE_TAG, '');
  if (/\b(src|href)="\.\//.test(leftover)) {
    // A new kind of file in the build (an image, a second script): a bug for us to fix.
    throw new Error('the built index.html loads a file that site does not put inside it.');
  }
  let page = html;
  for (const [tag, asset = ''] of html.matchAll(SCRIPT_TAG)) {
    const code = insideTag('script', await read(asset));
    page = page.replace(tag, () => `<script type="module">${code}</script>`);
  }
  for (const [tag, asset = ''] of html.matchAll(STYLE_TAG)) {
    const css = insideTag('style', await read(asset));
    page = page.replace(tag, () => `<style>${css}</style>`);
  }
  return page;
}

/**
 * The browser ends a <script> at the first "</script" in it, even inside a
 * JavaScript string (and "<!--" can confuse it too), so we write those as
 * "<\/script" and "<\!--": the same text once JavaScript (or CSS) reads it.
 */
function insideTag(tag: 'script' | 'style', text: string): string {
  const escaped = text.replace(new RegExp(`</(${tag})`, 'gi'), '<\\/$1');
  return tag === 'script' ? escaped.replace(/<!--/g, '<\\!--') : escaped;
}

async function listFiles(folder: string, prefix = ''): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(path.join(folder, entry.name), relative)));
    } else {
      files.push(relative);
    }
  }
  return files;
}
