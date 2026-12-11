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

export const NAMES: Record<JugId, string> = { small: 'the 3 L jug', big: 'the 5 L jug' };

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
  const names: Record<JugId, string> = { small: `the ${capacity.small} L jug`, big: `the ${capacity.big} L jug` };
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

    describeMove(m) {
      if (m.kind === 'fill') return `Fill ${names[m.jug]} at the pump`;
      if (m.kind === 'empty') return `Empty ${names[m.jug]} into the river`;
      return `Pour ${names[m.jug]} into ${names[otherJug(m.jug)]}`;
    },

    // The moves list's button names. "Litre", not "L", which VoiceOver reads as a letter; and none starts like the
    // scene's own buttons over a held jug ("Fill at pump", "Pour into the 5 litre jug", "Empty in river").
    moveLabel(m) {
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
