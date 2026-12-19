import { describe, expect, it } from 'vitest';
import { howToBelow, linesBeside, MIN_LINES_BESIDE } from './rulesPlace';
import { MORE_MARK } from './wholeLines';

/** The how-to box at the largest text size: 12 of padding above lines 40 high. */
const PAD = 12;
const LINE = 40;

describe('linesBeside', () => {
  it('counts the whole lines between the padding and the "more" mark', () => {
    expect(linesBeside(PAD + MORE_MARK + 2 * LINE, PAD, LINE)).toBe(2);
    expect(linesBeside(PAD + MORE_MARK + 2 * LINE - 1, PAD, LINE)).toBe(1);
    expect(linesBeside(PAD + MORE_MARK + 3 * LINE + 39, PAD, LINE)).toBe(3);
  });

  it('is never below none, however little room there is', () => {
    expect(linesBeside(8, PAD, LINE)).toBe(0);
    expect(linesBeside(-50, PAD, LINE)).toBe(0);
  });

  it('keeps the words where they are when it cannot tell the line height', () => {
    expect(linesBeside(10, PAD, NaN)).toBe(Infinity);
    expect(linesBeside(10, PAD, 0)).toBe(Infinity);
  });
});

describe('howToBelow', () => {
  it('moves the words below the rules where fewer than two lines fit beside "Let\'s go!"', () => {
    expect(MIN_LINES_BESIDE).toBe(2);
    // The smallest resized iPad window at the largest text: a sliver, then one line.
    expect(howToBelow(true, 20, PAD, LINE)).toBe(true);
    expect(howToBelow(true, PAD + MORE_MARK + LINE, PAD, LINE)).toBe(true);
  });

  it('leaves them beside where two or more lines fit (every iPhone shows three or more)', () => {
    expect(howToBelow(true, PAD + MORE_MARK + 2 * LINE, PAD, LINE)).toBe(false);
    expect(howToBelow(true, 172, PAD, LINE)).toBe(false);
  });

  it('never moves them in the one-column card, where they sit under the rules already', () => {
    expect(howToBelow(false, 0, PAD, LINE)).toBe(false);
  });
});
