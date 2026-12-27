import { solve, type RiddleRules } from '@riddle/engine';
import pictureTiles from '@riddle/level-19-picture-tiles';
import berryBridges from '@riddle/level-20-berry-bridges';

import pancakes from '@riddle/level-22-pancake-stack';
import familyPortrait from '@riddle/level-28-family-portrait';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on levels 19, 20, 22 and 28, which reuses 19's rules (see movesList.test.ts for level 1): the words of every button and every
 * state line in every position each level can reach, losses and the win included, and a win by the buttons alone.
 */

/** Every position a level can reach, and the ends (won or lost) one move past the playing ones. */
function positions<S>(r: RiddleRules<S, any>): { playing: S[]; ended: S[] } {
  const seen = new Set<string>();
  const playing: S[] = [];
  const ended: S[] = [];
  const todo = [r.initialState];
  while (todo.length) {
    const s = todo.pop()!;
    if (seen.has(r.key(s))) continue;
    seen.add(r.key(s));
    if (r.status(s).kind !== 'playing') {
      ended.push(s);
      continue;
    }
    playing.push(s);
    for (const m of r.legalMoves(s)) todo.push(r.apply(s, m));
  }
  return { playing, ended };
}

/** Plays a level by its button names alone and returns what the live region says after each one. */
function playByLabels<S>(r: RiddleRules<S, any>, names: string[], noun: string): string[] {
  let state = r.initialState;
  return names.map((name, i) => {
    const pick = moveChoices(r, state).find((c) => c.label === name);
    expect(pick, `a button "${name}" at move ${i + 1}; there are: ${moveChoices(r, state).map((c) => c.label).join(' | ')}`).toBeDefined();
    state = r.apply(state, pick!.move);
    return spokenState(r, state, r.status(state), i + 1, noun);
  });
}

// The bottom bar's buttons: a moves-list button must not start like one of them. These scenes have no buttons of their own.
const BAR_WORDS = /^(Undo|Redo|Restart|Hint)\b/;

/** A loss line, as said on this branch ("Oh no! …") or once the loss card's "Oh no!" is no longer said twice. */
const lossLine = (said: string) => said.replace(/^Oh no! /, '');

describe.each([
  ['level 19', pictureTiles, 100],
  ['level 20', berryBridges, 80],
  ['level 22', pancakes, 60],
  ['level 28', familyPortrait, 100],
] as [string, { rules: RiddleRules<any, any>; moveNoun: string }, number][])('the moves list (%s)', (_, level, longest) => {
  const r = level.rules;
  const { playing, ended } = positions(r);

  // Levels 19 and 28 reach some 96,000 positions: the faults are gathered and checked once, so the walk stays quick.
  it('every button, in every position, has words of its own, and every state line is short', () => {
    expect(playing.length).toBeGreaterThan(100);
    const faults: string[] = [];
    for (const s of playing) {
      const l = moveChoices(r, s).map((c) => c.label);
      if (l.length === 0) faults.push(`no button at ${r.key(s)}`);
      if (new Set(l).size !== l.length) faults.push(`two buttons alike: ${l.join(' | ')}`);
      for (const name of l) if (BAR_WORDS.test(name)) faults.push(`sounds like the bar's button: ${name}`);
      const said = spokenState(r, s, r.status(s), 1, level.moveNoun);
      if (said.length > longest || /undefined|NaN|\bOh no\b/.test(said)) faults.push(`line: ${said}`);
      if (faults.length > 10) break;
    }
    expect(faults).toEqual([]);
  }, 60_000);

  it('every end is said: a win by the count, a loss by where things were left, never the loss card\'s reason', () => {
    expect(ended.length).toBeGreaterThan(0);
    for (const s of ended) {
      const st = r.status(s);
      const said = spokenState(r, s, st, 9, level.moveNoun);
      if (st.kind === 'won') expect(said).toBe(`Solved in 9 ${level.moveNoun}!`);
      else {
        expect(lossLine(said)).toBe(r.describeState!(s));
        expect(said).not.toContain(st.kind === 'lost' ? st.reason : '?');
        // The line names no count of moves left: none are, and the card says why.
        expect(said).not.toMatch(/\b0\b| left\.$|patience/);
      }
    }
  }, 60_000);

  it('the solver\'s winning moves are all on the list', () => {
    let state = r.initialState;
    for (const m of solve(r)!.moves) {
      const pick = moveChoices(r, state).find((c) => r.key(r.apply(state, c.move)) === r.key(r.apply(state, m)));
      expect(pick).toBeDefined();
      state = r.apply(state, pick!.move);
    }
    expect(r.status(state).kind).toBe('won');
  });
});

