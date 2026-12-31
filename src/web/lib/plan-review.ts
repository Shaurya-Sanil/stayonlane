// Words for the plan card (components/PlanReview.tsx). No DOM here.

/** "src/pages and src/components": folders, not globs, for people. */
export function folderWords(paths: string[]): string {
  const folders = paths.map((glob) => glob.replace(/\/\*\*?$/, ''));
  const last = folders.at(-1) ?? '';
  return folders.length < 2 ? last : `${folders.slice(0, -1).join(', ')} and ${last}`;
}
