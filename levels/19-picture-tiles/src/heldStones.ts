import { HELD_TAPS_MAX } from '@riddle/fx';

/*
 * Held taps on the stones (the first update after launch).
 *
 * A tap on a stone made while another stone still slides is kept, and played the moment that slide is over
 * (heldTaps.tsx in @riddle/fx). It was always kept, but nothing showed it: the stones' glow is off while a stone
 * slides, so a player could think the tap was lost and tap again. Now the stone shows it is waiting, from the
 * tap until its own slide starts (Scene.tsx, HeldMark), and VoiceOver hears it.
 *
 * A second tap during the same slide is read as the player meant it:
 * - on a stone that already waits: the same tap again, not one more slide. Two kept taps on one stone would
 *   slide it in and then straight back out, two of Shelly's patience for nothing.
 * - on the stone that is sliding now: it would only slide that stone straight back where it came from, so it is
 *   not kept (the slide itself shows the first tap was taken). After the slide it can be tapped as usual.
 * - on another stone: kept as well, and played in turn, as everywhere in the game.
 */

/** What becomes of a tap on a stone. */
export type HeldChoice =
  /** No slide is playing: the tap is acted on at once, as before. */
  | 'now'
  /** Kept, and shown on the stone, until the slide is over. */
  | 'keep'
  /** The stone already waits for a tap made earlier in this slide: that one stands, this adds nothing. */
  | 'again'
  /** The stone slides now: a kept tap would only slide it straight back. */
  | 'back'
  /** As many taps wait as the game keeps (HELD_TAPS_MAX): the game drops this one with its short "no" sound. */
  | 'full';

/**
 * What to do with a tap on `piece`. `waiting` are the stones whose taps wait, oldest first; `sliding` the stone
 * the playing slide moves (null when none plays).
 */
export function heldChoice(piece: number, busy: boolean, waiting: readonly number[], sliding: number | null): HeldChoice {
  if (!busy && waiting.length === 0) return 'now';
  if (waiting.includes(piece)) return 'again';
  // With nothing waiting before it, the tap would be played right after this slide, against this very stone.
  if (busy && piece === sliding && waiting.length === 0) return 'back';
  if (waiting.length >= HELD_TAPS_MAX) return 'full';
  return 'keep';
}

/**
 * Whether a kept tap, now that its turn has come, would only slide the stone straight back along the slide that
 * was playing when the tap was made: no other slide came between (`madeAt` is the slide count when it was made),
 * and the stone is the one that last slid. Such a tap is let go. A tap that waited behind another stone's slide
 * is played: a stone may well go back once another has moved.
 */
export function slidesStraightBack(piece: number, madeAt: number, moveCount: number, lastSlid: number | null): boolean {
  return madeAt === moveCount && piece === lastSlid;
}

/** The stone the last slide moved: it now lies where the gap was before. Null before the first slide. */
export function lastSlid(tiles: readonly number[], previous: readonly number[] | null): number | null {
  if (!previous) return null;
  const piece = tiles[previous.indexOf(0)];
  return piece ? piece : null;
}

/** What VoiceOver hears when a tap is kept. The stone's number is the one in its corner, as the moves list says it. */
export const heldWords = (piece: number) => `Tap on tile ${piece} kept until this slide is over.`;
