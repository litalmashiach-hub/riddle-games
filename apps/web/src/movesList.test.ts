import { solve, type RiddleRules } from '@riddle/engine';
import wolfTwoSheep from '@riddle/level-01-wolf-two-sheep';
import wolfGoatCabbage from '@riddle/level-02-wolf-goat-cabbage';
import twoJugs from '@riddle/level-03-two-jugs';
import hanoi from '@riddle/level-04-tower-of-hanoi';
import explorers from '@riddle/level-06-explorers-guardians';
import moonlitTower from '@riddle/level-30-moonlit-tower';
import { describe, expect, it } from 'vitest';
import { LEVELS } from './levels';
import { hasMovesList, moveChoices, spokenState } from './movesList';

const rules = wolfTwoSheep.rules;
const labels = (s: unknown) => moveChoices(rules, s).map((c) => c.label);

describe('the moves list (level 1)', () => {
  it('names each move once, in words that sound like no other button on the screen', () => {
    // The two sheep are one button: either one leads to the same position.
    expect(labels(rules.initialState)).toEqual(['Cross alone', 'Take the wolf across', 'Take a sheep across']);
    const there = rules.apply(rules.initialState, { passenger: 'wolf' });
    expect(labels(there)).toEqual(['Cross back alone', 'Bring the wolf back']);
    // Never the scene's own button's name, "Row across" or "Row back", nor one of the bottom bar's.
    for (const l of [...labels(rules.initialState), ...labels(there)]) expect(l).not.toMatch(/^(Row|Undo|Redo|Restart|Hint)\b/);
  });

  it('says who is on each bank, short enough to hear after every move', () => {
    expect(rules.describeState!(rules.initialState)).toBe('Near bank: the boat, the wolf and both sheep. Far bank: nobody.');
    const s = rules.apply(rules.initialState, { passenger: 'wolf' });
    expect(rules.describeState!(s)).toBe('Near bank: both sheep. Far bank: the boat and the wolf.');
  });

  it('wins level 1 by its own buttons alone, and every state line along the way is short', () => {
    let state = rules.initialState;
    const sol = solve(rules)!;
    for (const m of sol.moves) {
      // The move is on the list, under the words of the move the solver made.
      const pick = moveChoices(rules, state).find((c) => rules.key(rules.apply(state, c.move)) === rules.key(rules.apply(state, m)));
      expect(pick, `a button for ${rules.describeMove(m, state)}`).toBeDefined();
      state = rules.apply(state, pick!.move);
      const said = spokenState(rules, state, rules.status(state), 0, 'crossings');
      expect(said.length, said).toBeLessThanOrEqual(80);
    }
    expect(rules.status(state).kind).toBe('won');
    expect(spokenState(rules, state, rules.status(state), 7, 'crossings')).toBe('Solved in 7 crossings!');
  });

  it('a loss says where everyone was left, and not the loss card\'s "Oh no!"', () => {
    const s = rules.apply(rules.initialState, { passenger: 'sheepA' });
    expect(spokenState(rules, s, rules.status(s), 1, 'crossings')).toBe('Near bank: the wolf and a sheep. Far bank: the boat and a sheep.');
  });

  it('every button of level 1, in every position, has words of its own', () => {
    const seen = new Set<string>();
    const todo = [rules.initialState];
    while (todo.length) {
      const s = todo.pop()!;
      if (seen.has(rules.key(s)) || rules.status(s).kind !== 'playing') continue;
      seen.add(rules.key(s));
      const l = labels(s);
      expect(new Set(l).size, l.join(' | ')).toBe(l.length);
      for (const m of rules.legalMoves(s)) todo.push(rules.apply(s, m));
    }
    expect(seen.size).toBeGreaterThan(3);
  });

  it('is on the levels that have been looked at, and no other', async () => {
    const levels = await Promise.all(LEVELS.filter((e) => e.level).map((e) => e.level!.load()));
    expect(levels.filter((l) => hasMovesList(l.rules)).map((l) => l.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35]);
  });
});

