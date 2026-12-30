import type { RiddleLevel, RiddleRules } from '@riddle/engine';
import { whyNot } from '@riddle/level-35-lantern-lock/src/rules';
import { describe, expect, it } from 'vitest';
import { LEVELS } from './levels';
import { hintPlaceNames, placeNames } from './placeNames';

/**
 * Words name only what the screen shows. A hint that says "Turn the crystal on row 5, column 3" on a pond with no row
 * or column marked sends a sighted player counting; the moves list says the same words to a VoiceOver user, who has
 * no gold ring to fall back on. So wherever a level's words name a place by a number or a letter (row 3, pad 5,
 * burrow 4, B5), the level must say that its board paints that very name (`drawnLabels`), and its scene draws it
 * from the same list (PlaceLabels in @riddle/props). Places with names of their own (the left pillar, the back
 * middle lily pad, the lantern islet) need none.
 *
 * Held here, for every level in the game: every hint and every moves-list button in every position it can reach
 * (up to a few thousand), each line the list says after a move, its map, the names of its groups of buttons, its
 * loss lines, its rules card and its refusal notes that the rules write.
 */

const BUILT = LEVELS.filter((entry) => entry.level);
const LOADED = await Promise.all(BUILT.map((entry) => entry.level!.load()));

/** How many positions of a level are read. Enough to reach every kind of line in every level, in a few seconds. */
const READ = 2500;

/** Every line of words a level can show or say, from its start, read breadth first. */
function linesOf(level: RiddleLevel): Set<string> {
  const r = level.rules as RiddleRules<unknown, unknown>;
  const out = new Set<string>([...level.instructions, ...level.controls, level.tagline, ...(level.starLine ? [level.starLine] : []), ...(r.moveGroups ?? []).map((g) => g.name)]);
  const seen = new Set<string>([r.key(r.initialState)]);
  const open: unknown[] = [r.initialState];
  for (let i = 0; i < open.length && i < READ; i++) {
    const s = open[i];
    const status = r.status(s);
    if (r.describeState) out.add(r.describeState(s));
    if (r.describeMap && i < 50) for (const line of r.describeMap(s)) out.add(line);
    if (status.kind === 'lost') out.add(status.reason);
    if (status.kind !== 'playing') continue;
    for (const m of r.legalMoves(s)) {
      out.add(r.describeMove(m, s));
      if (r.moveLabel) out.add(r.moveLabel(m, s));
      const next = r.apply(s, m);
      if (r.describeChange) {
        const change = r.describeChange(s, next);
        if (change) out.add(change);
      }
      const k = r.key(next);
      if (!seen.has(k)) (seen.add(k), open.push(next));
    }
  }
  return out;
}

/** The names in a level's lines that its board doesn't paint, as "row 7 in: <line>". */
function unlabeled(level: RiddleLevel, lines: Iterable<string>): string[] {
  const out: string[] = [];
  for (const line of lines) {
    for (const { word, name } of placeNames(line)) {
      if (!level.drawnLabels?.[word]?.includes(name)) out.push(`${word} ${name} in: ${line}`);
    }
  }
  return [...new Set(out)];
}

describe('every hint and every line of the moves list names only places the board shows', () => {
  for (const level of LOADED) {
    it(`${level.number} ${level.title}`, () => {
      const bad = unlabeled(level, linesOf(level));
      expect(bad.slice(0, 8), `${bad.length} names that the board doesn't paint`).toEqual([]);
    }, 60_000);
  }

  it('35 Lantern Lock: the refusal notes too', () => {
    const level = LOADED.find((l) => l.number === 35)!;
    const notes: string[] = [];
    for (let bits = 0; bits < 32; bits++) {
      const lit = Array.from({ length: 5 }, (_, i) => ((bits >> i) & 1) === 1);
      for (let i = 1; i < 5; i++) notes.push(whyNot(lit, i));
    }
    expect(unlabeled(level, notes)).toEqual([]);
  });

  it('a level that paints names lists each one once, and every one is short', () => {
    for (const level of LOADED) {
      for (const [word, names] of Object.entries(level.drawnLabels ?? {})) {
        expect(names!.length, `${level.number} ${word}`).toBeGreaterThan(0);
        expect(new Set(names).size, `${level.number} ${word}`).toBe(names!.length);
        for (const name of names!) expect(name).toMatch(/^(\d{1,2}|[A-Z])$/);
      }
    }
  });
});

describe('the guard itself', () => {
  it('finds a number or a letter after each place word, and a square by its chess name', () => {
    expect(placeNames('Turn the crystal on row 5, column 3')).toEqual([
      { word: 'row', name: '5' },
      { word: 'column', name: '3' },
    ]);
    expect(placeNames('Move the pear and the pumpkin from places 2 and 3 into the gap')).toEqual([
      { word: 'place', name: '2' },
      { word: 'place', name: '3' },
    ]);
    expect(placeNames('Leap from burrow 4 over 2 into 1')).toEqual([{ word: 'burrow', name: '4' }]);
    // The hint's toast keeps clear of all three burrows of a leap, the two that have no word of their own too.
    expect(hintPlaceNames('Leap from burrow 4 over 2 into 1')).toEqual([
      { word: 'burrow', name: '4' },
      { word: 'burrow', name: '2' },
      { word: 'burrow', name: '1' },
    ]);
    expect(hintPlaceNames('Turn the crystal on row 5, column 3')).toEqual(placeNames('Turn the crystal on row 5, column 3'));
    expect(hintPlaceNames('The crowned orange frog on pad 5 leaps left over the flowered green frog')).toEqual([{ word: 'pad', name: '5' }]);
    expect(hintPlaceNames('Pour the 5 L jug into the 3 L jug')).toEqual([]);
    expect(placeNames('Seat an owl on D1')).toEqual([
      { word: 'column', name: 'D' },
      { word: 'row', name: '1' },
    ]);
    expect(placeNames('Twenty-five stumps: columns A to E from the left, rows 1 to 5 from the front.')).toEqual([
      { word: 'row', name: '1' },
      { word: 'row', name: '5' },
      { word: 'column', name: 'A' },
      { word: 'column', name: 'E' },
    ]);
    expect(placeNames('Pads 1 to 7: green, green, empty.')).toEqual([
      { word: 'pad', name: '1' },
      { word: 'pad', name: '7' },
    ]);
  });

  it('lets alone what names no place by number', () => {
    for (const line of [
      'Move the smallest disc from the left pillar to the middle pillar',
      'Tap the back middle lily pad',
      'Take 2 acorns from the top row',
      'Jar 1: a blue bubble, a pink heart.'.replace('Jar 1', 'The first jar'),
      'Light all five lanterns on the gate.',
      'Lit: 1 of 4 flowers. The beam leaves the pond at the back. 10 turns left.',
      'Flip the top 2 pancakes',
    ]) {
      expect(placeNames(line), line).toEqual([]);
    }
  });
});
