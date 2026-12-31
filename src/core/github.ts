// GitHub helpers. We only build links here; opening pull requests through
// the `gh` tool happens in the `done` command, and only if `gh` is installed.

/** "owner/repo" for a GitHub remote URL, or null for other hosts and local paths. */
export function githubRepoPath(remoteUrl: string): string | null {
  const patterns = [
    /^https:\/\/(?:[^@/]+@)?github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/,
    /^git@github\.com:([^/]+\/[^/]+?)(?:\.git)?$/,
    /^ssh:\/\/git@github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(remoteUrl.trim());
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

/**
 * The page where people read the code, or null if the remote isn't GitHub (we
 * can't know another host's page). It's built from the owner and name only, so
 * a password or token in the remote URL never gets into a report.
 */
export function repoPageUrl(remoteUrl: string | null): string | null {
  const repoPath = remoteUrl === null ? null : githubRepoPath(remoteUrl);
  return repoPath === null ? null : `https://github.com/${repoPath}`;
}

/** The "open a pull request" page for `head` into `base`, or null if the remote isn't GitHub. */
export function compareUrl(remoteUrl: string | null, base: string, head: string): string | null {
  const repoPath = remoteUrl === null ? null : githubRepoPath(remoteUrl);
  return repoPath === null
    ? null
    : `https://github.com/${repoPath}/compare/${base}...${head}?expand=1`;
}

/**
 * Where GitHub's checks run, when they merge tasks by themselves (merge: auto
 * and a GitHub remote, docs/SPEC.md section 18.7); null otherwise.
 */
export function checksPage(
  settings: { merge: 'auto' | 'leader' },
  remoteUrl: string | null,
): string | null {
  const page = settings.merge === 'auto' ? repoPageUrl(remoteUrl) : null;
  return page === null ? null : `${page}/actions`;
}
