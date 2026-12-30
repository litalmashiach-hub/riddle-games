import { describe, expect, it } from 'vitest';
import { keyboardLikely } from './keyboard';
import { LEVELS } from './levels';

describe('keyboardLikely', () => {
  it('is false on a phone or tablet used by touch alone', () => {
    expect(keyboardLikely(false, false)).toBe(false);
  });

  it('is true with a fine pointer (a computer, an iPad with a trackpad), or once a key has been pressed', () => {
    expect(keyboardLikely(true, false)).toBe(true);
    expect(keyboardLikely(false, true)).toBe(true);
    expect(keyboardLikely(true, true)).toBe(true);
  });
});

// A level's code comes when it is asked for (levels.ts): all of it is asked for here, before the tests are listed.
const LOADED = await Promise.all(LEVELS.filter((entry) => entry.level).map((entry) => entry.level!.load()));

/** Words that speak of a keyboard's keys. A tap-only player on an iPhone has none of them. */
const KEY_WORDS = /\b(arrow keys?|WASD|keyboard|space ?bar|enter key|press [A-Z]\b)/i;

describe('every level', () => {
  it.each(LOADED.map((level) => [level.number, level.id, level] as const))(
    '%i %s: its rules card speaks of keys only in the lines shown where a keyboard is likely',
    (_n, _id, level) => {
      for (const line of [...level.instructions, ...level.controls, level.starLine ?? '']) expect(line).not.toMatch(KEY_WORDS);
    },
  );

  it('levels 15 and 24 keep their line on the arrow keys, for a computer or an iPad with a keyboard', () => {
    for (const n of [15, 24]) expect(LOADED.find((level) => level.number === n)!.keyControls).toEqual(['Arrow keys or WASD work too.']);
  });
});
