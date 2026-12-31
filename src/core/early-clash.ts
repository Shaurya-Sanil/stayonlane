// A quick look for two people in one file, right after an AI's edit
// (docs/SPEC.md section 17.3).
//
// The full check runs at most once a minute, and an AI can edit, commit and
// push faster than that. So each check also saves which files teammates are
// changing, and after an edit we only compare: one `git status`, no download.
//
// The AI hooks load this file after every edit: keep its imports small.

import { branchMember } from './branches.js';
import { WITHOUT_LOCKS, git } from './git.js';
import { clashKey, type News } from './news.js';

/**
 * Files you're changing now that a teammate's unfinished task changes too, as
 * clash keys nobody was told about yet. Only a hint: what we saved can be a
 * minute old, so the caller looks properly before saying anything.
 */
export async function possibleClashes(folder: string, news: News): Promise<string[]> {
  const theirs = Object.entries(news.seen?.theirFiles ?? {});
  if (theirs.length === 0) {
    return [];
  }
  const { branch, files } = await uncommittedFiles(folder);
  const me = branchMember(branch);
  const yourTask = news.seen?.tasks.find(
    ({ owner, state }) => me !== null && owner === me && state === 'in-progress',
  )?.id;
  if (yourTask === undefined) {
    return [];
  }
  const edited = new Set(files);
  return theirs
    .filter(([theirTask]) => theirTask !== yourTask) // You're helping them with it.
    .flatMap(([theirTask, theirFiles]) =>
      theirFiles
        .filter((file) => edited.has(file))
        .map((file) => clashKey(yourTask, theirTask, file)),
    )
    .filter((key) => !news.seen?.clashes.includes(key));
}

/** The branch you're on ("" if none), and the files you changed or added and haven't committed. */
export async function uncommittedFiles(
  folder: string,
): Promise<{ branch: string; files: string[] }> {
  const { stdout } = await git(
    folder,
    ['status', '--porcelain', '--branch', '-z', '--no-renames', '--untracked-files=all'],
    { allowFailure: true, env: WITHOUT_LOCKS },
  );
  // First "## branch...remote/branch [ahead 1]", then one "XY path" per file
  // (without renames there's never a second path).
  const [header = '', ...entries] = stdout.split('\0');
  return {
    branch: header.replace(/^## /, '').split('...')[0] ?? '',
    files: entries.filter((entry) => entry.length > 3).map((entry) => entry.slice(3)),
  };
}
