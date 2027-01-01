import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

/**
 * Ways to draw on a 2D canvas that Safari only has since iOS 16 or later. The website also opens on iOS 15.4 and 15.5.
 * There such a call throws while the scene is made, and the player gets "This level can't be shown" instead of the
 * level, as in levels 19 and 28 once. Round corners: `arcTo`, as in level 19's art.ts.
 */
const TOO_NEW = /\.(roundRect|createConicGradient)\s*\(|\bnew OffscreenCanvas\b/;

it('no scene draws with a canvas call that iOS 15 does not have', () => {
  const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name.startsWith('dist')) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(path);
    }
  };
  for (const top of ['apps', 'levels', 'packages']) walk(join(repo, top));
  const text = files.map((f) => ({ file: relative(repo, f), code: readFileSync(f, 'utf8') }));
  // The scan really reads the drawings.
  expect(text.filter((t) => t.code.includes("getContext('2d')")).length).toBeGreaterThan(4);
  expect(text.filter((t) => TOO_NEW.test(t.code)).map((t) => t.file)).toEqual([]);
});
