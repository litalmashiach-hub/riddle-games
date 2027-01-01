import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

/**
 * Colours that Safari only reads since iOS 16.2: a gradient "in oklab" and a mix of colours. The website also opens on
 * older ones. There the whole line is dropped, so a gold button has no fill, and a title painted by its gradient can't
 * be seen at all. Tailwind's old gradient names (`bg-gradient-to-`…) and its plain names for round gradients write such
 * a line and nothing else. Its new straight ones (`bg-linear-to-`…), a round one with its place in brackets and its
 * see-through colours (`text-white/80`) are read by older browsers too.
 */
const TOO_NEW = /\bbg-(gradient-to-|(radial|conic)(?!-\[))|(gradient\(|bg-(linear|radial|conic)-\[)[^,;)\]]*(?<![a-z])in[\s_]|\bcolor-mix\(/i;

it('no colour is written in a way that iOS 15 cannot read', () => {
  const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || /^dist(-app)?$/.test(e.name)) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else if (/\.(tsx?|css|html)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(path);
    }
  };
  for (const top of ['apps/web', 'levels', 'packages']) walk(join(repo, top));
  const text = files.map((f) => ({ file: relative(repo, f), code: readFileSync(f, 'utf8') }));
  // The scan really reads the buttons and the style sheet.
  expect(text.filter((t) => /gradient\(|bg-linear-to-/.test(t.code)).length).toBeGreaterThan(10);
  expect(text.filter((t) => TOO_NEW.test(t.code)).map((t) => t.file)).toEqual([]);
});
