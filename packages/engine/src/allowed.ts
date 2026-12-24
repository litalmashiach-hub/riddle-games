import type { RiddleRules } from './types';

/**
 * A move that was written down (a saved run's, levelSave.ts) as a move the player may make from this state, or
 * undefined. It is the rules' own object where `legalMoves` lists it, matched by its stored form. Where it doesn't,
 * the rules' `isLegal` decides, and the move is taken as it was made: in level 12 even the order of the coins on a
 * pan counts in how the vault answers, so a listed move that is only alike would not do.
 */
export function allowedMove<S, M>(rules: RiddleRules<S, M>, state: S, written: unknown): M | undefined {
  const want = JSON.stringify(written);
  const listed = rules.legalMoves(state).find((m) => JSON.stringify(m) === want);
  if (listed !== undefined) return listed;
  try {
    return rules.isLegal?.(state, written as M) ? (written as M) : undefined;
  } catch {
    // Not even the shape of a move: a damaged save.
    return undefined;
  }
}

/**
 * For `isLegal`: true for a list of one to `max` different things, in any order, that are all in `from`. False for
 * anything else a damaged save may hold.
 */
export function isPickOf<T>(picked: readonly T[], from: readonly T[], max: number): boolean {
  return Array.isArray(picked) && picked.length >= 1 && picked.length <= max && new Set(picked).size === picked.length && picked.every((p) => from.includes(p));
}
