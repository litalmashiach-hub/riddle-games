import { solve } from '@riddle/engine';
import twoJugs, { makeRules } from '@riddle/level-03-two-jugs';
import { describe, expect, it } from 'vitest';
import { hasMovesList, moveChoices, spokenState } from '../movesList';
import { MAX_PAR, MAX_SIZE, MIN_PAR, MIN_SIZE, aJug, checkRiddle, everyRiddle, jugLevel, parBand, riddleKey, riddleRun, runLine, sizeCap, specOf, type JugRiddle } from './jugRiddles';

/** The seeds the tests hold: runs 1 to 40, 30 riddles each. */
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const RUN = 30;

/** A search of its own, not the engine's: the fewest fills, empties and pours from two empty jugs to `goal` litres in one. */
function fewestMoves(a: number, b: number, goal: number): number | null {
  const seen = new Set(['0,0']);
  let edge: [number, number][] = [[0, 0]];
  for (let depth = 1; edge.length; depth++) {
    const next: [number, number][] = [];
    for (const [x, y] of edge) {
      const ab = Math.min(x, b - y);
      const ba = Math.min(y, a - x);
      for (const [u, v] of [[a, y], [x, b], [0, y], [x, 0], [x - ab, y + ab], [x + ba, y - ba]] as [number, number][]) {
        if (seen.has(`${u},${v}`)) continue;
        seen.add(`${u},${v}`);
        if (u === goal || v === goal) return depth;
        next.push([u, v]);
      }
    }
    edge = next;
  }
  return null;
}

