import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A win is heard once. The play screen asks for the fanfare (`sfx.win`) when the win card comes
 * (apps/web/src/screens/PlayScreen.tsx, through playWhenHeard, so a win just after a return to the game is not
 * lost); a level's scene celebrates with pictures only. Levels 16 and 19 (and 25 and 28, which use their scenes)
 * used to ask for a copy of their own from the scene, so a player heard the whole fanfare twice in every win.
 *
 * This reads the game's source and fails for any file but the play screen that asks for the fanfare. The browser's
 * side of the same rule is e2e/tests/win-fanfare-once.spec.ts, which wins every level and counts the fanfares.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ASKS_FOR_THE_FANFARE = 'apps/web/src/screens/PlayScreen.tsx';
/** `sfx.win`, called or handed on. */
const FANFARE = /\bsfx\.win\b/;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'dist-app' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** The code of a file without its comments, line numbers kept. */
function code(text: string) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`])\/\/.*$/, '$1'));
}

function fanfaresIn(file: string) {
  const found: string[] = [];
  code(readFileSync(file, 'utf8')).forEach((line, i) => {
    if (FANFARE.test(line)) found.push(`${relative(ROOT, file).split(sep).join('/')}:${i + 1}: ${line.trim()}`);
  });
  return found;
}

describe('a win asks for the fanfare once', () => {
  it('no level asks for the fanfare: the play screen does, when the win card comes', () => {
    const levels = join(ROOT, 'levels');
    const found = readdirSync(levels)
      .filter((name) => /^\d\d-/.test(name))
      .flatMap((name) => sourceFiles(join(levels, name, 'src')))
      .flatMap(fanfaresIn);
    expect(found).toEqual([]);
  });

  it('the play screen asks for it in one place', () => {
    expect(fanfaresIn(join(ROOT, ASKS_FOR_THE_FANFARE))).toHaveLength(1);
  });

  it('nothing else in the game asks for it', () => {
    const found = ['apps', 'packages']
      .flatMap((top) => sourceFiles(join(ROOT, top)))
      .filter((f) => relative(ROOT, f).split(sep).join('/') !== ASKS_FOR_THE_FANFARE)
      .flatMap(fanfaresIn)
      // sfx.ts defines it.
      .filter((line) => !line.startsWith('packages/fx/src/sfx.ts:'));
    expect(found).toEqual([]);
  });
});
