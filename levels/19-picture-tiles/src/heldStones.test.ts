import { HELD_TAPS_MAX } from '@riddle/fx';
import { describe, expect, it } from 'vitest';
import { heldChoice, heldWords, lastSlid, slidesStraightBack } from './heldStones';
import { START, makeRules } from './rules';

const rules = makeRules(START, 60);

describe('level 19: a tap made while a stone slides', () => {
  it('is acted on at once when no slide plays and none waits', () => {
    expect(heldChoice(5, false, [], null)).toBe('now');
  });

  it('is kept, to be shown on its stone, while a slide plays', () => {
    expect(heldChoice(5, true, [], 3)).toBe('keep');
    // Another stone after it is kept too, and played in turn.
    expect(heldChoice(4, true, [5], 3)).toBe('keep');
  });

  it('is kept while earlier taps still wait, though the slide has just ended', () => {
    expect(heldChoice(4, false, [5], null)).toBe('keep');
  });

  it('on a stone that already waits is the same tap again: not a second slide that brings it straight back', () => {
    expect(heldChoice(5, true, [5], 3)).toBe('again');
    expect(heldChoice(5, false, [4, 5], null)).toBe('again');
  });

  it('on the stone that is sliding is not kept: it would only slide it back', () => {
    expect(heldChoice(3, true, [], 3)).toBe('back');
    // Behind another stone's tap it may be meant: kept, and looked at again when its turn comes.
    expect(heldChoice(3, true, [5], 3)).toBe('keep');
  });

  it('is not shown once as many taps wait as the game keeps (the game drops it with its "no" sound)', () => {
    const full = Array.from({ length: HELD_TAPS_MAX }, (_, i) => i + 1);
    expect(heldChoice(8, true, full, null)).toBe('full');
  });

  it('is let go at its turn if it would slide the last stone straight back along the slide it was made in', () => {
    expect(slidesStraightBack(3, 4, 4, 3)).toBe(true);
    // Another slide came between: the stone may go back now.
    expect(slidesStraightBack(3, 4, 5, 3)).toBe(false);
    // Another stone.
    expect(slidesStraightBack(5, 4, 4, 3)).toBe(false);
  });

  it('knows which stone the last slide moved', () => {
    const s0 = rules.initialState;
    expect(lastSlid(s0.tiles, null)).toBe(null);
    const move = rules.legalMoves(s0)[0];
    const s1 = rules.apply(s0, move);
    expect(lastSlid(s1.tiles, s0.tiles)).toBe(s0.tiles[move.cell]);
  });

  it('says which stone waits, with the number in its corner', () => {
    expect(heldWords(5)).toBe('Tap on tile 5 kept until this slide is over.');
  });
});
