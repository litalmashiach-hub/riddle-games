import { describe, expect, it } from 'vitest';
import { PICK_UP_FIRST, whyNot } from './refusals';
import { CAPACITY } from './rules';

/** Any emoji or pictograph: VoiceOver reads each by its name ("water wave", "desert"). */
const EMOJI = /\p{Extended_Pictographic}/u;

describe('Two Jugs: a refused tap\'s note', () => {
  const notes = [
    PICK_UP_FIRST,
    whyNot({ small: 3, big: 0 }, { kind: 'fill', jug: 'small' }, CAPACITY),
    whyNot({ small: 0, big: 0 }, { kind: 'empty', jug: 'big' }, CAPACITY),
    whyNot({ small: 0, big: 2 }, { kind: 'pour', jug: 'small' }, CAPACITY),
    whyNot({ small: 1, big: 5 }, { kind: 'pour', jug: 'small' }, CAPACITY),
  ];

  it('says its words with no emoji in them, and keeps an emoji apart for the eye', () => {
    expect(notes.map((n) => n.say)).toEqual([
      'Pick up a jug first!',
      "It's already full! 3 of 3 litres",
      "It's already empty!",
      'Nothing to pour!',
      'The 5 litre jug is full!',
    ]);
    for (const n of notes) {
      expect(n.say, n.say).not.toMatch(EMOJI);
      expect(n.emoji, n.say).toMatch(EMOJI);
    }
  });

  it('says "litre" in full, never "L", which VoiceOver reads as a letter', () => {
    for (const n of notes) expect(n.say, n.say).not.toMatch(/\d\s*L\b/);
    // Endless Jugs plays its riddles in this scene, with other jug sizes.
    expect(whyNot({ small: 0, big: 11 }, { kind: 'pour', jug: 'small' }, { small: 8, big: 11 }).say).toBe('Nothing to pour!');
    expect(whyNot({ small: 2, big: 11 }, { kind: 'pour', jug: 'small' }, { small: 8, big: 11 }).say).toBe('The 11 litre jug is full!');
  });
});
