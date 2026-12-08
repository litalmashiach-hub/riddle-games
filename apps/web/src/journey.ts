import type { Progress } from '@riddle/engine';

/** What these helpers need of a map entry (apps/web/src/levels.ts). */
interface Entry {
  id: string;
  number: number;
  /** Set when the level is built; "coming soon" entries have none. */
  level?: unknown;
}

const solved = (p: Progress, id: string) => (p.stars[id] ?? 0) > 0;

/**
 * The level the player is up to, which the sideways map rings in gold and opens on: the first open, built
 * level without a star. Undefined once every built level is solved: the game is finished, and nothing is next.
 */
export function upNext<E extends Entry>(levels: readonly E[], progress: Progress, isOpen: (e: E) => boolean): E | undefined {
  return levels.find((l) => l.level && isOpen(l) && !solved(progress, l.id));
}

/** True when a win of this level finishes the game: it is the last built level, and every other one is solved. */
export function finishesGame(levels: readonly Entry[], id: string, progress: Progress): boolean {
  const built = levels.filter((l) => l.level);
  const last = built[built.length - 1];
  return !!last && last.id === id && built.every((l) => l.id === id || solved(progress, l.id));
}

/**
 * The note that a tap on a locked level's card brings up on the map, so the tap is answered on the screen as well
 * as by the "no" sound, which a muted phone never plays. Levels open one by one, so it names the level the player
 * is up to: "Solve level 1 to open level 2.", or for a level further on, "Level 5 is locked. Levels open one by
 * one: you're up to level 1."
 */
export function lockedLine<E extends Entry>(levels: readonly E[], entry: E, upTo: E | undefined): string {
  const before = levels.filter((l) => l.level && l.number < entry.number);
  const justBefore = before[before.length - 1];
  if (!upTo) return `Level ${entry.number} is locked. Levels open one by one.`;
  if (justBefore && justBefore.id === upTo.id) return `Solve level ${upTo.number} to open level ${entry.number}.`;
  return `Level ${entry.number} is locked. Levels open one by one: you're up to level ${upTo.number}.`;
}
