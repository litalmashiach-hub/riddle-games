import { isPickOf, type RiddleRules } from '@riddle/engine';

export type Side = 'L' | 'R';
export type Explorer = 'e0' | 'e1' | 'e2';
export type Guardian = 'g0' | 'g1' | 'g2';
export type Who = Explorer | Guardian;

export const EXPLORERS: Explorer[] = ['e0', 'e1', 'e2'];
export const GUARDIANS: Guardian[] = ['g0', 'g1', 'g2'];
export const EVERYONE: Who[] = [...EXPLORERS, ...GUARDIANS];
export const BOAT_SEATS = 2;

export const isExplorer = (w: Who): w is Explorer => w[0] === 'e';

/** Where everyone stands, plus which bank the boat is moored at. */
export type State = { boat: Side } & Record<Who, Side>;

/** One crossing: one or two riders on the boat's bank sail to the other bank. */
export interface Move {
  riders: Who[];
}

export const other = (s: Side): Side => (s === 'L' ? 'R' : 'L');

export function countOn(s: State, bank: Side) {
  let explorers = 0;
  let guardians = 0;
  for (const w of EVERYONE) {
    if (s[w] !== bank) continue;
    if (isExplorer(w)) explorers++;
    else guardians++;
  }
  return { explorers, guardians };
}

/** The bank (if any) where guardians outnumber explorers who are there. */
export function dangerBank(s: State): Side | null {
  for (const bank of ['L', 'R'] as Side[]) {
    const { explorers, guardians } = countOn(s, bank);
    if (explorers > 0 && guardians > explorers) return bank;
  }
  return null;
}

/** True if this group can sail from the boat's bank. */
export function canSail(s: State, riders: Who[]) {
  return riders.length >= 1 && riders.length <= BOAT_SEATS && new Set(riders).size === riders.length && riders.every((w) => s[w] === s.boat);
}

function describeGroup(riders: Who[]) {
  const e = riders.filter(isExplorer).length;
  const g = riders.length - e;
  if (e === 2) return 'two explorers';
  if (g === 2) return 'two guardians';
  if (e === 1 && g === 1) return 'an explorer and a guardian';
  return e === 1 ? 'one explorer' : 'one guardian';
}

export const rules: RiddleRules<State, Move> = {
  initialState: { boat: 'L', e0: 'L', e1: 'L', e2: 'L', g0: 'L', g1: 'L', g2: 'L' },

  // Explorers are interchangeable and so are guardians, so offer one move per kind of group,
  // always using the first available explorer/guardian. The scene may send any of them.
  legalMoves(s) {
    const es = EXPLORERS.filter((w) => s[w] === s.boat);
    const gs = GUARDIANS.filter((w) => s[w] === s.boat);
    const groups: Who[][] = [];
    if (es.length >= 2) groups.push([es[0], es[1]]);
    if (es.length >= 1 && gs.length >= 1) groups.push([es[0], gs[0]]);
    if (gs.length >= 2) groups.push([gs[0], gs[1]]);
    if (es.length >= 1) groups.push([es[0]]);
    if (gs.length >= 1) groups.push([gs[0]]);
    return groups.map((riders) => ({ riders }));
  },

  // Any explorer and any guardian at the boat, a pair in either order.
  isLegal: (s, m) => isPickOf(m.riders, EVERYONE.filter((w) => s[w] === s.boat), BOAT_SEATS),

  apply(s, m) {
    const next: State = { ...s, boat: other(s.boat) };
    for (const w of m.riders) next[w] = other(s[w]);
    return next;
  },

  status(s) {
    if (dangerBank(s)) return { kind: 'lost', reason: 'Outnumbered! The stone guardians booped the explorers right into the lake. Splash!' };
    if (EVERYONE.every((w) => s[w] === 'R')) return { kind: 'won' };
    return { kind: 'playing' };
  },

  key(s) {
    const { explorers, guardians } = countOn(s, 'L');
    return `${s.boat}${explorers}${guardians}`;
  },

  // The hint's words, and the moves list's button names (which fall back to these): one name for one move, so a
  // VoiceOver player who hears the hint finds its button by ear. Not "Sail … across": the scene has its own "Sail
  // across" button, and two buttons that sound alike would leave a VoiceOver player guessing which one they are on
  // (as in level 1).
  describeMove(m, s) {
    return s.boat === 'L' ? `Take ${describeGroup(m.riders)} across` : `Bring ${describeGroup(m.riders)} back`;
  },

  // Spoken after every move: how many of each are on each bank, and where the barge is ("barge", as the rules card and the scene say).
  describeState(s) {
    const WORDS = ['', 'one', 'two', 'three'];
    const bank = (side: Side) => {
      const { explorers: e, guardians: g } = countOn(s, side);
      const who = [
        s.boat === side ? 'the barge' : null,
        e ? `${WORDS[e]} ${e === 1 ? 'explorer' : 'explorers'}` : null,
        g ? `${WORDS[g]} ${g === 1 ? 'guardian' : 'guardians'}` : null,
      ].filter(Boolean) as string[];
      if (who.length === 0) return 'nobody';
      return who.length === 1 ? who[0] : `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}`;
    };
    return `Near bank: ${bank('L')}. Far bank: ${bank('R')}.`;
  },
};
