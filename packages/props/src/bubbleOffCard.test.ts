import { describe, expect, it } from 'vitest';
import { CARD_GAP, bubbleOffCard } from './Bubble';

const screen852 = { width: 852, height: 393 };
const screen667 = { width: 667, height: 375 };
// The "Oh no!" card on level 12 at 852 by 393: at the standard text size, and at the largest.
const cardStandard = { left: 203, top: 103, right: 650, bottom: 291 };
const cardLargest = { left: 203, top: 27, right: 650, bottom: 366 };

/** How far a bubble with its middle at `at` lies from `card`, at its nearest (less than 0: into it). */
const apart = (at: [number, number], half: { w: number; h: number }, card: typeof cardStandard) =>
  Math.max(card.left - (at[0] + half.w), at[0] - half.w - card.right, card.top - (at[1] + half.h), at[1] - half.h - card.bottom);

describe('bubbleOffCard', () => {
  it('leaves a bubble where it is with no card open, or clear of the card already', () => {
    expect(bubbleOffCard([426, 180], { w: 200, h: 18 }, null, screen852)).toEqual({ at: [426, 180] });
    expect(bubbleOffCard([426, 60], { w: 200, h: 18 }, cardStandard, screen852)).toEqual({ at: [426, 60] });
  });

  it('puts a bubble lying under the card over it, whole and clear, at the standard text size', () => {
    const half = { w: 210, h: 18 };
    const { at } = bubbleOffCard([426, 160], half, cardStandard, screen852);
    expect(at).not.toBeNull();
    expect(at![0]).toBe(426);
    expect(apart(at!, half, cardStandard)).toBeGreaterThanOrEqual(CARD_GAP);
    expect(at![1] - half.h).toBeGreaterThanOrEqual(6);
  });

  it('hides a bubble wider than the card leaves room for at the largest text size', () => {
    // "Hehe! It could just as well be me, lighter!" at the largest size: 655 by 60.
    expect(bubbleOffCard([426, 132], { w: 328, h: 30 }, cardLargest, screen852)).toEqual({ at: null });
    expect(bubbleOffCard([333, 132], { w: 328, h: 30 }, { left: 110, top: 17, right: 558, bottom: 358 }, screen667)).toEqual({ at: null });
  });

  it('puts a narrow bubble beside the card where over and under have no room', () => {
    const half = { w: 60, h: 20 };
    const { at } = bubbleOffCard([300, 132], half, cardLargest, screen852);
    expect(at).toEqual([203 - CARD_GAP - 60, 132]);
  });

  it('keeps the bubble whole on the screen and out of the safe area', () => {
    const half = { w: 60, h: 20 };
    const { at } = bubbleOffCard([220, 132], half, { left: 130, top: 27, right: 650, bottom: 366 }, screen852, { left: 0, right: 59, top: 0, bottom: 0 });
    // Left of the card there are 124 pixels, less than the bubble's 120 and its gaps; at the right, the safe area leaves 137.
    expect(at).toEqual([650 + CARD_GAP + 60, 132]);
    expect(at![0] + 60).toBeLessThanOrEqual(852 - 59 - 6);
  });
});
