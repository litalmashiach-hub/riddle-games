import type { RiddleRules } from '@riddle/engine';

export type Side = 'L' | 'R';
export type Explorer = 'pip' | 'juno' | 'bram' | 'mo';
/** Fastest first. */
export const EXPLORERS: Explorer[] = ['pip', 'juno', 'bram', 'mo'];

/** Minutes each explorer needs to cross the bridge alone. */
export const MINUTES: Record<Explorer, number> = { pip: 1, juno: 2, bram: 5, mo: 10 };
export const NAMES: Record<Explorer, string> = { pip: 'Pip', juno: 'Juno', bram: 'Bram', mo: 'Grandpa Mo' };

/** How long the torch burns. */
export const TORCH_MINUTES = 17;
/** What a screen reader says for the torch clock: the words the moves list ends its line with, without the full stop. */
export const torchTimeSpoken = (minutes: number) => `Torch time: ${minutes} of ${TORCH_MINUTES} minutes`;

/** Which side everyone is on, where the torch is, and the minutes used so far. */
export interface State {
  torch: Side;
  pip: Side;
  juno: Side;
  bram: Side;
  mo: Side;
  time: number;
}

/** One crossing: one or two explorers walk over with the torch. Sorted fastest first. */
export interface Move {
  walkers: Explorer[];
}

export const other = (s: Side): Side => (s === 'L' ? 'R' : 'L');

/** A pair walks at the slower explorer's pace. */
export const crossingMinutes = (m: Move) => Math.max(...m.walkers.map((w) => MINUTES[w]));

const joinNames = (ws: Explorer[]) => ws.map((w) => NAMES[w]).join(' and ');

export const rules: RiddleRules<State, Move> = {
  initialState: { torch: 'L', pip: 'L', juno: 'L', bram: 'L', mo: 'L', time: 0 },

  legalMoves(s) {
    const here = EXPLORERS.filter((e) => s[e] === s.torch);
    const moves: Move[] = [];
    for (let i = 0; i < here.length; i++) {
      for (let j = i + 1; j < here.length; j++) moves.push({ walkers: [here[i], here[j]] });
      moves.push({ walkers: [here[i]] });
    }
    return moves;
  },

  apply(s, m) {
    const next = { ...s, torch: other(s.torch), time: s.time + crossingMinutes(m) };
    for (const w of m.walkers) next[w] = other(s[w]);
    return next;
  },

  status(s) {
    if (s.time > TORCH_MINUTES) {
      return { kind: 'lost', reason: `That took ${s.time} minutes, but the torch only lasts ${TORCH_MINUTES}. Try sending the two slowest together.` };
    }
    if (EXPLORERS.every((e) => s[e] === 'R')) return { kind: 'won' };
    return { kind: 'playing' };
  },

  key: (s) => `${s.torch}${EXPLORERS.map((e) => s[e]).join('')}${s.time}`,

  describeMove(m, s) {
    const min = crossingMinutes(m);
    const dir = s.torch === 'L' ? 'across' : 'back';
    if (m.walkers.length === 1) return `${NAMES[m.walkers[0]]} brings the torch ${dir} (${min} min)`;
    return `Send ${joinNames(m.walkers)} ${dir} (${min} min)`;
  },

  // The moves list's words (apps/web/src/movesList.ts), for a player who uses VoiceOver. See docs/voiceover.md.
  // A button says who walks, which way, and how long it takes: "Send Bram and Grandpa Mo across, 10 minutes".
  // Not the scene's own names ("Pip, 1 minute" on a name tag, "Cross, 2 minutes"), and "minutes" in full: VoiceOver
  // may read "min" as "minimum".
  moveLabel(m, s) {
    const min = crossingMinutes(m);
    return `Send ${joinNames(m.walkers)} ${s.torch === 'L' ? 'across' : 'back'}, ${min} ${min === 1 ? 'minute' : 'minutes'}`;
  },

  // Spoken after every crossing: who stands on each side, where the torch is, and the torch clock as the scene
  // shows it ("Torch time: 2 / 17 min"). Once the torch is spent the loss card says how long it took: the line
  // says only where everyone was left.
  describeState(s) {
    const side = (d: Side) => {
      const who = [s.torch === d ? 'the torch' : null, ...EXPLORERS.filter((e) => s[e] === d).map((e) => NAMES[e])].filter(Boolean) as string[];
      if (who.length === 0) return 'nobody';
      return who.length === 1 ? who[0] : `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}`;
    };
    const where = `Near side: ${side('L')}. Temple side: ${side('R')}.`;
    return s.time > TORCH_MINUTES ? where : `${where} ${torchTimeSpoken(s.time)}.`;
  },
};
