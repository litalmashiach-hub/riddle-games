import { describe, expect, it } from 'vitest';
import cricketCrossing from '@riddle/level-29-cricket-crossing';
import { hyphenParts } from './hyphenParts';

describe('hyphenParts', () => {
  it('keeps each hyphenated word a part of its own, the text unchanged', () => {
    const text = 'Leap the striped amber cricket from mid-back left to mid-front right';
    expect(hyphenParts(text)).toEqual([
      { text: 'Leap the striped amber cricket from ', whole: false },
      { text: 'mid-back', whole: true },
      { text: ' left to ', whole: false },
      { text: 'mid-front', whole: true },
      { text: ' right', whole: false },
    ]);
  });

  it('leaves words with no hyphen, and a dash between words, as they are', () => {
    expect(hyphenParts('No way to win from here. Undo a step, or restart!')).toEqual([{ text: 'No way to win from here. Undo a step, or restart!', whole: false }]);
    expect(hyphenParts('Fill it - then pour')).toEqual([{ text: 'Fill it - then pour', whole: false }]);
    expect(hyphenParts('')).toEqual([]);
  });

  it('starts and ends on a hyphenated word, and takes one with more than one hyphen whole', () => {
    expect(hyphenParts('mid-back')).toEqual([{ text: 'mid-back', whole: true }]);
    expect(hyphenParts('a jack-in-the-box')).toEqual([{ text: 'a ', whole: false }, { text: 'jack-in-the-box', whole: true }]);
  });

  it("finds every row name in level 29's hints whole, and joins back to the hint's words", () => {
    const level29 = cricketCrossing.rules;
    const s = level29.initialState;
    const seen = new Set<string>();
    for (let from = 0; from < 12; from++) {
      for (let to = 0; to < 12; to++) {
        const words = level29.describeMove({ from, to }, s);
        const parts = hyphenParts(words);
        expect(parts.map((p) => p.text).join('')).toBe(words);
        for (const p of parts) if (p.whole) seen.add(p.text);
        // No hyphen is left outside a whole part.
        for (const p of parts) if (!p.whole) expect(p.text).not.toMatch(/\w-\w/);
      }
    }
    expect([...seen].sort()).toEqual(['mid-back', 'mid-front']);
  });
});
