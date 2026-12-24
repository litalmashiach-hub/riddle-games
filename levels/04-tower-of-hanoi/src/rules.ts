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

    // The hint's words name a disc as the screen shows it. The discs carry no numbers, so one that is neither the
    // smallest nor the biggest is "the top disc" of its pillar: only a pillar's top disc can move, and the hint says
    // which pillar. The moves list below keeps the numbers: its listener hears each pillar's discs by number.
    describeMove(m, s) {
      const d = top(s, m.from)!;
      return `Move ${d === 1 || d === discs ? discName(d) : 'the top disc'} from the ${PEG_NAMES[m.from]} pillar to the ${PEG_NAMES[m.to]} pillar`;
    },

    // The moves list's button names: the hint's words without "from the … pillar". Only the top disc of a pillar
    // can move, so the disc says where it comes from, and the name is short enough to hear in a list of three.
    moveLabel(m, s) {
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