/** Every position a level can reach while it is still being played. */
function positions<S>(r: RiddleRules<S, any>): S[] {
  const seen = new Map<string, S>();
  const todo = [r.initialState];
  while (todo.length) {
    const s = todo.pop()!;
    if (seen.has(r.key(s)) || r.status(s).kind !== 'playing') continue;
    seen.set(r.key(s), s);
    for (const m of r.legalMoves(s)) todo.push(r.apply(s, m));
  }
  return [...seen.values()];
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

// The scene's own buttons, and the bottom bar's: a moves-list button must not start like one of them.
const SCENE_WORDS = /^(Row|Sail|Undo|Redo|Restart|Hint|Fill at|Empty in|Pour into)\b/;

describe.each([
  ['level 2', wolfGoatCabbage.rules],
  ['level 3', twoJugs.rules],
  ['level 4', hanoi.rules],
  ['level 6', explorers.rules],
  ['level 30', moonlitTower.rules],
] as [string, RiddleRules<any, any>][])('the moves list (%s)', (_, r) => {
  it('every button, in every position, has words of its own, unlike the scene\'s buttons, and every state line is short', () => {
    const all = positions(r);
    expect(all.length).toBeGreaterThan(3);
    for (const s of all) {
      const l = moveChoices(r, s).map((c) => c.label);
      expect(l.length).toBeGreaterThan(0);
      expect(new Set(l).size, l.join(' | ')).toBe(l.length);
      for (const name of l) expect(name).not.toMatch(SCENE_WORDS);
      const said = r.describeState!(s);
      expect(said.length, said).toBeLessThanOrEqual(100);
    }
  });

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
  it('level 2: wolf, goat and cabbage', () => {
    const r = wolfGoatCabbage.rules;
    expect(r.describeState!(r.initialState)).toBe('Near bank: the boat, the wolf, the goat and the cabbage. Far bank: nobody.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual(['Cross alone', 'Take the wolf across', 'Take the goat across', 'Take the cabbage across']);
    expect(
      playByLabels(r, ['Take the goat across', 'Cross back alone', 'Take the wolf across', 'Bring the goat back', 'Take the cabbage across', 'Cross back alone', 'Take the goat across'], 'crossings'),
    ).toEqual([
      'Near bank: the wolf and the cabbage. Far bank: the boat and the goat.',
      'Near bank: the boat, the wolf and the cabbage. Far bank: the goat.',
      'Near bank: the cabbage. Far bank: the boat, the wolf and the goat.',
      'Near bank: the boat, the goat and the cabbage. Far bank: the wolf.',
      'Near bank: the goat. Far bank: the boat, the wolf and the cabbage.',
      'Near bank: the boat and the goat. Far bank: the wolf and the cabbage.',
      'Solved in 7 crossings!',
    ]);
    expect(playByLabels(r, ['Take the wolf across'], 'crossings')).toEqual(['Near bank: the goat and the cabbage. Far bank: the boat and the wolf.']);
  });

  it('level 3: two jugs', () => {
    const r = twoJugs.rules;
    expect(r.describeState!(r.initialState)).toBe('3 litre jug: empty. 5 litre jug: empty.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual(['Fill the 3 litre jug', 'Fill the 5 litre jug']);
    expect(
      playByLabels(r, ['Fill the 5 litre jug', 'Pour the 5 litre jug into the 3 litre jug', 'Empty the 3 litre jug', 'Pour the 5 litre jug into the 3 litre jug', 'Fill the 5 litre jug', 'Pour the 5 litre jug into the 3 litre jug'], 'moves'),
    ).toEqual([
      '3 litre jug: empty. 5 litre jug: 5 litres, full.',
      '3 litre jug: 3 litres, full. 5 litre jug: 2 litres.',
      '3 litre jug: empty. 5 litre jug: 2 litres.',
      '3 litre jug: 2 litres. 5 litre jug: empty.',
      '3 litre jug: 2 litres. 5 litre jug: 5 litres, full.',
      'Solved in 6 moves!',
    ]);
  });

  it('level 4: tower of Hanoi', () => {
    const r = hanoi.rules;
    expect(r.describeState!(r.initialState)).toBe('Left pillar: 4, 3, 2, 1. Middle pillar: empty. Right pillar: empty.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual(['Move the smallest disc to the middle pillar', 'Move the smallest disc to the right pillar']);
    const s = r.apply(r.initialState, { from: 0, to: 1 });
    expect(r.describeState!(s)).toBe('Left pillar: 4, 3, 2. Middle pillar: 1. Right pillar: empty.');
    expect(moveChoices(r, s).map((c) => c.label)).toEqual(['Move disc 2 to the right pillar', 'Move the smallest disc to the left pillar', 'Move the smallest disc to the right pillar']);
  });

  it('level 6: explorers and guardians', () => {
    const r = explorers.rules;
    expect(r.describeState!(r.initialState)).toBe('Near bank: the barge, three explorers and three guardians. Far bank: nobody.');
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual([
      'Take two explorers across',
      'Take an explorer and a guardian across',
      'Take two guardians across',
      'Take one explorer across',
      'Take one guardian across',
    ]);
    expect(playByLabels(r, ['Take two guardians across', 'Bring one guardian back'], 'crossings')).toEqual([
      'Near bank: three explorers and one guardian. Far bank: the barge and two guardians.',
      'Near bank: the barge, three explorers and two guardians. Far bank: one guardian.',
    ]);
    expect(playByLabels(r, ['Take two explorers across'], 'crossings')).toEqual([
      'Near bank: one explorer and three guardians. Far bank: the barge and two explorers.',
    ]);
  });
});
