import { solve, type RiddleRules } from '@riddle/engine';
import lastAcorn from '@riddle/level-31-last-acorn';
import pumpkinShuffle from '@riddle/level-32-pumpkin-shuffle';
import watchfulOwls from '@riddle/level-33-watchful-owls';
import bunnyHop from '@riddle/level-34-bunny-hop';
import lanternLock from '@riddle/level-35-lantern-lock';
import { describe, expect, it } from 'vitest';
import { moveChoices, moveGroups, spokenState } from './movesList';

/**
 * The moves list on the five levels of Harvest Hollow, 31 to 35 (see movesList.test.ts for level 1): the words of
 * every button and every state line in every position each level can reach, losses and wins included, a win by
 * the buttons alone, and each level's words written out by hand.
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

describe.each([
  ['level 31', lastAcorn, 90, 20],
  ['level 32', pumpkinShuffle, 120, 100],
  ['level 33', watchfulOwls, 80, 50],
  ['level 34', bunnyHop, 70, 100],
  ['level 35', lanternLock, 50, 20],
] as [string, { rules: RiddleRules<any, any>; moveNoun: string }, number, number][])('the moves list (%s)', (_, level, longest, atLeast) => {
  const r = level.rules;
  const { playing, ended } = positions(r);

  it('every button, in every position, has words of its own, and every state line is short', () => {
    expect(playing.length).toBeGreaterThan(atLeast);
    const faults: string[] = [];
    for (const s of playing) {
      const l = moveChoices(r, s).map((c) => c.label);
      if (l.length === 0) faults.push(`no button at ${r.key(s)}`);
      // One button for each move the rules allow: none is folded into another here.
      if (l.length !== r.legalMoves(s).length) faults.push(`${r.legalMoves(s).length} moves, ${l.length} buttons at ${r.key(s)}`);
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
        expect(said).toBe(r.describeState!(s));
        expect(said).not.toContain(st.kind === 'lost' ? st.reason : '?');
        // The line names no count of moves left: none are, and the card says why.
        expect(said).not.toMatch(/\b0\b| left\.$|undefined|\bOh no\b/);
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
  it('level 31: the acorns of each row, after what Nutkin took, with a heading for each row', () => {
    const r = lastAcorn.rules;
    expect(r.describeState!(r.initialState)).toBe('Top row: 3. Middle row: 4. Bottom row: 5.');
    const first = moveGroups(moveChoices(r, r.initialState));
    expect(first.map((g) => g.name)).toEqual(['Top row', 'Middle row', 'Bottom row']);
    expect(first.map((g) => g.choices.map((c) => c.label))).toEqual([
      ['Take 1 acorn from the top row', 'Take 2 acorns from the top row', 'Take the whole top row'],
      ['Take 1 acorn from the middle row', 'Take 2 acorns from the middle row', 'Take 3 acorns from the middle row', 'Take the whole middle row'],
      ['Take 1 acorn from the bottom row', 'Take 2 acorns from the bottom row', 'Take 3 acorns from the bottom row', 'Take 4 acorns from the bottom row', 'Take the whole bottom row'],
    ]);
    // Two from the top leaves 1, 4, 5, which Nutkin can't win from: he nibbles one off the longest row.
    const win = ['Take 2 acorns from the top row', 'Take the whole top row', 'Take 1 acorn from the bottom row', 'Take 1 acorn from the bottom row', 'Take 1 acorn from the bottom row', 'Take the whole bottom row'];
    expect(playByLabels(r, win, 'turns')).toEqual([
      'Nutkin took 1 from the bottom row. Top row: 1. Middle row: 4. Bottom row: 4.',
      'Nutkin took 1 from the middle row. Top row: 0. Middle row: 3. Bottom row: 4.',
      'Nutkin took 1 from the middle row. Top row: 0. Middle row: 2. Bottom row: 3.',
      'Nutkin took 1 from the middle row. Top row: 0. Middle row: 1. Bottom row: 2.',
      'Nutkin took 1 from the middle row. Top row: 0. Middle row: 0. Bottom row: 1.',
      'Solved in 6 turns!',
    ]);
    // An empty row has no heading and no button.
    const late = r.apply(r.apply(r.initialState, { row: 0, take: 2 }), { row: 0, take: 1 });
    expect(moveGroups(moveChoices(r, late)).map((g) => g.name)).toEqual(['Middle row', 'Bottom row']);
    // A slip: the whole bottom row leaves 3 and 4, and Nutkin evens them. Then the whole middle row, and he takes the rest.
    expect(playByLabels(r, ['Take the whole bottom row', 'Take the whole middle row'], 'turns')).toEqual([
      'Nutkin took 1 from the middle row. Top row: 3. Middle row: 3. Bottom row: 0.',
      'Nutkin took the last 3 acorns, from the top row.',
    ]);
  });

  it('level 32: the row place by place, and the moves left', () => {
    const r = pumpkinShuffle.rules;
    expect(r.describeState!(r.initialState)).toBe('From the left: pumpkin, pear, pumpkin, pear, pumpkin, pear, pumpkin, pear, gap, gap. 10 moves left.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual([
      'Move the pumpkin and the pear from places 1 and 2 into the gap',
      'Move the pear and the pumpkin from places 2 and 3 into the gap',
      'Move the pumpkin and the pear from places 3 and 4 into the gap',
      'Move the pear and the pumpkin from places 4 and 5 into the gap',
      'Move the pumpkin and the pear from places 5 and 6 into the gap',
      'Move the pear and the pumpkin from places 6 and 7 into the gap',
      'Move the pumpkin and the pear from places 7 and 8 into the gap',
    ]);
    const win = [
      'Move the pear and the pumpkin from places 2 and 3 into the gap',
      'Move the pumpkin and the pear from places 5 and 6 into the gap',
      'Move the two pears from places 8 and 9 into the gap',
      'Move the two pumpkins from places 1 and 2 into the gap',
    ];
    expect(playByLabels(r, win, 'moves')).toEqual([
      'From the left: pumpkin, gap, gap, pear, pumpkin, pear, pumpkin, pear, pear, pumpkin. 9 moves left.',
      'From the left: pumpkin, pumpkin, pear, pear, gap, gap, pumpkin, pear, pear, pumpkin. 8 moves left.',
      'From the left: pumpkin, pumpkin, pear, pear, pear, pear, pumpkin, gap, gap, pumpkin. 7 moves left.',
      'Solved in 4 moves!',
    ]);
    // Ten moves to and fro: the tenth is said as where the row was left, with no count.
    const toAndFro = Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? 'Move the pumpkin and the pear from places 1 and 2 into the gap' : 'Move the pumpkin and the pear from places 9 and 10 into the gap'));
    const said = playByLabels(r, toAndFro, 'moves');
    expect(said[8]).toBe('From the left: gap, gap, pumpkin, pear, pumpkin, pear, pumpkin, pear, pumpkin, pear. 1 move left.');
    expect(said[9]).toBe('From the left: pumpkin, pear, pumpkin, pear, pumpkin, pear, pumpkin, pear, gap, gap.');
  });

  it('level 33: where the owls sit, the stumps still unwatched, and a heading for each row', () => {
    const r = watchfulOwls.rules;
    expect(r.describeState!(r.initialState)).toBe('Grandpa Hoot on B5. No other owl yet. 12 stumps are unwatched.');
    const first = moveGroups(moveChoices(r, r.initialState));
    expect(first.map((g) => `${g.name}: ${g.choices.map((c) => c.label.replace('Seat an owl on ', '')).join(' ')}`)).toEqual(['Row 1: A1 C1 D1 E1', 'Row 2: A2 C2 D2', 'Row 3: A3 C3 E3', 'Row 4: D4 E4']);
    expect(playByLabels(r, ['Seat an owl on D1', 'Seat an owl on A2', 'Seat an owl on C3', 'Seat an owl on E4'], 'moves')).toEqual([
      'Grandpa Hoot on B5. An owl on D1. 5 stumps are unwatched.',
      'Grandpa Hoot on B5. Owls on D1, A2. 3 stumps are unwatched.',
      'Grandpa Hoot on B5. Owls on D1, A2, C3. 1 stump is unwatched.',
      'Solved in 4 moves!',
    ]);
    // A dead end: A1 and C2 leave one stump, and an owl there leaves none. The owls can be lifted, under a heading of their own.
    expect(playByLabels(r, ['Seat an owl on A1', 'Seat an owl on C2', 'Seat an owl on E3'], 'moves')).toEqual([
      'Grandpa Hoot on B5. An owl on A1. 4 stumps are unwatched.',
      'Grandpa Hoot on B5. Owls on A1, C2. 1 stump is unwatched.',
      'Grandpa Hoot on B5. Owls on A1, C2, E3. No stump is unwatched.',
    ]);
    const stuck = [0, 7, 14].reduce((s, cell) => r.apply(s, { cell }), r.initialState);
    expect(moveGroups(moveChoices(r, stuck)).map((g) => `${g.name}: ${g.choices.map((c) => c.label).join(' | ')}`)).toEqual(['Lift an owl: Lift the owl off A1 | Lift the owl off C2 | Lift the owl off E3']);
    expect(r.describeMap!(r.initialState)).toHaveLength(3);
  });

  it('level 34: how many bunnies are up, and the shorter list of burrows', () => {
    const r = bunnyHop.rules;
    expect(r.describeState!(r.initialState)).toBe('14 bunnies up. Empty burrow: 1.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual(['Leap from burrow 4 over 2 into 1', 'Leap from burrow 6 over 3 into 1']);
    expect(playByLabels(r, ['Leap from burrow 4 over 2 into 1', 'Leap from burrow 6 over 5 into 4', 'Leap from burrow 1 over 3 into 6'], 'leaps')).toEqual([
      '13 bunnies up. Empty burrows: 2 and 4.',
      '12 bunnies up. Empty burrows: 2, 5 and 6.',
      '11 bunnies up. Empty burrows: 1, 2, 3 and 5.',
    ]);
    expect(r.describeMap!(r.initialState)).toContain('The third row: burrows 4, 5 and 6.');
    // Stuck: the loss line says who is left and where; the card says that none can leap.
    const { ended } = positions(r);
    const lost = ended.filter((s) => r.status(s).kind === 'lost');
    expect(lost.length).toBeGreaterThan(10);
    for (const s of lost) expect(spokenState(r, s, r.status(s), 5, 'leaps')).toMatch(/^\d+ bunnies up(, in burrows [\d, and]+|\. Empty burrows: [\d, and]+)\.$/);
  });

  it('level 35: each lantern, lit or dark, and never more than two buttons', () => {
    const r = lanternLock.rules;
    expect(r.describeState!(r.initialState)).toBe('From the left: dark, dark, dark, dark, dark.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual(['Light the first lantern']);
    expect(playByLabels(r, ['Light the first lantern', 'Light the second lantern', 'Put out the first lantern', 'Light the third lantern'], 'switches')).toEqual([
      'From the left: lit, dark, dark, dark, dark.',
      'From the left: lit, lit, dark, dark, dark.',
      'From the left: dark, lit, dark, dark, dark.',
      'From the left: dark, lit, lit, dark, dark.',
    ]);
    const s = [0, 1, 0].reduce((st, i) => r.apply(st, { i }), r.initialState);
    expect(moveChoices(r, s).map((c) => c.label)).toEqual(['Light the first lantern', 'Light the third lantern']);
    for (const p of positions(r).playing) expect(moveChoices(r, p).length).toBeLessThanOrEqual(2);
  });
});
