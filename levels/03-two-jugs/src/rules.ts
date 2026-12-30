import type { RiddleRules } from '@riddle/engine';

export type JugId = 'small' | 'big';
export const JUGS: JugId[] = ['small', 'big'];

/** Litres each jug holds when full. */
export const CAPACITY: Record<JugId, number> = { small: 3, big: 5 };
export const GOAL = 4;

/** Litres of water in each jug. */
export interface State {
  small: number;
  big: number;
}

export type Move =
  | { kind: 'fill'; jug: JugId }
  | { kind: 'empty'; jug: JugId }
  | { kind: 'pour'; jug: JugId };

export const otherJug = (j: JugId): JugId => (j === 'small' ? 'big' : 'small');

/**
 * What a jug holds, as VoiceOver says it: "5 litre jug: 2 litres", "…: empty", "…: 5 litres, full". "Litre" in full,
 * never "L", which VoiceOver reads as a letter. The state line says it after every move, and the jug's label in the scene too.
 */
export function jugSpoken(capacity: number, litres: number) {
  const holds = litres === 0 ? 'empty' : `${litres} ${litres === 1 ? 'litre' : 'litres'}${litres === capacity ? ', full' : ''}`;
  return `${capacity} litre jug: ${holds}`;
}

/**
 * The numbers of one two-jug riddle: what each jug holds, and the litres to measure. Level 3 is `LEVEL_3`;
 * the endless mode (apps/web/src/endless) makes others, and plays them in this level's scene.
 */
export interface JugSpec {
  capacity: Record<JugId, number>;
  goal: number;
}
export const LEVEL_3: JugSpec = { capacity: CAPACITY, goal: GOAL };

/** True if the move would change something. No-op moves are never offered. */
export function canDo(s: State, m: Move, capacity: Record<JugId, number> = CAPACITY): boolean {
  if (m.kind === 'fill') return s[m.jug] < capacity[m.jug];
  if (m.kind === 'empty') return s[m.jug] > 0;
  const to = otherJug(m.jug);
  return s[m.jug] > 0 && s[to] < capacity[to];
}

/** The rules of a two-jug riddle with these numbers. Level 3's own rules are `makeRules(LEVEL_3)`. */
export function makeRules({ capacity, goal }: JugSpec): RiddleRules<State, Move> {
  return {
    initialState: { small: 0, big: 0 },

    legalMoves(s) {
      const all: Move[] = JUGS.flatMap((jug) => [
        { kind: 'fill', jug } as Move,
        { kind: 'empty', jug } as Move,
        { kind: 'pour', jug } as Move,
      ]);
      return all.filter((m) => canDo(s, m, capacity));
    },

    apply(s, m) {
      const next = { ...s };
      if (m.kind === 'fill') next[m.jug] = capacity[m.jug];
      else if (m.kind === 'empty') next[m.jug] = 0;
      else {
        const to = otherJug(m.jug);
        const amount = Math.min(s[m.jug], capacity[to] - s[to]);
        next[m.jug] -= amount;
        next[to] += amount;
      }
      return next;
    },

    // There is no way to lose: the move counter is the only pressure.
    status: (s) => (s.small === goal || s.big === goal ? { kind: 'won' } : { kind: 'playing' }),

    key: (s) => `${s.small},${s.big}`,

    // The hint's words, and the moves list's button names (which fall back to these): one name for one move, so a
    // VoiceOver player who hears the hint finds its button by ear. "Litre", not "L", which VoiceOver reads as a
    // letter; and none starts like the scene's own buttons over a held jug ("Fill at pump", "Pour into 5 L, the 5
    // litre jug", "Empty in river").
    describeMove(m) {
      const name = (j: JugId) => `the ${capacity[j]} litre jug`;
      if (m.kind === 'fill') return `Fill ${name(m.jug)}`;
      if (m.kind === 'empty') return `Empty ${name(m.jug)}`;
      return `Pour ${name(m.jug)} into ${name(otherJug(m.jug))}`;
    },

    // Spoken after every move: what each jug holds.
    describeState(s) {
      return `${jugSpoken(capacity.small, s.small)}. ${jugSpoken(capacity.big, s.big)}.`;
    },
  };
}

export const rules: RiddleRules<State, Move> = makeRules(LEVEL_3);
