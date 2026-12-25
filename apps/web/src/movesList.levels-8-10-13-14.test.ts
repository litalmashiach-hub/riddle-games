import { solve, type RiddleRules } from '@riddle/engine';
import threeJugs from '@riddle/level-08-three-jugs';
import fourPillarTower from '@riddle/level-10-four-pillar-tower';
import leapfrogLagoon from '@riddle/level-13-leapfrog-lagoon';
import fireflyLanterns from '@riddle/level-14-firefly-lanterns';
import frogParade from '@riddle/level-23-frog-parade';
import { describe, expect, it } from 'vitest';
import { hasMovesList, moveChoices, spokenState } from './movesList';

/**
 * The moves list on levels 8, 10, 13 and 14 (and 23, which is level 13 with a longer row and the same rules).
 * In every position each level can reach: the buttons have words of their own, sound like no other button on
 * the screen, and the state line is short and true. "True" is checked by reading the line back: a reader written
 * here, apart from the game, turns the words into a position, and it must be the very one the game is in.
 */

type AnyRules = RiddleRules<any, any>;

/** Every position a level can reach, the end positions (won or lost) included. */
function reachable(rules: AnyRules) {
  const seen = new Map<string, unknown>();
  const todo = [rules.initialState];
  while (todo.length) {
    const s = todo.pop();
    const k = rules.key(s);
    if (seen.has(k)) continue;
    seen.set(k, s);
    if (rules.status(s).kind !== 'playing') continue;
    for (const m of rules.legalMoves(s)) todo.push(rules.apply(s, m));
  }
  return [...seen.values()];
}

const NUM = (w: string) => Number(w);

/** Reads a level's state line back into the key of the position it describes. */
const READ: Record<number, (line: string) => string> = {
  8: (line) => {
    const m = line.match(/^8 litre flask: (.+)\. 5 litre flask: (.+)\. 3 litre flask: (.+)\.$/);
    if (!m) throw new Error(line);
    const caps = [8, 5, 3];
    return m
      .slice(1)
      .map((w, i) => {
        if (w === 'empty') return 0;
        const n = NUM(w.match(/^(\d+) litres?(, full)?$/)![1]);
        expect(w.endsWith(', full'), w).toBe(n === caps[i]);
        expect(w.includes(n === 1 ? '1 litre' : 'litres'), w).toBe(true);
        return n;
      })
      .join(',');
  },
  10: (line) => {
    const m = line.match(/^First pillar: (.+)\. Second: (.+)\. Third: (.+)\. Fourth: (.+)\.$/);
    if (!m) throw new Error(line);
    const peg = Array<number>(6).fill(-1);
    m.slice(1).forEach((w, p) => {
      if (w === 'empty') return;
      const cogs = w.split(', ').map(NUM);
      // Bottom first: biggest at the bottom, so the numbers only go down.
      for (let i = 1; i < cogs.length; i++) expect(cogs[i], w).toBeLessThan(cogs[i - 1]);
      for (const c of cogs) peg[c - 1] = p;
    });
    expect(peg).not.toContain(-1);
    return peg.join('');
  },
  13: (line) => {
    const m = line.match(/^Pads 1 to (\d+): (.+)\.$/);
    if (!m) throw new Error(line);
    const row = m[2].split(', ').map((w) => ({ green: 'G', orange: 'O', empty: '.' })[w]!);
    expect(row.length).toBe(NUM(m[1]));
    return row.join('');
  },
  14: (line) => {
    // No taps left is a loss, which the loss card says: the line then has no count.
    const m = line.match(/^Back row: (.+)\. Middle row: (.+)\. Front row: (.+?)\.(?: (\d+) taps? left\.)?$/);
    if (!m) throw new Error(line);
    let lit = 0;
    m.slice(1, 4).forEach((row, r) => row.split(', ').forEach((w, c) => w === 'lit' && (lit |= 1 << (r * 3 + c))));
    const left = m[4] == null ? 0 : NUM(m[4]);
    expect(m[4], 'never "0 taps left"').not.toBe('0');
    if (left > 0) expect(line.includes(left === 1 ? '1 tap left' : 'taps left'), line).toBe(true);
    return `${lit}|${12 - left}`;
  },
};
READ[23] = READ[13];

/** The words of the scene's and the screen's own buttons, which a list button must not start like. */
const OTHER_BUTTONS = /^(Row|Sail|Undo|Redo|Restart|Hint|Rules|Back|Sound|Fill at|Empty|Pick|Drop|Put)\b/;

const LEVELS = [threeJugs, fourPillarTower, leapfrogLagoon, fireflyLanterns, frogParade];

