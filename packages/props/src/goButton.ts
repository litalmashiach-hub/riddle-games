import { fadedOpacity, grownPx } from '@riddle/fx';
import type { CSSProperties } from 'react';

/**
 * The go button of a crossing level ("Row across", "Sail across", "Fly over"; levels 1, 2, 6 and 7): it sits in a
 * bar just above the game's own buttons, mid-screen, so on a phone it never covers the boat or anyone on it.
 *
 * Its words grow with the player's text size setting (docs/larger-text.md), as the shell's buttons do. It is pinned by
 * its bottom edge, where that edge stands at the standard size, so it grows up into the water and never down onto the
 * hint's words at the bottom of the screen; and it is no wider than the room between the undo buttons on the left and
 * Hint on the right, so the second part of its words ("with wolf", "tap birds to board") goes on a second line where
 * the first will not hold both.
 */

/** Where the button's middle stood before it grew: in a bar just above the game's own buttons. */
export const pinAboveButtons = (_el: unknown, _cam: unknown, size: { width: number; height: number }) => [size.width / 2, size.height - 62 - size.height * 0.13];

/** Half the button's height at the standard size: a line of 17 points at line height 1.5, 8 points of padding and 2 of border above and below. */
export const GO_BUTTON_HALF = (1.5 * 17 + 2 * 8 + 2 * 2) / 2;

/** The button's bottom edge, mid-screen: where it stands at the standard size. On a whole point, so a test's in-view ratio is exact. */
export const pinGoButtonBottom = (el: unknown, cam: unknown, size: { width: number; height: number }) => {
  const [x, y] = pinAboveButtons(el, cam, size);
  return [x, Math.round(y + GO_BUTTON_HALF)];
};

/**
 * The room either side of the button that it keeps clear: the undo buttons' column at the left edge, and Hint's corner
 * at the right, in CSS pixels from the screen's edge (with a gap).
 */
export const GO_BUTTON_SIDE = 80;

/**
 * The words' part of a go button's style. At the standard size this is the button as it always was (17 points, line
 * height 1.5, 8 points of padding, centred on `pinAboveButtons`); grown, line height and padding give up a little room,
 * as level 11's Cast off does, so that two lines still end well above the hint.
 */
export const GO_BUTTON_WORDS: CSSProperties = {
  fontFamily: 'Fredoka, system-ui, sans-serif',
  fontWeight: 700,
  fontSize: grownPx(17),
  lineHeight: 'calc(1.5 - 0.35 * (var(--text-grow, 1) - 1))',
  padding: 'calc(8px - 4px * (var(--text-grow, 1) - 1)) 16px',
  whiteSpace: 'normal',
  textAlign: 'center',
  // Its own width, up to the room it has: drei's wrapper gives it none, and it would break after every word.
  width: 'max-content',
  maxWidth: `calc(100vw - ${2 * GO_BUTTON_SIDE}px)`,
  // Pinned by its bottom edge (`pinGoButtonBottom`), centred across.
  transform: 'translate(-50%, -100%)',
  pointerEvents: 'auto',
};

/** The first part of the words ("Row across ➜"): never broken. */
export const GO_BUTTON_MAIN: CSSProperties = { display: 'inline-block', whiteSpace: 'nowrap' };

/** The second part ("alone", "tap birds to board"): smaller, never broken, on the next line where the first is full. */
export const goButtonMore = (opacity?: number): CSSProperties => ({
  display: 'inline-block',
  whiteSpace: 'nowrap',
  fontSize: grownPx(13),
  marginLeft: 6,
  // Whole with Increase Contrast (docs/increase-contrast.md).
  opacity: opacity === undefined ? undefined : fadedOpacity(opacity),
});
