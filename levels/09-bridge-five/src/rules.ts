import { isPickOf, type RiddleRules } from '@riddle/engine';

export type Side = 'L' | 'R';
export type Traveller = 'zip' | 'mira' | 'bo' | 'elm' | 'tuk';
export const TRAVELLERS: Traveller[] = ['zip', 'mira', 'bo', 'elm', 'tuk'];

/** Minutes each traveller needs to cross the bridge. */
export const MINUTES: Record<Traveller, number> = { zip: 1, mira: 3, bo: 6, elm: 8, tuk: 12 };
export const NAMES: Record<Traveller, string> = { zip: 'Zip', mira: 'Mira', bo: 'Bo', elm: 'Granny Elm', tuk: 'Tuk' };

/** How long the lantern lasts, in minutes. */
export const LANTERN_MINUTES = 30;
/** What a screen reader says for the lantern clock: the words the moves list ends its line with, without the full stop (as level 5's torch). */
export const lanternTimeSpoken = (minutes: number) => `Lantern time: ${minutes} of ${LANTERN_MINUTES} minutes`;
/** At most this many people on the bridge at once. */
export const BRIDGE_CAPACITY = 2;

export interface State {
  /** Which island each traveller is on. */
  pos: Record<Traveller, Side>;
  /** The lantern's island. Someone must carry it on every crossing. */
  lantern: Side;
  /** Minutes the lantern has burned so far. */
  time: number;
}

/** One crossing: one or two travellers walk over with the lantern. */
export interface Move {
  walkers: Traveller[];
}

export const other = (s: Side): Side => (s === 'L' ? 'R' : 'L');

/** A crossing takes as long as the slowest walker. */
export const crossingMinutes = (walkers: Traveller[]) => Math.max(...walkers.map((w) => MINUTES[w]));

const minutes = (n: number) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;
/** "Zip", "Zip and Mira", "the lantern, Zip and Mira". */
const joinNames = (names: string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

export const rules: RiddleRules<State, Move> = {
  initialState: {
    pos: { zip: 'L', mira: 'L', bo: 'L', elm: 'L', tuk: 'L' },
    lantern: 'L',
    time: 0,
  },

  legalMoves(s) {
    const here = TRAVELLERS.filter((t) => s.pos[t] === s.lantern);
    const moves: Move[] = [];
    for (let i = 0; i < here.length; i++) {
      for (let j = i + 1; j < here.length; j++) moves.push({ walkers: [here[i], here[j]] });
    }
    for (const t of here) moves.push({ walkers: [t] });
    return moves;
  },

  // A pair in either order.
  isLegal: (s, m) => isPickOf(m.walkers, TRAVELLERS.filter((t) => s.pos[t] === s.lantern), BRIDGE_CAPACITY),

  apply(s, m) {
    const pos = { ...s.pos };
    for (const w of m.walkers) pos[w] = other(s.pos[w]);
    return { pos, lantern: other(s.lantern), time: s.time + crossingMinutes(m.walkers) };
  },

  status(s) {
    if (s.time > LANTERN_MINUTES) return { kind: 'lost', reason: `That took ${s.time} minutes, but the lantern only lasts ${LANTERN_MINUTES}. Try sending the two slowest together, but not on the first trip.` };
    if (TRAVELLERS.every((t) => s.pos[t] === 'R')) return { kind: 'won' };
    return { kind: 'playing' };
  },

  key: (s) => `${TRAVELLERS.map((t) => s.pos[t]).join('')}${s.lantern}${s.time}`,

  // The hint's words, and the moves list's (apps/web/src/movesList.ts, which falls back to these), for a player who
  // uses VoiceOver: one name for one move, so the hint's button is found by ear. See docs/voiceover.md.
  // A button says who walks, which way, and how long it takes: "Send Granny Elm and Tuk across, 12 minutes".
  // Not the scene's own names ("Zip, 1 minute" on a time label, "Cross, 3 minutes"), and "minutes" in full:
  // VoiceOver may read "min" as "minimum".
  describeMove(m, s) {
    const min = crossingMinutes(m.walkers);
    return `Send ${joinNames(m.walkers.map((w) => NAMES[w]))} ${s.lantern === 'L' ? 'across' : 'back'}, ${minutes(min)}`;
  },

  // Spoken after every crossing: who stands on each island, where the lantern is, and the lantern's clock as the
  // scene shows it ("12 / 30 min"). Once the lantern is spent the loss card says how long it took: the line says
  // only where everyone was left.
  describeState(s) {
    const island = (d: Side) => {
      const who = [...(s.lantern === d ? ['the lantern'] : []), ...TRAVELLERS.filter((t) => s.pos[t] === d).map((t) => NAMES[t])];
      return who.length === 0 ? 'nobody' : joinNames(who);
    };
    const where = `Near island: ${island('L')}. Far island: ${island('R')}.`;
    return s.time > LANTERN_MINUTES ? where : `${where} ${lanternTimeSpoken(s.time)}.`;
  },

  // Each traveller's pace, as their time label shows it to the eye, for the player to read when they wish: the
  // rules card gives the five paces but not whose each one is, and a traveller away from the lantern has no button
  // to say it.
  describeMap: () => [
    ...TRAVELLERS.map((t) => `${NAMES[t]} crosses in ${minutes(MINUTES[t])}.`),
    'Two who walk together go at the slower one\'s pace.',
  ],
};