describe.each(LEVELS.map((l) => [l.number, l] as const))('the moves list on level %i', (number, level) => {
  const rules = level.rules as AnyRules;
  const all = reachable(rules);

  it('is there', () => {
    expect(hasMovesList(rules)).toBe(true);
  });

  it('in every position, has buttons with words of their own, that sound like no other button', () => {
    for (const s of all) {
      if (rules.status(s).kind !== 'playing') continue;
      const labels = moveChoices(rules, s).map((c) => c.label);
      expect(labels.length, rules.key(s)).toBeGreaterThan(0);
      expect(new Set(labels).size, labels.join(' | ')).toBe(labels.length);
      for (const l of labels) {
        expect(l).not.toMatch(OTHER_BUTTONS);
        // No letters read out one by one ("8 L"), no signs read aloud ("up arrow"), no brackets.
        expect(l).not.toMatch(/\d L\b|[()⬆⬇⬅➡←→↑↓]/);
        // Levels 13 and 23 name each frog by its badge as well as its colour ("the crowned orange frog"), for a player
        // who can't tell green from orange: a leap is up to 73 letters, still short of level 21's and 29's 86.
        expect(l.length, l).toBeLessThanOrEqual(number === 13 || number === 23 ? 75 : 60);
      }
    }
  });

  it('in every position, the state line is short, and reads back as that very position', () => {
    for (const s of all) {
      const st = rules.status(s);
      const line = spokenState(rules, s, st, 3, level.moveNoun);
      expect(line.length, line).toBeLessThanOrEqual(100);
      if (st.kind === 'won') {
        expect(line).toBe(`Solved in 3 ${level.moveNoun}!`);
        continue;
      }
      // A loss says where everything was left; the reason is the loss card's, and is not repeated.
      const body = st.kind === 'lost' ? line.replace(/^Oh no! /, '') : line;
      if (st.kind === 'lost') expect(line).not.toContain(st.reason);
      expect(READ[number](body), line).toBe(rules.key(s));
    }
  });

  it("is won by its own buttons, along the solver's moves", () => {
    let s = rules.initialState;
    for (const m of solve(rules)!.moves) {
      const to = rules.key(rules.apply(s, m));
      const pick = moveChoices(rules, s).find((c) => rules.key(rules.apply(s, c.move)) === to);
      expect(pick, rules.describeMove(m, s)).toBeDefined();
      s = rules.apply(s, pick!.move);
    }
    expect(rules.status(s).kind).toBe('won');
  });
});

describe('the words, as written out by hand', () => {
  const words = (level: { rules: unknown }, s: unknown) => moveChoices(level.rules as AnyRules, s).map((c) => c.label);

  it('level 8: litres in full, the amount after the flasks, which are the hint\'s words', () => {
    const r = threeJugs.rules;
    expect(r.describeState!(r.initialState)).toBe('8 litre flask: 8 litres, full. 5 litre flask: empty. 3 litre flask: empty.');
    expect(words(threeJugs, r.initialState)).toEqual(['Pour the 8 litre flask into the 5 litre flask: 5 litres', 'Pour the 8 litre flask into the 3 litre flask: 3 litres']);
    expect(r.describeState!([4, 1, 3])).toBe('8 litre flask: 4 litres. 5 litre flask: 1 litre. 3 litre flask: 3 litres, full.');
    expect(r.describeMove({ from: 0, to: 1 }, r.initialState)).toBe('Pour the 8 litre flask into the 5 litre flask');
  });

  it('level 10: cogs by number, 1 the smallest, bottom first', () => {
    const r = fourPillarTower.rules;
    expect(r.describeState!(r.initialState)).toBe('First pillar: 6, 5, 4, 3, 2, 1. Second: empty. Third: empty. Fourth: empty.');
    expect(words(fourPillarTower, r.initialState)).toEqual(['Move cog 1 to the second pillar', 'Move cog 1 to the third pillar', 'Move cog 1 to the fourth pillar']);
    const s = r.apply(r.apply(r.initialState, { from: 0, to: 3 }), { from: 0, to: 1 });
    expect(r.describeState!(s)).toBe('First pillar: 6, 5, 4, 3. Second: 2. Third: empty. Fourth: 1.');
  });

  it('level 13: every pad by its number, and the hint\'s own words on the buttons', () => {
    const r = leapfrogLagoon.rules;
    expect(r.describeState!(r.initialState)).toBe('Pads 1 to 7: green, green, green, empty, orange, orange, orange.');
    expect(words(leapfrogLagoon, r.initialState)).toEqual(['The flowered green frog on pad 3 hops right', 'The crowned orange frog on pad 5 hops left']);
    const s = r.apply(r.initialState, { from: 2 });
    expect(words(leapfrogLagoon, s)).toEqual(['The flowered green frog on pad 2 hops right', 'The crowned orange frog on pad 5 leaps left over the flowered green frog']);
  });

  it('level 14: each row left to right, and the taps left', () => {
    const r = fireflyLanterns.rules;
    expect(r.describeState!(r.initialState)).toMatch(/^Back row: (lit|dark), (lit|dark), (lit|dark)\. Middle row: .+\. Front row: .+\. 12 taps left\.$/);
    expect(words(fireflyLanterns, r.initialState)).toEqual([
      'Tap the back left lily pad', 'Tap the back middle lily pad', 'Tap the back right lily pad',
      'Tap the middle left lily pad', 'Tap the centre lily pad', 'Tap the middle right lily pad',
      'Tap the front left lily pad', 'Tap the front middle lily pad', 'Tap the front right lily pad',
    ]);
    expect(r.describeState!({ lit: 0b111_000_101, taps: 11, frog: 4 })).toBe('Back row: lit, dark, lit. Middle row: dark, dark, dark. Front row: lit, lit, lit. 1 tap left.');
  });
});
