import type { RiddleRules } from '@riddle/engine';

/**
 * Lantern Lock: the Chinese rings (the baguenaudier, known in Europe since about 1500 and much older in China).
 *
 * Five lanterns hang in a row on the hollow's gate, all dark. Light all five. But the lanterns are wired the
 * way the old ring puzzle is linked:
 *
 * - the first lantern (on the left) can always be switched;
 * - any other lantern can be switched only when the lantern just before it is lit and every lantern before
 *   that one is dark.
 *
 * So from every position there are at most two switches to choose from, and the way to five lit lanterns is
 * a long there-and-back of 21 switches. A lantern that can't be switched just rattles: the level can't be lost.
 */
export const LANTERNS = 5;

export interface State {
  /** lit[0] is the first lantern, on the left. */
  lit: boolean[];
}

/** Switch lantern `i` (0 is the first): light it if it is dark, put it out if it is lit. */
export interface Move {
  i: number;
}

/** True if the wiring lets lantern `i` be switched now. */
export const canSwitch = (lit: boolean[], i: number) => i === 0 || (lit[i - 1] && lit.slice(0, i - 1).every((on) => !on));

export const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth'] as const;

/**
 * Why lantern `i` can't be switched, in a few words, for the scene's refusal note. The lanterns carry no numbers, so
 * the words say which by its place in the row, as the rules card does.
 */
export function whyNot(lit: boolean[], i: number): string {
  if (!lit[i - 1]) return 'The lantern on its left must be lit';
  const on = lit.slice(0, i - 1).lastIndexOf(true);
  return `The ${ORDINAL[on]} lantern must be dark`;
}

export const rules: RiddleRules<State, Move> = {
  initialState: { lit: Array.from({ length: LANTERNS }, () => false) },
  legalMoves: (s) => s.lit.flatMap((_, i) => (canSwitch(s.lit, i) ? [{ i }] : [])),
  apply: (s, m) => ({ lit: s.lit.map((on, i) => (i === m.i ? !on : on)) }),
  status: (s) => (s.lit.every((on) => on) ? { kind: 'won' } : { kind: 'playing' }),
  key: (s) => s.lit.map((on) => (on ? '1' : '0')).join(''),
  // A lantern by its place in the row, from the left: no number is drawn on the gate.
  describeMove: (m, s) => (s.lit[m.i] ? `Put out the ${ORDINAL[m.i]} lantern` : `Light the ${ORDINAL[m.i]} lantern`),
  // The moves list's words (apps/web/src/movesList.ts), for VoiceOver. Spoken after every switch: each lantern from
  // the left, lit or dark.
  describeState: (s) => `From the left: ${s.lit.map((on) => (on ? 'lit' : 'dark')).join(', ')}.`,
};
