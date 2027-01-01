import { describe, expect, it } from 'vitest';
import { TIP_GAP, tipDrop, tipMeets, type Box } from './tipPlace';

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });

describe('tipDrop', () => {
  // A phone held upright, 390 by 844, as measured on the website: the tip under the top bar, from 80 down.
  const tip = box(16, 80, 374, 136);
  // Level 12's weighing ledger, and level 5's torch clock, at that size.
  const ledger = box(12, 84, 262, 202);
  const clock = box(135, 92, 255, 161);

  it('keeps the tip in its own place where nothing is pinned under the bar', () => {
    expect(tipDrop(tip, [])).toBe(0);
    // Level 14's meter, far lower on an upright phone.
    expect(tipDrop(tip, [box(46, 292, 344, 326)])).toBe(0);
  });

  it('steps the tip down below level 12\'s ledger, with a gap', () => {
    const drop = tipDrop(tip, [ledger]);
    expect(drop).toBe(ledger.bottom + TIP_GAP - tip.top);
    expect(tip.top + drop).toBeGreaterThanOrEqual(ledger.bottom + TIP_GAP);
  });

  it('steps the tip down below level 5\'s clock', () => {
    expect(tip.top + tipDrop(tip, [clock])).toBe(clock.bottom + TIP_GAP);
  });

  it('does not move for a panel beside it or one it only comes near', () => {
    expect(tipDrop(box(100, 80, 200, 120), [box(210, 80, 300, 200)])).toBe(0);
    expect(tipDrop(box(100, 80, 200, 120), [box(0, 20, 300, 80 - TIP_GAP)])).toBe(0);
    expect(tipDrop(box(100, 80, 200, 120), [box(0, 20, 300, 80 - TIP_GAP + 1)])).toBe(1);
  });

  it('steps past a second panel that the first step runs into', () => {
    const lower = box(0, 210, 390, 240);
    const drop = tipDrop(tip, [lower, ledger]);
    expect(tip.top + drop).toBe(lower.bottom + TIP_GAP);
  });

  it('goes no lower than it may', () => {
    expect(tipDrop(tip, [ledger], TIP_GAP, 50)).toBe(50);
    expect(tipDrop(tip, [ledger], TIP_GAP, 0)).toBe(0);
  });

  it('starts from the least step it is given: below the top bar, grown at the largest text size', () => {
    expect(tipDrop(tip, [], TIP_GAP, Infinity, 21)).toBe(21);
    expect(tipDrop(tip, [], TIP_GAP, Infinity, -10)).toBe(0);
    // Below the bar, it still steps past the ledger.
    expect(tip.top + tipDrop(tip, [ledger], TIP_GAP, Infinity, 21)).toBe(ledger.bottom + TIP_GAP);
  });

  it('gives whole pixels', () => {
    expect(Number.isInteger(tipDrop(box(16, 80.4, 374, 136.4), [box(12, 84, 262, 201.3)]))).toBe(true);
  });
});

describe('tipMeets', () => {
  const tip = box(16, 80, 374, 136);
  const ledger = box(12, 84, 262, 202);

  it('tells a tip that its step leaves clear from one it does not', () => {
    expect(tipMeets(tip, [], 0)).toBe(false);
    expect(tipMeets(tip, [ledger], 0)).toBe(true);
    expect(tipMeets(tip, [ledger], tipDrop(tip, [ledger]))).toBe(false);
    expect(tipMeets(tip, [ledger], ledger.bottom + TIP_GAP - tip.top - 1)).toBe(true);
  });

  it('finds no room where the lowest step allowed still meets the panel: level 12\'s left column, words grown', () => {
    // 390 by 844 at the largest text, as measured on the website: the tip 162 high under the top bar, the left column
    // from under the bar to above the undo buttons. The tip may go no lower than to leave its bottom at 60 % (506).
    const grownTip = box(16, 80, 374, 242);
    const column = box(12, 101, 117, 762);
    const most = 844 * 0.6 - grownTip.bottom;
    const drop = tipDrop(grownTip, [column], TIP_GAP, most);
    expect(drop).toBe(Math.ceil(most));
    expect(tipMeets(grownTip, [column], drop)).toBe(true);
    // Where the column is short enough to step below, there is room.
    const short = box(12, 101, 117, 200);
    expect(tipMeets(grownTip, [short], tipDrop(grownTip, [short], TIP_GAP, most))).toBe(false);
  });

  it('with no gap asked, tells what the tip would cover from what it only comes near or touches', () => {
    const under = (top: number) => box(20, top, 110, top + 22);
    expect(tipMeets(tip, [under(tip.bottom - 1)], 0, 0)).toBe(true);
    expect(tipMeets(tip, [under(tip.bottom)], 0, 0)).toBe(false);
    expect(tipMeets(tip, [under(tip.bottom + 2)], 0, 0)).toBe(false);
    expect(tipMeets(tip, [under(tip.bottom + 2)], 3, 0)).toBe(true);
  });
});
