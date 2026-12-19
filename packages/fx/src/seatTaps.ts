import { useState } from 'react';
import { PRESS_SLOP } from './pressOnLift';

/*
 * A quick second tap on a figure that has just boarded (the first update after launch).
 *
 * In the crossing levels (1, 2, 6, 7 and 11) a tap on a figure seats it in the boat, and a tap on a seated
 * figure takes it back out. A fast double tap, about 80 ms apart and at times up to 400 ms, lands both taps where
 * the figure stood: the first seats it, and the second, with the figure still under the finger as it hops in,
 * took it straight back out. Nothing was lost, but the figure hopped in and out and the tap looked ignored; on a
 * phone double taps happen by accident. Now and then the second tap instead went through to the figure standing
 * behind, which boarded in place of the one meant. A calm second tap lands once the figure sits in the boat.
 *
 * So the second touch of a fast double tap is let go: a tap on a figure that comes less than SEAT_SETTLE_MS after
 * a tap that seated a figure, if it would take that same figure back out, or if it lands where that tap landed
 * (within PRESS_SLOP) on another figure, or on the boat (which would set off at once, the figure having hopped
 * out from under the finger). It is the same touch again. A later tap acts as before, and so does a quick tap on
 * another figure somewhere else (a player seating two riders briskly).
 *
 * Time is when the finger made the tap (the event's own time stamp), not when the game got round to it: a busy
 * phone, or the held-tap queue (heldTaps.tsx), can hand the second tap over well after half a second, and it
 * must still be known for the first tap's twin. This is the same idea as level 19's held stones (#220), where a
 * second tap on a stone that a tap has just moved would only move it straight back.
 */

/** How long after a tap seats a figure a tap there still counts as the same touch. Longer than a fast double tap (80–400 ms), well short of a calm second tap. */
export const SEAT_SETTLE_MS = 500;

/** A tap on the scene: when the finger made it, by the page's clock (performance.now()), and where. */
export interface SceneTap {
  at: number;
  x: number;
  y: number;
}

/**
 * When an event was made, by the page's clock. An event's time stamp is on that clock in today's browsers; one
 * that is not (an old engine's time since 1970, or none) gives the moment it is handled instead.
 */
export function madeAt(e: { timeStamp: number }, now = performance.now()): number {
  const t = e.timeStamp;
  return t > 0 && t <= now + 50 ? t : now;
}

/** A tap from a pointer or mouse event: its time stamp and place. */
export const sceneTap = (e: { timeStamp: number; clientX: number; clientY: number }): SceneTap => ({ at: madeAt(e), x: e.clientX, y: e.clientY });

/** The last tap that seated a figure, and which figure it seated. */
export class SeatTaps<K> {
  private last: { who: K; tap: SceneTap | null; at: number } | null = null;

  /** A tap seated `who`. With no tap (a press with no finger, from VoiceOver or a key), now. */
  seated(who: K, tap?: SceneTap) {
    this.last = { who, tap: tap ?? null, at: tap?.at ?? performance.now() };
  }

  /**
   * Whether a tap on `who` is the second touch of the double tap that seated a figure, and is let go. `seated`
   * says whether `who` sits in the boat now, so the tap would take it out. A press with no finger (`tap` left
   * out: VoiceOver, a switch, a key) is meant, and never let go.
   */
  sameTouch(who: K, seated: boolean, tap?: SceneTap): boolean {
    const last = this.last;
    if (!last || !tap) return false;
    // A tap stamped before the one that seated (that one's stamp came late, as a click's can on a busy iPhone)
    // belongs to the same burst of touches. Half a second either way.
    const since = Math.abs(tap.at - last.at);
    if (since >= SEAT_SETTLE_MS) return false;
    if (who === last.who) return seated;
    return this.where(tap);
  }

  /**
   * Whether a tap on the boat itself is the second touch of the double tap that seated a figure, and is let go.
   * The figure hops out from under the finger, and the second touch lands on the boat behind it, which would send
   * the boat off at once. A press with no finger is meant, and never let go; a calm tap on the boat sets off.
   */
  onBoat(tap?: SceneTap): boolean {
    const last = this.last;
    return !!last && !!tap && Math.abs(tap.at - last.at) < SEAT_SETTLE_MS && this.where(tap);
  }

  /** Whether a tap lands where the seating tap landed. */
  private where(tap: SceneTap): boolean {
    const t = this.last?.tap;
    return !!t && Math.hypot(tap.x - t.x, tap.y - t.y) <= PRESS_SLOP;
  }
}

/** One SeatTaps for the life of a scene. */
export function useSeatTaps<K>(): SeatTaps<K> {
  const [taps] = useState(() => new SeatTaps<K>());
  return taps;
}