describe('the moves list, in words written out by hand', () => {
  it('level 19: picture tiles, each row by its stones\' corner numbers, and Shelly\'s patience', () => {
    const r = pictureTiles.rules;
    expect(r.describeState!(r.initialState)).toBe("Back row: 7, 5, 2. Middle row: 8, gap, 3. Front row: 1, 4, 6. Shelly's patience: 60.");
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual(['Slide tile 5 towards you', 'Slide tile 4 away from you', 'Slide tile 8 right', 'Slide tile 3 left']);
    expect(playByLabels(r, ['Slide tile 4 away from you', 'Slide tile 1 right'], 'slides')).toEqual([
      "Back row: 7, 5, 2. Middle row: 8, 4, 3. Front row: 1, gap, 6. Shelly's patience: 59.",
      "Back row: 7, 5, 2. Middle row: 8, 4, 3. Front row: gap, 1, 6. Shelly's patience: 58.",
    ]);
    // The 60th slide without the picture whole: she nods off, and the line says only where the stones were left.
    const tired = { tiles: r.initialState.tiles, slides: 59 };
    const s = r.apply(tired, { cell: 1 });
    expect(r.status(s).kind).toBe('lost');
    expect(lossLine(spokenState(r, s, r.status(s), 60, 'slides'))).toBe('Back row: 7, gap, 2. Middle row: 8, 5, 3. Front row: 1, 4, 6.');
  });

  it('level 28: the family portrait, in level 19\'s words, with its own stones and Shelly\'s 80 slides', () => {
    const r = familyPortrait.rules;
    expect(r.describeState!(r.initialState)).toBe("Back row: 5, 1, gap. Middle row: 2, 4, 8. Front row: 6, 7, 3. Shelly's patience: 80.");
    // The gap starts in the back right corner: only two stones can move.
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual(['Slide tile 8 away from you', 'Slide tile 1 right']);
    expect(playByLabels(r, ['Slide tile 1 right', 'Slide tile 4 away from you'], 'slides')).toEqual([
      "Back row: 5, gap, 1. Middle row: 2, 4, 8. Front row: 6, 7, 3. Shelly's patience: 79.",
      "Back row: 5, 4, 1. Middle row: 2, gap, 8. Front row: 6, 7, 3. Shelly's patience: 78.",
    ]);
    // The 80th slide without the picture whole: she nods off, and the line says only where the stones were left.
    const tired = { tiles: r.initialState.tiles, slides: 79 };
    const s = r.apply(tired, { cell: 1 });
    expect(r.status(s).kind).toBe('lost');
    expect(lossLine(spokenState(r, s, r.status(s), 80, 'slides'))).toBe('Back row: 5, gap, 1. Middle row: 2, 4, 8. Front row: 6, 7, 3.');
  });

  it('level 20: berry bridges, with each islet\'s bridges counted on its button', () => {
    const r = berryBridges.rules;
    expect(r.describeState!(r.initialState)).toBe('Bramble waits on his raft. 12 berries left.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual([
      'Start on the lantern islet, with 3 bridges',
      'Start on the mushroom islet, with 4 bridges',
      'Start on the willow islet, with 4 bridges',
      'Start on the boulder islet, with 2 bridges',
      'Start on the stump islet, with 2 bridges',
      'Start on the lotus islet, with 4 bridges',
      'Start on the reed islet, with 3 bridges',
      'Start on the shell islet, with 2 bridges',
    ]);
    expect(playByLabels(r, ['Start on the lantern islet, with 3 bridges', 'Cross to the stump islet, 1 bridge on from there', 'Cross to the lotus islet, 3 bridges on from there'], 'moves')).toEqual([
      'Bramble is on the lantern islet. 12 berries left.',
      'Bramble is on the stump islet. 11 berries left.',
      'Bramble is on the lotus islet. 10 berries left.',
    ]);
    // Stranded: from the boulder islet's two bridges, round by the shell and willow islets and back to it.
    const lost = playByLabels(r, ['Start on the boulder islet, with 2 bridges', 'Cross to the shell islet, 1 bridge on from there', 'Cross to the willow islet, 3 bridges on from there', 'Cross to the boulder islet, no bridge on from there'], 'moves');
    expect(r.status(r.apply(r.apply(r.apply(r.apply(r.initialState, { to: 3 }), { to: 7 }), { to: 2 }), { to: 3 })).kind).toBe('lost');
    expect(lossLine(lost[3])).toBe('Bramble is on the boulder islet.');
    // The last bridge is said as the last berry, not as "no bridge on from there".
    const last = { at: 6, used: (1 << 12) - 1 - (1 << 10) };
    expect(moveChoices(r, last).map((c) => c.label)).toEqual(['Cross to the mushroom islet for the last berry']);
  });

  it('level 22: pancake stack, sizes from the top and the flips left', () => {
    const r = pancakes.rules;
    expect(r.describeState!(r.initialState)).toBe('Sizes from the top: 5, 3, 6, 1, 4, 2. 12 flips left.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual(['Flip the top 2 pancakes', 'Flip the top 3 pancakes', 'Flip the top 4 pancakes', 'Flip the top 5 pancakes', 'Flip the whole stack']);
    expect(playByLabels(r, ['Flip the top 2 pancakes', 'Flip the top 3 pancakes', 'Flip the whole stack', 'Flip the top 2 pancakes', 'Flip the top 4 pancakes', 'Flip the top 3 pancakes', 'Flip the top 2 pancakes'], 'flips')).toEqual([
      'Sizes from the top: 3, 5, 6, 1, 4, 2. 11 flips left.',
      'Sizes from the top: 6, 5, 3, 1, 4, 2. 10 flips left.',
      'Sizes from the top: 2, 4, 1, 3, 5, 6. 9 flips left.',
      'Sizes from the top: 4, 2, 1, 3, 5, 6. 8 flips left.',
      'Sizes from the top: 3, 1, 2, 4, 5, 6. 7 flips left.',
      'Sizes from the top: 2, 1, 3, 4, 5, 6. 6 flips left.',
      'Solved in 7 flips!',
    ]);
    const flips = playByLabels(r, Array(12).fill('Flip the whole stack'), 'flips');
    expect(flips[10]).toBe('Sizes from the top: 2, 4, 1, 6, 3, 5. 1 flip left.');
    expect(lossLine(flips[11])).toBe('Sizes from the top: 5, 3, 6, 1, 4, 2.');
  });
});
