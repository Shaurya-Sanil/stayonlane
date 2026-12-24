// Checks the built web UI (dist/web, made by `vite build` in `npm run build`)
// and the promise that makes React affordable: it's only needed to build,
// so people who install stayonlane still download nothing but `yaml`.

import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8'));
}

describe('web build', () => {
  it('loads its files with relative paths, so it works from any folder or URL', () => {
    const html = readFileSync(new URL('../dist/web/index.html', import.meta.url), 'utf8');

    expect(html).toMatch(/<script type="module" crossorigin src="\.\/assets\/[^"]+\.js">/);
    expect(html).not.toMatch(/(src|href)="\/assets\//);
  });

  // Seen in the 0.2.0 screenshots: rows had one fixed height, so a lane with a
  // warning, a task and a next task ran out of its tile on every laptop.
  it('lets a row of tiles grow, so no words are cut off', () => {
    const assets = new URL('../dist/web/assets/', import.meta.url);
    const css = readdirSync(assets)
      .filter((file) => file.endsWith('.css'))
      .map((file) => readFileSync(new URL(file, assets), 'utf8'))
      .join('\n');

    expect(css).toMatch(/grid-auto-rows:minmax\(max\([^;}]*,\s*auto\)/);
  });

  it('keeps yaml as the only runtime dependency', () => {
    const pkg = readJson('../package.json') as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    expect(Object.keys(pkg.dependencies)).toEqual(['yaml']);
    expect(pkg.devDependencies).toHaveProperty('react');
    expect(pkg.devDependencies).toHaveProperty('vite');
  });
});
