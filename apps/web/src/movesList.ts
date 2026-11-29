import type { RiddleRules, RiddleStatus } from '@riddle/engine';

/**
 * The moves list: a way to play a level with no tap on the 3D scene, for a player who uses VoiceOver.
 * The level's own rules already list every legal move and put each in words (that is how the hint is written),
 * so the list is built from them, and any level whose rules can say their state (`describeState`) gets one.
 * Plain functions, so the unit tests can hold the words. See docs/voiceover.md.
 */

export interface MoveChoice<M> {
  move: M;
  /** The button's name, e.g. "Take the wolf across". */
  label: string;
}

/** True when a level's rules can drive a moves list. */
export const hasMovesList = (rules: RiddleRules<any, any>) => typeof rules.describeState === 'function';

/**
 * The moves a player can make now, one per button, in the rules' own order. Two moves that lead to the same
 * position (level 1's two sheep: the rules count sheep, not which one) are one button. Two that lead to different
 * positions stay two, even with the same words: then the level needs a `moveLabel` that tells them apart.
 */
export function moveChoices<S, M>(rules: RiddleRules<S, M>, state: S): MoveChoice<M>[] {
  const seen = new Set<string>();
  const out: MoveChoice<M>[] = [];
  for (const move of rules.legalMoves(state)) {
    const to = rules.key(rules.apply(state, move));
    if (seen.has(to)) continue;
    seen.add(to);
    out.push({ move, label: rules.moveLabel ? rules.moveLabel(move, state) : rules.describeMove(move, state) });
  }
  return out;
}

/**
 * What the list's live region says: the state after each move, or how the level ended. Short, as it is heard
 * after every move: "Near bank: the wolf. Far bank: the boat and both sheep."
 */
export function spokenState<S>(rules: RiddleRules<S, any>, state: S, status: RiddleStatus, moveCount: number, moveNoun: string): string {
  // A loss says only where everyone was left. The loss card, which takes the focus, says "Oh no!" and the reason
  // in its own words; the same opening here would have VoiceOver say it twice.
  if (status.kind === 'lost') return rules.describeState?.(state) ?? '';
  // The win card follows at once, with the stars: the line need not say where everyone stands.
  if (status.kind === 'won') return `Solved in ${moveCount} ${moveNoun}!`;
  return rules.describeState?.(state) ?? '';
}
