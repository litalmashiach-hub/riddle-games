import type { RiddleRules } from '@riddle/engine';

/** Flask index: 0 = the 8 L flask, 1 = the 5 L flask, 2 = the 3 L flask. */
export type Flask = 0 | 1 | 2;
export const FLASKS: Flask[] = [0, 1, 2];
export const CAPACITY: readonly [number, number, number] = [8, 5, 3];
export const GOAL = 4;

/** Litres of potion in each flask. */
export type State = readonly [number, number, number];

/** Pour from one flask into another until the source is empty or the target is full. */
export interface Move {
  from: Flask;
  to: Flask;
}

/** How many litres a pour would move. 0 means the pour is pointless (empty source or full target). */
export function pourAmount(s: State, from: Flask, to: Flask): number {
  if (from === to) return 0;
  return Math.min(s[from], CAPACITY[to] - s[to]);
}

export const rules: RiddleRules<State, Move> = {
  initialState: [8, 0, 0],

  legalMoves(s) {
    const moves: Move[] = [];
    for (const from of FLASKS) for (const to of FLASKS) if (pourAmount(s, from, to) > 0) moves.push({ from, to });
    return moves;
  },

  apply(s, m) {
    const n = pourAmount(s, m.from, m.to);
    const next = [s[0], s[1], s[2]] as [number, number, number];
    next[m.from] -= n;
    next[m.to] += n;
    return next;
  },

  status(s) {
    // Two flasks of exactly 4 L: that can only be the 8 L and the 5 L flask.
    if (s[0] === GOAL && s[1] === GOAL) return { kind: 'won' };
    return { kind: 'playing' };
  },

  key: (s) => s.join(','),

  // The hint's words: which flask into which, as level 3 says its jugs. "Litre" in full, as VoiceOver reads "L" as a
  // letter. The moves list's button (apps/web/src/movesList.ts) says the same, then what the pour moves: "Pour the 8
  // litre flask into the 5 litre flask: 5 litres". A VoiceOver player who hears the hint finds its button by ear,
  // the one whose name starts with it; the hint stays short enough to keep off the flasks it names at the largest
  // text size on a small iPhone (e2e/tests/hint-names-in-view.spec.ts), which the amount too did not.
  describeMove: (m) => pourWords(m),
  moveLabel: (m, s) => `${pourWords(m)}: ${litres(pourAmount(s, m.from, m.to))}`,

  // Spoken after every pour: what each flask holds. "8 litre flask: 3 litres. 5 litre flask: 5 litres, full. 3 litre flask: empty."
  describeState(s) {
    return FLASKS.map((f) => `${flaskSpoken(f, s[f])}.`).join(' ');
  },
};

/**
 * What one flask holds, as VoiceOver says it: "8 litre flask: 3 litres", "…: empty", "…: 5 litres, full". The state
 * line says it after every pour, and the flask's plaque in the scene too, in place of its "3 / 8 L".
 */
export function flaskSpoken(f: Flask, n: number) {
  return `${CAPACITY[f]} litre flask: ${n === 0 ? 'empty' : n === CAPACITY[f] ? `${litres(n)}, full` : litres(n)}`;
}

const SPOKEN: Record<Flask, string> = { 0: 'the 8 litre flask', 1: 'the 5 litre flask', 2: 'the 3 litre flask' };
/** "Pour the 8 litre flask into the 5 litre flask": the hint, and the start of the move's button. */
const pourWords = (m: Move) => `Pour ${SPOKEN[m.from]} into ${SPOKEN[m.to]}`;
const litres = (n: number) => (n === 1 ? '1 litre' : `${n} litres`);
