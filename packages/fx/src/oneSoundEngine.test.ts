import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The game has one sound engine: `gameAudio` in sfx.ts makes the only AudioContext of a sitting, and the
 * effects, the music and every level's own sounds play on it. Before, most level folders made one more engine
 * each and never closed it: a dozen ran at once after a sitting through the levels, where iOS limits how many a
 * page may hold, and each had to be woken and put to sleep rightly around a call.
 *
 * This reads the game's source and fails for any file but sfx.ts that could make an engine. A level that wants a
 * sound of its own asks `gameAudio()` for the engine. The browser's side of the same rule is
 * e2e/tests/one-sound-engine.spec.ts, which opens every level in one sitting and counts the engines made.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** The one file that makes the engine, and the one that wraps the browser's constructor to watch it. */
const MAKES_THE_ENGINE = 'packages/fx/src/sfx.ts';
const WATCHES_THE_ENGINES = 'packages/fx/src/soundLife.ts';

/** How a file gets hold of the constructor of a sound engine, live or rendered to a buffer. */
const ENGINE_CONSTRUCTOR = [
  /\bnew\s+(?:\(?\s*)?(?:window\.|globalThis\.|self\.)?(?:webkit)?(?:Offline)?AudioContext\b/,
  /\b(?:window|globalThis|self)\b[^;\n]{0,24}\.\s*(?:webkit)?(?:Offline)?AudioContext\b/,
  /\bwebkit(?:Offline)?AudioContext\b/,
  // three.js and its React helpers make an engine of their own for a listener.
  /\b(?:AudioListener|PositionalAudio)\b/,
];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'dist-app' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** The code of a file without its comments, line numbers kept. A string that holds "//" is rare here and left as it is. */
function code(text: string) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => (/^\s*\/\//.test(line) ? '' : line));
}

function enginesMadeIn(file: string) {
  const found: string[] = [];
  code(readFileSync(file, 'utf8')).forEach((line, i) => {
    if (ENGINE_CONSTRUCTOR.some((r) => r.test(line))) found.push(`${relative(ROOT, file).split(sep).join('/')}:${i + 1}: ${line.trim()}`);
  });
  return found;
}

describe('one sound engine', () => {
  const files = ['levels', 'apps', 'packages'].flatMap((top) =>
    readdirSync(join(ROOT, top)).flatMap((name) => {
      const src = join(ROOT, top, name, 'src');
      try {
        return statSync(src).isDirectory() ? sourceFiles(src) : [];
      } catch {
        return [];
      }
    }),
  );
  const rel = (file: string) => relative(ROOT, file).split(sep).join('/');

  it('reads the whole game: every level, the app and the shared packages', () => {
    expect(files.filter((f) => rel(f).startsWith('levels/')).length).toBeGreaterThan(100);
    expect(files.map(rel)).toContain(MAKES_THE_ENGINE);
    expect(files.map(rel)).toContain('apps/web/src/main.tsx');
  });

  it('no file but sfx.ts makes a sound engine: a level plays its sounds on gameAudio()', () => {
    const others = files.filter((f) => rel(f) !== MAKES_THE_ENGINE && rel(f) !== WATCHES_THE_ENGINES);
    expect(others.flatMap(enginesMadeIn)).toEqual([]);
  });

  it('sfx.ts makes it in one place only', () => {
    const lines = code(readFileSync(join(ROOT, MAKES_THE_ENGINE), 'utf8'));
    expect(lines.filter((l) => /\bnew\s+\w+\s*\(/.test(l) && /\bAC\b|AudioContext/.test(l))).toHaveLength(1);
  });

  it('the rule itself sees the ways a file could make one', () => {
    const makes = (line: string) => ENGINE_CONSTRUCTOR.some((r) => r.test(line));
    expect(makes('const AC = window.AudioContext || (window as any).webkitAudioContext;')).toBe(true);
    expect(makes('ctx = new AudioContext();')).toBe(true);
    expect(makes('ctx ??= new (window.AudioContext)();')).toBe(true);
    expect(makes('const AC = (globalThis as any).AudioContext;')).toBe(true);
    expect(makes('const off = new OfflineAudioContext(1, 44100, 44100);')).toBe(true);
    expect(makes('const ears = new THREE.AudioListener();')).toBe(true);
    expect(makes('<PositionalAudio url="/pond.mp3" />')).toBe(true);
    // Naming the type, or asking for the shared engine, makes none.
    expect(makes('function blip(a: AudioContext, t: number) {')).toBe(false);
    expect(makes('const a = gameAudio();')).toBe(false);
    expect(makes('audio(): BaseAudioContext | null;')).toBe(false);
  });
});
