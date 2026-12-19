import { otherJug, type JugId, type Move, type State } from './rules';

/**
 * A refused tap's note over the jugs: its words, which VoiceOver reads, and an emoji drawn after them for the eye
 * alone (the scene marks it `aria-hidden`), so VoiceOver never ends a note with "water wave" or "desert".
 */
export interface Refusal {
  say: string;
  emoji: string;
}

/** With no jug held, a tap on the pump or the river. */
export const PICK_UP_FIRST: Refusal = { say: 'Pick up a jug first!', emoji: '🫙' };

/** A short, friendly reason a move would do nothing. */
export function whyNot(s: State, m: Move, capacity: Record<JugId, number>): Refusal {
  const cap = capacity[m.jug];
  if (m.kind === 'fill') return { say: `It's already full! ${cap} of ${cap} litres`, emoji: '🌊' };
  if (m.kind === 'empty') return { say: "It's already empty!", emoji: '🏜️' };
  if (s[m.jug] === 0) return { say: 'Nothing to pour!', emoji: '🫗' };
  return { say: `The ${capacity[otherJug(m.jug)]} litre jug is full!`, emoji: '🙅' };
}
