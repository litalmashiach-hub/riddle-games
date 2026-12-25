import { useLayoutEffect, useState } from 'react';
import { MORE_MARK } from './wholeLines';

/**
 * Where the rules card's how-to words go (the controls and the line on stars): beside the rules, above "Let's go!",
 * or below the rules, in the card's own words.
 *
 * On a screen held sideways the rules card has two columns, and the how-to box shares the right one with "Let's go!"
 * and the loading line. In the smallest resized iPad windows (iOS 27 SDK) at the largest text sizes that column is
 * too short for both: "Let's go!" wraps to two lines, and the how-to box was squeezed to one line of words, or to
 * none at all, a sliver with a "more" mark that hid the words under the button. There the words go below the rules
 * instead, in the card's left column, which scrolls as a whole, and "Let's go!" stands alone in its column.
 *
 * The rule is measured, not tied to a window size, so it holds at every size the iPad snaps a window to. Every
 * iPhone and every full-screen iPad shows at least three lines of the how-to box at every text size (measured at
 * 667 by 375, 852 by 393, 956 by 440, 1024 by 768 and 1180 by 820), so there nothing moves.
 */

/** Fewer whole lines of the how-to box than this, beside "Let's go!", and its words go below the rules. */
export const MIN_LINES_BESIDE = 2;

/**
 * How many whole lines of the how-to box the column can show: `room` is what is left of the column's height once
 * "Let's go!" and the loading line have theirs; the box takes `pad` above its words, and the "more" mark below it.
 */
export function linesBeside(room: number, pad: number, lineHeight: number): number {
  if (!(lineHeight > 0)) return Infinity;
  return Math.max(0, Math.floor((room - pad - MORE_MARK + 0.5) / lineHeight));
}

/** Whether the how-to words should go below the rules: only in the two-column card, and only where too few lines fit. */
export function howToBelow(twoColumns: boolean, room: number, pad: number, lineHeight: number): boolean {
  return twoColumns && linesBeside(room, pad, lineHeight) < MIN_LINES_BESIDE;
}

/**
 * The gap between the how-to box and "Let's go!" in the two-column card (`short:mt-3` on the button). It is counted
 * in place of the button's own top margin, which it has only while the box is above it: so the room comes out the
 * same in both places, and the words never go back and forth.
 */
export const GAP_BESIDE = 12;

/** The height that the column's other parts take: all of each but the first one's top margin, and the gap. */
function taken(column: Element): number {
  let sum = GAP_BESIDE;
  let first = true;
  for (const child of column.children) {
    if (child.hasAttribute('data-how-to')) continue;
    const c = getComputedStyle(child);
    sum += (child as HTMLElement).offsetHeight + (parseFloat(c.marginBottom) || 0) + (first ? 0 : parseFloat(c.marginTop) || 0);
    first = false;
  }
  return sum;
}

/**
 * For the rules card. Put `anchor` (a callback ref) on an element of the card's right column that is always there (the loading
 * line); the how-to box and its "more" mark carry `data-how-to` and are not counted as taking room, wherever they
 * are. `below` says where the words go. It is measured again whenever the column changes size.
 */
export function useHowToPlace<T extends HTMLElement>() {
  // A callback ref: the card comes and goes (the Rules button opens it again), and each new one is measured.
  const [held, anchor] = useState<T | null>(null);
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    const column = held?.parentElement;
    const panel = column?.parentElement;
    // Gone (the card left): the place found for it stays until a new card is measured, so a leaving card keeps its look.
    if (!column || !panel) return;
    const measure = () => {
      const c = getComputedStyle(column);
      const twoColumns = getComputedStyle(panel).flexDirection === 'row';
      const room = column.clientHeight - (parseFloat(c.paddingTop) || 0) - (parseFloat(c.paddingBottom) || 0) - taken(column);
      // The how-to box's own measures, from wherever it is now (both places draw it alike).
      const box = panel.querySelector('[data-how-to-box]');
      const b = box ? getComputedStyle(box) : null;
      const lineHeight = b ? parseFloat(b.lineHeight) : NaN;
      const pad = b ? parseFloat(b.paddingTop) || 0 : 0;
      const next = howToBelow(twoColumns, room, pad, lineHeight);
      setBelow((old) => (old === next ? old : next));
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(column);
    for (const child of column.children) if (!child.hasAttribute('data-how-to')) seen.observe(child);
    return () => seen.disconnect();
  }, [held]);
  return { anchor, below };
}
