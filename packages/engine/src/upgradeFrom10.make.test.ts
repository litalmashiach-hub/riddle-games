import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { LEVELS } from '../../../apps/web/src/levels';
import { LEVEL_SAVE_KEY, readLevelSave, writeLevelSave } from './levelSave';
import { loadProgress, markGuideSeen, recordStars, saveProgress } from './progress';
import { solve } from './solver';
import type { RiddleRules } from './types';

/**
 * Makes `upgradeFrom10.saves.json`, the saves that the launch version (1.0, commit 27fabe0) writes, for
 * upgradeFrom10.test.ts. It runs only when asked, on a checkout of that version, so that the saves are written by
 * 1.0's own code and not by this branch's:
 *
 *   git worktree add ../v1.0 27fabe0 && cp packages/engine/src/upgradeFrom10.make.test.ts ../v1.0/packages/engine/src/
 *   cd ../v1.0 && pnpm install && MAKE_SAVES_1_0=<this checkout>/packages/engine/src/upgradeFrom10.saves.json \
 *     pnpm vitest run packages/engine/src/upgradeFrom10.make.test.ts
 *
 * For every level: an unfinished run cut halfway along a shortest win (one move undone, one hint), one a move short
 * of the win, the first move alone (two hints), and five random runs that stay in play (some moves undone, up to
 * two hints), from a fixed seed. Then progress (stars, guides seen, and the app's rating days) and every setting
 * changed from its default.
 */
const OUT = process.env.MAKE_SAVES_1_0;

/** A stand-in for the page's localStorage (vitest runs in node, which has none). */
const store = new Map<string, string>();

it.runIf(!!OUT)('writes the launch version’s saves', async () => {
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const built = await Promise.all(LEVELS.filter((l) => l.level).map((l) => l.level!.load()));
  expect(built).toHaveLength(35);
  const levels: Record<string, { save: string; moves: number; undone: number; hints: number }[]> = {};
  for (const level of built) {
    const rules = level.rules as RiddleRules<unknown, unknown>;
    const path = solve(rules)?.moves ?? [];
    const runs: { moves: unknown[]; undone: number; hints: number }[] = [
      { moves: path.slice(0, Math.max(1, Math.floor(path.length / 2))), undone: 1, hints: 1 },
      { moves: path.slice(0, path.length - 1), undone: 0, hints: 0 },
      { moves: path.slice(0, 1), undone: 0, hints: 2 },
    ];
    for (let r = 0; r < 5; r++) {
      let s = rules.initialState;
      const moves: unknown[] = [];
      const len = 1 + Math.floor(rnd() * 12);
      for (let i = 0; i < len; i++) {
        const legal = rules.legalMoves(s).filter((m) => rules.status(rules.apply(s, m)).kind === 'playing');
        if (!legal.length) break;
        const m = legal[Math.floor(rnd() * legal.length)];
        moves.push(m);
        s = rules.apply(s, m);
      }
      if (moves.length) runs.push({ moves, undone: Math.floor(rnd() * Math.min(3, moves.length + 1)), hints: Math.floor(rnd() * 3) });
    }
    levels[level.id] = [];
    for (const run of runs) {
      const history = [rules.initialState];
      for (const m of run.moves) history.push(rules.apply(history[history.length - 1], m));
      // `undone` moves taken back into the redo list, as the play session's Undo does; at least one move stays.
      const keep = run.moves.length - Math.min(run.undone, run.moves.length - 1);
      if (rules.status(history[keep]).kind !== 'playing') continue;
      const future = run.moves.slice(keep).map((move, i) => ({ move, state: history[keep + i + 1] }));
      store.delete(LEVEL_SAVE_KEY);
      writeLevelSave(level, { history: history.slice(0, keep + 1), moves: run.moves.slice(0, keep), future, hintsUsed: run.hints });
      const save = store.get(LEVEL_SAVE_KEY);
      if (!save || !readLevelSave()) continue;
      levels[level.id].push({ save, moves: keep, undone: future.length, hints: run.hints });
    }
    expect(levels[level.id].length, level.id).toBeGreaterThan(0);
  }
  store.clear();
  let p = loadProgress();
  p = recordStars(p, 'wolf-two-sheep', 3);
  p = recordStars(p, 'wolf-goat-cabbage', 2);
  p = recordStars(p, 'tower-of-hanoi', 1);
  p = recordStars(p, 'lantern-lock', 3);
  p = markGuideSeen(p, 'wolf-two-sheep');
  saveProgress({ ...p, firstWin: '2026-12-01', ratingAsked: { day: '2026-12-05', solved: 4 } });
  const { useSettings } = await import('../../fx/src/settings');
  useSettings.getState().setQuality('low');
  useSettings.getState().toggleSound();
  useSettings.getState().toggleMusic();
  const progress = store.get('riddle-games:progress:v1');
  const settings = store.get('riddle-games:settings:v1');
  const lines = Object.entries(levels).map(([id, list]) => `  ${JSON.stringify(id)}: [\n${list.map((s) => `   ${JSON.stringify(s)}`).join(',\n')}\n  ]`);
  const json = `{\n "madeBy": "packages/engine/src/upgradeFrom10.make.test.ts on the launch version",\n "progress": ${JSON.stringify(progress)},\n "settings": ${JSON.stringify(settings)},\n "levels": {\n${lines.join(',\n')}\n }\n}\n`;
  writeFileSync(OUT!.startsWith('/') ? OUT! : join(dirname(fileURLToPath(import.meta.url)), OUT!), json);
});
