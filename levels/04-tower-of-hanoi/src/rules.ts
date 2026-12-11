import type { RiddleRules } from '@riddle/engine';

/** Number of discs. Disc sizes are 1 (smallest) to DISCS (largest). */
export const DISCS = 4;
export type Peg = 0 | 1 | 2;
export const PEGS: Peg[] = [0, 1, 2];

/** Each pillar's stack, bottom disc first. */
export interface State {
  pegs: [number[], number[], number[]];
}

/** Move the top disc of one pillar onto another. */
export interface Move {
  from: Peg;
  to: Peg;
}

export const PEG_NAMES = ['left', 'middle', 'right'] as const;

export const top = (s: State, p: Peg): number | undefined => s.pegs[p][s.pegs[p].length - 1];

/** Can the top disc of `from` go onto `to`? Never a bigger disc on a smaller one. */
export function canMove(s: State, from: Peg, to: Peg): boolean {
  if (from === to) return false;
  const d = top(s, from);
  if (d === undefined) return false;
  const t = top(s, to);
  return t === undefined || t > d;
}

/** The tower with any number of discs. */
export function makeRules(discs: number): RiddleRules<State, Move> {
  const discName = (d: number) => (d === 1 ? 'the smallest disc' : d === discs ? 'the biggest disc' : `disc ${d}`);
  return {
    initialState: { pegs: [Array.from({ length: discs }, (_, i) => discs - i), [], []] },

    legalMoves(s) {
      const moves: Move[] = [];
      for (const from of PEGS) for (const to of PEGS) if (canMove(s, from, to)) moves.push({ from, to });
      return moves;
    },

    apply(s, m) {
      const pegs = s.pegs.map((p) => p.slice()) as State['pegs'];
      const d = pegs[m.from].pop();
      if (d !== undefined) pegs[m.to].push(d);
      return { pegs };
    },

    // No way to lose: illegal moves are never offered. The goal is the whole tower on the right pillar.
    status: (s) => (s.pegs[2].length === discs ? { kind: 'won' } : { kind: 'playing' }),

    key: (s) => s.pegs.map((p) => p.join('')).join('|'),

    // The hint's words, and the moves list's button names (which fall back to these): one name for one move, so a
    // VoiceOver player who hears the hint finds its button by ear. A disc that is neither the smallest nor the biggest
    // goes by its number, as the line after each move counts them; the discs carry none, so the rules card says how
    // they count, and Hint's ring shows a sighted player which disc it is. No "from the … pillar": only the top disc
    // of a pillar can move, so the disc says where it comes from, and the name is short enough to hear in a list of three.
    describeMove(m, s) {
      return `Move ${discName(top(s, m.from)!)} to the ${PEG_NAMES[m.to]} pillar`;
    },

    // Spoken after every move: each pillar's discs, bottom first, by size (1 is the smallest).
    describeState(s) {
      const pillar = (p: Peg) => `${PEG_NAMES[p][0].toUpperCase()}${PEG_NAMES[p].slice(1)} pillar: ${s.pegs[p].length ? s.pegs[p].join(', ') : 'empty'}.`;
      return PEGS.map(pillar).join(' ');
    },
  };
}

export const rules = makeRules(DISCS);
