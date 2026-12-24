import type { Quality } from '@riddle/fx';

/**
 * The graphics setting, as the play screen's top bar and the About screen's Settings page both show it.
 *
 * It is one switch in both places: "HD graphics", on or off. The top bar once showed "SD" or "HD" alone,
 * two letters that meant nothing to a newcomer, and it read "SD graphics" to VoiceOver while HD was off,
 * so the two screens named the same setting two ways. Now the top bar shows the word HD beside a small
 * switch, drawn like the About screen's, so that a sighted player sees "HD, off" at a glance, and
 * VoiceOver says "HD graphics, switch, off" on both screens.
 */
export const GRAPHICS_SWITCH = {
  /** The spoken name, on both screens. */
  label: 'HD graphics',
  /** The word shown on the top bar: part of the spoken name, so a player who says what they see (Voice Control) finds it. */
  shown: 'HD',
  /** What the About screen says under the name. */
  hint: 'Sharper picture and glow. Turn it off if the game feels slow.',
} as const;

/** Whether the switch is on: HD is the high setting, and the low one is HD off. */
export const graphicsOn = (quality: Quality): boolean => quality === 'high';

/** The setting one press of the switch leads to. */
export const nextQuality = (quality: Quality): Quality => (quality === 'high' ? 'low' : 'high');

/**
 * The top bar's switch: a fixed box, as tall as the round buttons beside it, at every text size. Its word
 * grows with the player's text size, and the small switch beside it keeps its size.
 */
export const TOP_BAR_SWITCH = {
  /** The box, in points. */
  width: 78,
  height: 42,
  /** The small switch drawn beside the word: its track, and its knob, which stands `inset` points in from the track's edge. */
  track: { width: 24, height: 14 },
  knob: 10,
  inset: 2,
  /** Room between the word and the track. */
  gap: 6,
  /** The word's size at the standard text size (Tailwind's text-xs), and the most it grows (twice, as all words do: textSize.ts). */
  fontSize: 12,
  mostGrowth: 2,
} as const;

/**
 * Room left at each side of the word and the track, inside the box, when the word is `wordWidth` points wide.
 * The word "HD" in the game's bold display face is about 1.3 times its size wide.
 */
export function topBarSpare(wordWidth: number): number {
  const s = TOP_BAR_SWITCH;
  return (s.width - wordWidth - s.gap - s.track.width) / 2;
}
