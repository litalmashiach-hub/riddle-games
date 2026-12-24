import { solve, type RiddleRules } from '@riddle/engine';

/**
 * Berry Bridges (an "Euler walk", after the seven bridges of Königsberg).
 *
 * Eight islets are joined by twelve reed bridges, and a glow-berry hangs over the middle of each bridge.
 * Bramble the hedgehog picks an islet to start on, then walks from islet to islet. Crossing a bridge
 * collects its berry, and the soggy bridge sinks behind him, so every bridge can be used exactly once.
 * Collect all twelve berries. If Bramble stands on an islet with no bridge left while berries remain, he is stranded.
 *
 * The trick is where to start: only an islet with an odd number of bridges works, and there are exactly two.
 *
 * Islets are numbered left to right: 0 1 2 3 in the back row, 4 5 6 7 in the front row.
 */
export const ISLAND_NAMES = ['lantern', 'mushroom', 'willow', 'boulder', 'stump', 'lotus', 'reed', 'shell'] as const;
export const ISLANDS = ISLAND_NAMES.length;

/** Each bridge joins two islets. */
export const BRIDGES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], // back row
  [4, 5], [5, 6], // front row (there is no bridge between the reed and shell islets)
  [0, 4], [1, 5], [2, 6], [3, 7], // back to front
  [0, 5], [1, 6], [2, 7], // diagonals
];
export const ALL_USED = (1 << BRIDGES.length) - 1;
/** Not on an islet yet: Bramble waits on his leaf raft. */
export const ON_RAFT = -1;

export interface State {
  /** The islet Bramble stands on, or ON_RAFT before the first move. */
  at: number;
  /** Bit i set = bridge i has been crossed and has sunk. */
  used: number;
}

/** Go to this islet: the first move picks the start, every later move crosses the bridge to it. */
export interface Move {
  to: number;
}

/** The bridge between two islets, or -1. */
export function bridgeBetween(a: number, b: number): number {
  return BRIDGES.findIndex(([p, q]) => (p === a && q === b) || (p === b && q === a));
}

export const isUsed = (s: State, bridge: number) => ((s.used >> bridge) & 1) === 1;
export const berriesLeft = (s: State) => BRIDGES.filter((_, i) => !isUsed(s, i)).length;

/** Islets Bramble can walk to right now. */
export function reachable(s: State): number[] {
  if (s.at === ON_RAFT) return Array.from({ length: ISLANDS }, (_, i) => i);
  const out: number[] = [];
  BRIDGES.forEach(([p, q], i) => {
    if (isUsed(s, i)) return;
    if (p === s.at) out.push(q);
    else if (q === s.at) out.push(p);
  });
  return out;
}

export const rules: RiddleRules<State, Move> = {
  initialState: { at: ON_RAFT, used: 0 },
  legalMoves: (s) => reachable(s).map((to) => ({ to })),
  apply: (s, m) => (s.at === ON_RAFT ? { at: m.to, used: s.used } : { at: m.to, used: s.used | (1 << bridgeBetween(s.at, m.to)) }),
  status: (s) => {
    if (s.used === ALL_USED) return { kind: 'won' };
    if (reachable(s).length === 0) {
      const left = berriesLeft(s);
      // The islets carry no names on screen, so the card speaks of the one he stands on.
      return { kind: 'lost', reason: `Bramble is stranded on this islet with ${left} ${left === 1 ? 'berry' : 'berries'} still out of reach!` };
    }
    return { kind: 'playing' };
  },
  key: (s) => `${s.at}|${s.used}`,
  describeMove: (m, s) => (s.at === ON_RAFT ? `Start on the ${ISLAND_NAMES[m.to]} islet` : `Cross the bridge to the ${ISLAND_NAMES[m.to]} islet`),

  // The moves list (apps/web/src/movesList.ts), for VoiceOver. A seeing player counts each islet's bridges on the
  // map and sees which have sunk; the buttons say the same in words: how many bridges an islet has at the start,
  // and how many are still standing from an islet after crossing to it (none means stranded there).
  moveLabel: (m, s) => {
    const name = ISLAND_NAMES[m.to];
    if (s.at === ON_RAFT) {
      const n = bridgesFrom({ at: ON_RAFT, used: 0 }, m.to);
      return `Start on the ${name} islet, with ${n} ${n === 1 ? 'bridge' : 'bridges'}`;
    }
    const after = rules.apply(s, m);
    if (after.used === ALL_USED) return `Cross to the ${name} islet for the last berry`;
    const n = bridgesFrom(after, m.to);
    return `Cross to the ${name} islet, ${n === 0 ? 'no bridge' : n === 1 ? '1 bridge' : `${n} bridges`} on from there`;
  },
  // Spoken after every move: where Bramble is and the berries left. The note after a start that can't win is said
  // by the scene itself, and the loss card says he is stranded with so many berries out of reach: the line repeats
  // neither, and says only where he was left.
  describeState: (s) => {
    if (s.at === ON_RAFT) return `Bramble waits on his raft. ${BRIDGES.length} berries left.`;
    const left = berriesLeft(s);
    const here = `Bramble is on the ${ISLAND_NAMES[s.at]} islet.`;
    return left > 0 && reachable(s).length === 0 ? here : `${here} ${left} ${left === 1 ? 'berry' : 'berries'} left.`;
  },
};

/** Bridges that still stand from an islet. */
function bridgesFrom(s: State, islet: number): number {
  return BRIDGES.filter(([p, q], i) => !isUsed(s, i) && (p === islet || q === islet)).length;
}

/**
 * The islet Bramble started on, worked out from the sunk bridges alone: a walk from A to B leaves A and B
 * with an odd number of sunk bridges each and every other islet even, and a walk back to its start leaves
 * all of them even. ON_RAFT before the first move.
 */
export function startOf(s: State): number {
  if (s.at === ON_RAFT) return ON_RAFT;
  for (let i = 0; i < ISLANDS; i++) {
    if (i === s.at) continue;
    const sunk = BRIDGES.filter(([a, b], k) => isUsed(s, k) && (a === i || b === i)).length;
    if (sunk % 2) return i;
  }
  return s.at;
}

/** True when Bramble is still walking but can no longer cross every bridge, whatever he does next. */
export function noWinLeft(s: State): boolean {
  return s.at !== ON_RAFT && rules.status(s).kind === 'playing' && solve(rules, s) === null;
}

/** True when the start itself was the mistake: from that islet no walk crosses every bridge. */
export function badStart(s: State): boolean {
  const start = startOf(s);
  return start !== ON_RAFT && solve(rules, { at: start, used: 0 }) === null;
}