describe('Endless Jugs: the generator', () => {
  const made: JugRiddle[] = SEEDS.flatMap((seed) => {
    const run = riddleRun(seed);
    return Array.from({ length: RUN }, (_, i) => run.at(i));
  });
  const distinct = new Map(made.map((r) => [riddleKey(r), r]));

  it('makes at least 200 different riddles over the fixed seeds', () => {
    expect(made.length).toBe(SEEDS.length * RUN);
    expect(distinct.size).toBeGreaterThanOrEqual(200);
  });

  it('every riddle made is won in exactly its par by the engine, and by a second search, and never in fewer', () => {
    for (const r of distinct.values()) {
      const rules = makeRules(specOf(r));
      const won = solve(rules)!;
      expect(won, riddleKey(r)).not.toBeNull();
      expect(won.moves.length, riddleKey(r)).toBe(r.par);
      // The solver's moves, played through the rules, do end with the goal in a jug.
      let s = rules.initialState;
      for (const m of won.moves) {
        expect(rules.legalMoves(s)).toContainEqual(m);
        s = rules.apply(s, m);
      }
      expect(rules.status(s).kind).toBe('won');
      expect(s.small === r.goal || s.big === r.goal).toBe(true);
      expect(fewestMoves(r.small, r.big, r.goal), riddleKey(r)).toBe(r.par);
    }
  });

  it('no riddle is trivial, too long, out of size, a doubled copy of a smaller one, or level 3 itself', () => {
    for (const r of distinct.values()) {
      expect(r.par).toBeGreaterThanOrEqual(MIN_PAR);
      expect(r.par).toBeLessThanOrEqual(MAX_PAR);
      expect(r.small).toBeGreaterThanOrEqual(MIN_SIZE);
      expect(r.big).toBeLessThanOrEqual(MAX_SIZE);
      expect(r.small).toBeLessThan(r.big);
      expect(r.goal).not.toBe(r.small);
      expect(r.goal).not.toBe(r.big);
      expect(riddleKey(r)).not.toBe('3-5-4');
    }
    expect(checkRiddle(3, 5, 4)).toBeNull();
    expect(checkRiddle(4, 6, 2)).toBeNull(); // 2 and 3 litres doubled
    expect(checkRiddle(4, 6, 3)).toBeNull(); // can't be done: every amount is even
    expect(checkRiddle(3, 5, 5)).toBeNull(); // one move
    expect(checkRiddle(3, 5, 2)).toBeNull(); // two moves
    expect(checkRiddle(3, 5, 1)).toEqual({ small: 3, big: 5, goal: 1, par: 4 });
  });

  it('the same seed gives the same run, and a run does not repeat itself in its first 30 riddles', () => {
    for (const seed of SEEDS) {
      const a = riddleRun(seed);
      const b = riddleRun(seed);
      const keys = Array.from({ length: RUN }, (_, i) => riddleKey(a.at(i)));
      expect(Array.from({ length: RUN }, (_, i) => riddleKey(b.at(i)))).toEqual(keys);
      // Asked out of order, or twice: still the same.
      expect(riddleKey(b.at(7))).toBe(keys[7]);
      expect(new Set(keys).size).toBe(RUN);
    }
    expect(riddleKey(riddleRun(1).at(0))).not.toBe(riddleKey(riddleRun(2).at(0)));
  });

  it('the par and the jug sizes rise gently: each riddle is inside the band for its place in the run', () => {
    expect([0, 2, 3, 5, 6, 500].map(sizeCap)).toEqual([9, 9, 12, 12, 15, 15]);
    expect([0, 2, 3, 5, 6, 9, 10, 500].map(parBand)).toEqual([[3, 4], [3, 4], [4, 6], [4, 6], [6, 8], [6, 8], [6, 10], [6, 10]]);
    for (const seed of SEEDS) {
      const run = riddleRun(seed);
      for (let i = 0; i < RUN; i++) {
        const [lo, hi] = parBand(i);
        expect(run.at(i).par).toBeGreaterThanOrEqual(lo);
        expect(run.at(i).par).toBeLessThanOrEqual(hi);
        expect(run.at(i).big).toBeLessThanOrEqual(sizeCap(i));
      }
    }
  });

  it('can make every riddle of its range, and each of those is checked the same way', () => {
    const all = everyRiddle();
    expect(all.length).toBeGreaterThanOrEqual(200);
    expect(new Set(all.map(riddleKey)).size).toBe(all.length);
    for (const r of all) expect(fewestMoves(r.small, r.big, r.goal), riddleKey(r)).toBe(r.par);
    // Every riddle the seeds made is one of them.
    const keys = new Set(all.map(riddleKey));
    for (const k of distinct.keys()) expect(keys.has(k), k).toBe(true);
  });

  it('makes a riddle fast enough that nobody waits for one', () => {
    const t0 = performance.now();
    const run = riddleRun(987654321);
    for (let i = 0; i < 100; i++) run.at(i);
    // 100 riddles, each with its searches: well under a second, even on a slow phone.
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe('Endless Jugs: a riddle as a level', () => {
  const r = checkRiddle(4, 9, 6)!;
  const level = jugLevel(r, 12);

  it('says its own numbers, and keeps level 3 as it was', () => {
    expect(r.par).toBe(8);
    expect(level.number).toBe(12);
    expect(level.bestMoves).toBe(8);
    expect(level.instructions[0]).toBe('Get exactly 6 litres of water into one jug.');
    expect(level.instructions[1]).toBe('You have a 4 litre jug and a 9 litre jug, with no marks in between.');
    expect(jugLevel(checkRiddle(3, 5, 1)!, 1).instructions[0]).toBe('Get exactly 1 litre of water into one jug.');
    // "an" before a number said with a vowel first: the card read "a 8 L jug".
    expect(jugLevel(checkRiddle(5, 8, 2)!, 1).instructions[1]).toBe('You have a 5 litre jug and an 8 litre jug, with no marks in between.');
    expect(jugLevel(checkRiddle(8, 11, 2)!, 1).instructions[1]).toBe('You have an 8 litre jug and an 11 litre jug, with no marks in between.');
    for (let size = MIN_SIZE; size <= MAX_SIZE; size++) expect(aJug(size)).toBe(`${size === 8 || size === 11 ? 'an' : 'a'} ${size} litre jug`);
    expect(aJug(18)).toBe('an 18 litre jug');
    expect(aJug(80)).toBe('an 80 litre jug');
    expect(level.world).toBe('meadow');
    expect(level.moveDurationMs).toBe(twoJugs.moveDurationMs);
    // Level 3 itself: the same words and the same six moves as before. Its hint says its button's words, litres in full.
    expect(twoJugs.rules.describeState!(twoJugs.rules.initialState)).toBe('3 litre jug: empty. 5 litre jug: empty.');
    expect(twoJugs.rules.describeMove({ kind: 'pour', jug: 'small' }, twoJugs.rules.initialState)).toBe('Pour the 3 litre jug into the 5 litre jug');
    expect(solve(twoJugs.rules)!.moves.length).toBe(6);
  });

  it('has a moves list that wins it in its par, with words of its own for every button and a short line after each move', () => {
    const rules = level.rules;
    expect(hasMovesList(rules)).toBe(true);
    expect(moveChoices(rules, rules.initialState).map((c) => c.label)).toEqual(['Fill the 4 litre jug', 'Fill the 9 litre jug']);
    expect(rules.describeState!(rules.initialState)).toBe('4 litre jug: empty. 9 litre jug: empty.');
    let s = rules.initialState;
    let n = 0;
    for (const m of solve(rules)!.moves) {
      const choices = moveChoices(rules, s);
      const labels = choices.map((c) => c.label);
      expect(new Set(labels).size, labels.join(' | ')).toBe(labels.length);
      const pick = choices.find((c) => rules.key(rules.apply(s, c.move)) === rules.key(rules.apply(s, m)));
      expect(pick, rules.describeMove(m, s)).toBeDefined();
      s = rules.apply(s, pick!.move);
      n++;
      const said = spokenState(rules, s, rules.status(s), n, level.moveNoun);
      expect(said.split(' ').length, said).toBeLessThanOrEqual(30);
    }
    expect(spokenState(rules, s, rules.status(s), n, level.moveNoun)).toBe('Solved in 8 moves!');
  });

  it('the run line counts riddles and stars in plain words', () => {
    expect(runLine(1, 3)).toBe('1 riddle solved this visit, 3 stars.');
    expect(runLine(2, 1)).toBe('2 riddles solved this visit, 1 star.');
  });
});
