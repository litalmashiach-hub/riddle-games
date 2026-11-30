import { solve, type RiddleRules } from '@riddle/engine';
import fireflyJars from '@riddle/level-16-firefly-jars';
import { CAPACITY, PATIENCE, canMove, jarWords, type Color, type Move, type State } from '@riddle/level-16-firefly-jars/rules';
import fireflyRainbow, { PATIENCE as RAINBOW_PATIENCE } from '@riddle/level-25-firefly-rainbow';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 16, Firefly Jars, and level 25, Firefly Rainbow, which is the same scene and rules with
 * a fifth kind and a seventh jar (see movesList.test.ts for level 1). The line after each move says every jar from
 * the top down and the moves left; a button names the firefly that flies and the two jars. These tests hold the
 * words by hand, read every line and button back with a listener written here, apart from the game, that knows
 * only the rules card, and win each level as that listener would: from the words alone.
 */

const r = fireflyJars.rules as RiddleRules<State, Move>;
const r25 = fireflyRainbow.rules as RiddleRules<State, Move>;
const labels = (s: State, rr: RiddleRules<State, Move> = r) => moveChoices(rr, s).map((c) => c.label);
const BAR_WORDS = /^(Undo|Redo|Restart|Hint)\b/;

// ---- A listener: what a player can know from the words alone, and the rules card. ----

/** The kinds as the rules card names them; the purple triangles are level 25's fifth kind. */
const KIND: Record<string, Color> = { 'gold star': 'gold', 'pink heart': 'pink', 'green diamond': 'mint', 'blue bubble': 'sky', 'purple triangle': 'violet' };
const KINDS = '(gold star|pink heart|green diamond|blue bubble|purple triangle)';
const COUNT: Record<string, number> = { a: 1, '2': 2, '3': 3, '4': 4 };

interface Heard {
  /** Each jar, bottom first, as the game keeps them. */
  jars: Color[][];
  left: number;
}

/** Reads a state line back into the jars. Fails the test on any part that doesn't read as expected. */
function hear(line: string): Heard {
  const m = line.match(/^Top first\. (.*?)(?: (\d+) moves? left\.)?$/);
  expect(m, line).not.toBeNull();
  const left = m![2] == null ? 0 : Number(m![2]);
  if (m![2] != null) expect(line.endsWith(left === 1 ? ' 1 move left.' : ' moves left.'), line).toBe(true);
  const parts = m![1].match(/Jar \d+: [^.]+\./g)!;
  expect(parts.join(' '), line).toBe(m![1]);
  const jars = parts.map((p, i) => {
    const j = p.match(/^Jar (\d+): (.+)\.$/)!;
    expect(Number(j[1]), p).toBe(i + 1);
    if (j[2] === 'empty') return [];
    const topDown: Color[] = [];
    let last: Color | undefined;
    for (const run of j[2].split(', ')) {
      const k = run.match(new RegExp(`^(a|2|3|4) ${KINDS}(s?)$`));
      expect(k, run).not.toBeNull();
      const n = COUNT[k![1]];
      expect(k![3] === 's', run).toBe(n > 1);
      const c = KIND[k![2]];
      // A run of one kind is said once: two runs side by side are never the same kind.
      expect(c, `${p}: two runs of one kind`).not.toBe(last);
      last = c;
      for (let x = 0; x < n; x++) topDown.push(c);
    }
    expect(topDown.length, p).toBeLessThanOrEqual(CAPACITY);
    return topDown.reverse();
  });
  return { jars, left };
}

/** Reads a button's name back into the move it names, and the kind it says flies. */
function hearButton(label: string): { from: number; to: number; kind: Color; empty: boolean } {
  const m = label.match(new RegExp(`^Move the ${KINDS} from jar (\\d+) (to empty|onto) jar (\\d+)$`));
  expect(m, label).not.toBeNull();
  return { kind: KIND[m![1]], from: Number(m![2]) - 1, to: Number(m![4]) - 1, empty: m![3] === 'to empty' };
}

/** The rules card, as the listener plays it: the top firefly flies to an empty jar or onto its own kind; a jar holds four. */
function listenMove(h: Heard, from: number, to: number): Heard | null {
  const a = h.jars[from];
  const b = h.jars[to];
  if (from === to || !a?.length || !b || b.length >= CAPACITY) return null;
  if (b.length && b[b.length - 1] !== a[a.length - 1]) return null;
  const jars = h.jars.map((j) => j.slice());
  jars[to].push(jars[from].pop()!);
  return { jars, left: h.left - 1 };
}
const sorted = (h: Heard) => h.jars.every((j) => j.length === 0 || (j.length === CAPACITY && j.every((c) => c === j[0])));
const jarsKey = (jars: Color[][]) => jars.map((j) => j.join('')).sort().join('|');

/** Every position the level can reach while playing, with the fewest moves that reach it, and the ends one move past. */
function positions(r: RiddleRules<State, Move>): { playing: State[]; ended: State[] } {
  const seen = new Set<string>();
  const playing: State[] = [];
  const ended: State[] = [];
  let frontier = [r.initialState];
  seen.add(r.key(r.initialState));
  while (frontier.length) {
    const next: State[] = [];
    for (const s of frontier) {
      if (r.status(s).kind !== 'playing') {
        ended.push(s);
        continue;
      }
      playing.push(s);
      for (const m of r.legalMoves(s)) {
        const t = r.apply(s, m);
        if (seen.has(r.key(t))) continue;
        seen.add(r.key(t));
        next.push(t);
      }
    }
    frontier = next;
  }
  return { playing, ended };
}

describe('the moves list (level 16)', () => {
  it('says every jar from the top down, and the moves left, in words written out by hand', () => {
    expect(r.describeState!(r.initialState)).toBe(
      'Top first. Jar 1: a blue bubble, a pink heart, a green diamond, a pink heart. Jar 2: a pink heart, a blue bubble, a gold star, a green diamond. ' +
        'Jar 3: a gold star, a blue bubble, a green diamond, a gold star. Jar 4: a gold star, a pink heart, a blue bubble, a green diamond. ' +
        'Jar 5: empty. Jar 6: empty. 30 moves left.',
    );
    // The two empty jars are alike: a move into either leads to the same sort, so it is one button, into jar 5.
    expect(labels(r.initialState)).toEqual([
      'Move the blue bubble from jar 1 to empty jar 5',
      'Move the pink heart from jar 2 to empty jar 5',
      'Move the gold star from jar 3 to empty jar 5',
      'Move the gold star from jar 4 to empty jar 5',
    ]);
    // A run of one kind is said once, with its count; the last move left is said as one.
    const s: State = { jars: [['gold', 'pink', 'pink'], ['sky', 'sky', 'sky', 'sky'], [], ['mint'], [], []], moves: PATIENCE - 1 };
    expect(r.describeState!(s)).toBe('Top first. Jar 1: 2 pink hearts, a gold star. Jar 2: 4 blue bubbles. Jar 3: empty. Jar 4: a green diamond. Jar 5: empty. Jar 6: empty. 1 move left.');
    expect(labels(s)).toEqual(['Move the pink heart from jar 1 to empty jar 3', 'Move the blue bubble from jar 2 to empty jar 3']);
  });

  it('wins by its buttons\' names in 16 moves, and says the jars after each', () => {
    const names = [
      'Move the blue bubble from jar 1 to empty jar 5',
      'Move the pink heart from jar 1 to empty jar 6',
      'Move the pink heart from jar 2 onto jar 6',
      'Move the blue bubble from jar 2 onto jar 5',
      'Move the gold star from jar 3 onto jar 2',
      'Move the blue bubble from jar 3 onto jar 5',
      'Move the green diamond from jar 3 onto jar 1',
      'Move the gold star from jar 2 onto jar 3',
      'Move the gold star from jar 2 onto jar 3',
      'Move the green diamond from jar 1 onto jar 2',
      'Move the green diamond from jar 1 onto jar 2',
      'Move the pink heart from jar 1 onto jar 6',
      'Move the gold star from jar 4 onto jar 3',
      'Move the pink heart from jar 4 onto jar 6',
      'Move the blue bubble from jar 4 onto jar 5',
      'Move the green diamond from jar 4 onto jar 2',
    ];
    let s = r.initialState;
    const said = names.map((name, i) => {
      const pick = moveChoices(r, s).find((c) => c.label === name);
      expect(pick, `a button "${name}"; there are: ${labels(s).join(' | ')}`).toBeDefined();
      s = r.apply(s, pick!.move);
      return spokenState(r, s, r.status(s), i + 1, 'moves');
    });
    expect(said[0]).toBe(
      'Top first. Jar 1: a pink heart, a green diamond, a pink heart. Jar 2: a pink heart, a blue bubble, a gold star, a green diamond. ' +
        'Jar 3: a gold star, a blue bubble, a green diamond, a gold star. Jar 4: a gold star, a pink heart, a blue bubble, a green diamond. ' +
        'Jar 5: a blue bubble. Jar 6: empty. 29 moves left.',
    );
    expect(said[14]).toBe('Top first. Jar 1: empty. Jar 2: 3 green diamonds. Jar 3: 4 gold stars. Jar 4: a green diamond. Jar 5: 4 blue bubbles. Jar 6: 4 pink hearts. 15 moves left.');
    expect(said[15]).toBe('Solved in 16 moves!');
    expect(r.status(s).kind).toBe('won');
  });

  it('a loss says only where the fireflies were left, never the loss card\'s reason', () => {
    // Back and forth between jars 5 and 1 until patience runs out.
    let s = r.initialState;
    for (let i = 0; i < PATIENCE; i++) s = r.apply(s, i % 2 ? { from: 4, to: 0 } : { from: 0, to: 4 });
    const st = r.status(s);
    expect(st.kind).toBe('lost');
    const said = spokenState(r, s, st, PATIENCE, 'moves');
    expect(said).toBe(r.describeState!(s));
    expect(said).toMatch(/^Top first\. .*Jar 6: empty\.$/);
    expect(said).not.toContain('left');
    expect(said).not.toContain(st.kind === 'lost' ? st.reason : '?');
  });
});

describe('the moves list (level 25)', () => {
  it('says all seven jars from the top down, and the moves left, in level 16\'s words', () => {
    expect(r25.describeState!(r25.initialState)).toBe(
      'Top first. Jar 1: a pink heart, a gold star, a purple triangle, a blue bubble. Jar 2: a blue bubble, a pink heart, a green diamond, a purple triangle. ' +
        'Jar 3: a purple triangle, a green diamond, a gold star, a green diamond. Jar 4: a green diamond, a pink heart, a blue bubble, a purple triangle. ' +
        'Jar 5: a blue bubble, a gold star, a pink heart, a gold star. Jar 6: empty. Jar 7: empty. 36 moves left.',
    );
    // The two empty jars are alike: a move into either is one button, into jar 6.
    expect(labels(r25.initialState, r25)).toEqual([
      'Move the pink heart from jar 1 to empty jar 6',
      'Move the blue bubble from jar 2 to empty jar 6',
      'Move the purple triangle from jar 3 to empty jar 6',
      'Move the green diamond from jar 4 to empty jar 6',
      'Move the blue bubble from jar 5 to empty jar 6',
    ]);
    // The words are level 16's, counted down from level 25's own patience.
    const words = jarWords(RAINBOW_PATIENCE);
    expect(r25.describeState!(r25.initialState)).toBe(words.describeState!(r25.initialState));
    const s: State = { jars: [['violet', 'violet'], [], ['gold'], [], [], [], []], moves: RAINBOW_PATIENCE - 1 };
    expect(r25.describeState!(s)).toMatch(/^Top first\. Jar 1: 2 purple triangles\. Jar 2: empty\. Jar 3: a gold star\. .* 1 move left\.$/);
  });

  it('wins by its buttons\' names in 20 moves, and says the jars after each', () => {
    const names = [
      'Move the pink heart from jar 1 to empty jar 6',
      'Move the blue bubble from jar 2 to empty jar 7',
      'Move the pink heart from jar 2 onto jar 6',
      'Move the green diamond from jar 4 onto jar 2',
      'Move the pink heart from jar 4 onto jar 6',
      'Move the blue bubble from jar 4 onto jar 7',
      'Move the purple triangle from jar 3 onto jar 4',
      'Move the green diamond from jar 3 onto jar 2',
      'Move the blue bubble from jar 5 onto jar 7',
      'Move the gold star from jar 5 onto jar 1',
      'Move the pink heart from jar 5 onto jar 6',
      'Move the gold star from jar 1 onto jar 5',
      'Move the gold star from jar 1 onto jar 5',
      'Move the purple triangle from jar 1 onto jar 4',
      'Move the blue bubble from jar 1 onto jar 7',
      'Move the gold star from jar 3 onto jar 5',
      'Move the green diamond from jar 2 onto jar 3',
      'Move the green diamond from jar 2 onto jar 3',
      'Move the green diamond from jar 2 onto jar 3',
      'Move the purple triangle from jar 2 onto jar 4',
    ];
    let s = r25.initialState;
    const said = names.map((name, i) => {
      const pick = moveChoices(r25, s).find((c) => c.label === name);
      expect(pick, `a button "${name}"; there are: ${labels(s, r25).join(' | ')}`).toBeDefined();
      s = r25.apply(s, pick!.move);
      return spokenState(r25, s, r25.status(s), i + 1, 'moves');
    });
    expect(said[0]).toBe(
      'Top first. Jar 1: a gold star, a purple triangle, a blue bubble. Jar 2: a blue bubble, a pink heart, a green diamond, a purple triangle. ' +
        'Jar 3: a purple triangle, a green diamond, a gold star, a green diamond. Jar 4: a green diamond, a pink heart, a blue bubble, a purple triangle. ' +
        'Jar 5: a blue bubble, a gold star, a pink heart, a gold star. Jar 6: a pink heart. Jar 7: empty. 35 moves left.',
    );
    expect(said[18]).toBe(
      'Top first. Jar 1: empty. Jar 2: a purple triangle. Jar 3: 4 green diamonds. Jar 4: 3 purple triangles. Jar 5: 4 gold stars. Jar 6: 4 pink hearts. Jar 7: 4 blue bubbles. 17 moves left.',
    );
    expect(said[19]).toBe('Solved in 20 moves!');
    expect(r25.status(s).kind).toBe('won');
  });

  it('a loss says only where the fireflies were left, never the loss card\'s reason', () => {
    let s = r25.initialState;
    for (let i = 0; i < RAINBOW_PATIENCE; i++) s = r25.apply(s, i % 2 ? { from: 5, to: 0 } : { from: 0, to: 5 });
    const st = r25.status(s);
    expect(st.kind).toBe('lost');
    const said = spokenState(r25, s, st, RAINBOW_PATIENCE, 'moves');
    expect(said).toBe(r25.describeState!(s));
    expect(said).toMatch(/^Top first\. .*Jar 7: empty\.$/);
    expect(said).not.toContain('left');
    expect(said).not.toContain(st.kind === 'lost' ? st.reason : '?');
  });
});

const LEVELS: [number, RiddleRules<State, Move>, number, number][] = [
  [16, r, PATIENCE, fireflyJars.bestMoves],
  [25, r25, RAINBOW_PATIENCE, fireflyRainbow.bestMoves],
];

for (const [n, r, PATIENCE, best] of LEVELS)
  describe(`the moves list, in every position (level ${n})`, () => {
    const { playing, ended } = positions(r);

    it('in every position, the line and every button are true to the jars, and the buttons are the moves a tap can make', () => {
      expect(playing.length).toBeGreaterThan(1000);
      const faults: string[] = [];
      for (const s of playing) {
        const line = spokenState(r, s, r.status(s), 1, 'moves');
        const h = hear(line);
        // The jars as heard are the jars as they are, and the count is the patience left.
        if (JSON.stringify(h.jars) !== JSON.stringify(s.jars)) faults.push(`jars at ${r.key(s)}`);
        if (h.left !== PATIENCE - s.moves) faults.push(`count at ${r.key(s)}`);
        if (line.split(' ').length > 90) faults.push(`long line at ${r.key(s)}`);
        const choices = moveChoices(r, s);
        const names = choices.map((c) => c.label);
        if (new Set(names).size !== names.length) faults.push(`two buttons of one name at ${r.key(s)}`);
        const reached = new Set<string>();
        for (const c of choices) {
          if (BAR_WORDS.test(c.label) || c.label === r.describeMove(c.move, s)) faults.push(`button ${c.label}`);
          // The listener reads which move it is, and foresees what it does by the rules card alone.
          const b = hearButton(c.label);
          if (b.from !== c.move.from || b.to !== c.move.to) faults.push(`button ${c.label} is ${JSON.stringify(c.move)}`);
          if (b.kind !== h.jars[b.from][h.jars[b.from].length - 1]) faults.push(`button ${c.label}: kind`);
          if (b.empty !== (h.jars[b.to].length === 0)) faults.push(`button ${c.label}: empty`);
          const foreseen = listenMove(h, b.from, b.to);
          const t = r.apply(s, c.move);
          if (!foreseen) faults.push(`button ${c.label} breaks the rules card`);
          else {
            if (JSON.stringify(foreseen.jars) !== JSON.stringify(t.jars)) faults.push(`button ${c.label} at ${r.key(s)}`);
            const st = r.status(t).kind;
            if (sorted(foreseen) !== (st === 'won') || (st === 'lost') !== (!sorted(foreseen) && foreseen.left <= 0)) faults.push(`end of ${c.label}`);
          }
          reached.add(r.key(t));
        }
        // Every move a tap in the scene can make (canMove, as the scene checks a tap) is on the list, or a button
        // leads to the same sort: the empty jars are alike. The one tap left out flies a lone firefly into an
        // empty jar, which leaves the sort as it was and only spends a move.
        for (let from = 0; from < s.jars.length; from++)
          for (let to = 0; to < s.jars.length; to++) {
            if (!canMove(s, { from, to })) continue;
            const t = r.apply(s, { from, to });
            const idle = s.jars[from].length === 1 && s.jars[to].length === 0;
            if (idle) {
              if (jarsKey(t.jars) !== jarsKey(s.jars)) faults.push(`idle move ${from}->${to} changes the sort`);
            } else if (!reached.has(r.key(t))) faults.push(`tap ${from + 1}->${to + 1} has no button at ${r.key(s)}`);
          }
      }
      expect(faults).toEqual([]);
    }, 60_000);

    it('every end is said: a win by the count, a loss by where the fireflies were left', () => {
      expect(ended.some((s) => r.status(s).kind === 'won')).toBe(true);
      for (const s of ended) {
        const st = r.status(s);
        const said = spokenState(r, s, st, 9, 'moves');
        if (st.kind === 'won') expect(said).toBe('Solved in 9 moves!');
        else expect(hear(said).jars).toEqual(s.jars);
      }
    });

    it('a listener wins it from the words alone, in the fewest moves', () => {
      // The listener plans on the jars it heard at the start, by the rules card, and presses buttons by their names.
      const start = hear(r.describeState!(r.initialState));
      type Plan = { at: Heard; path: [number, number][] };
      const seen = new Set([jarsKey(start.jars)]);
      let frontier: Plan[] = [{ at: start, path: [] }];
      let plan: Plan | undefined;
      while (frontier.length && !plan) {
        const next: Plan[] = [];
        for (const p of frontier) {
          for (let from = 0; from < p.at.jars.length && !plan; from++)
            for (let to = 0; to < p.at.jars.length && !plan; to++) {
              const at = listenMove(p.at, from, to);
              if (!at) continue;
              const q = { at, path: [...p.path, [from, to] as [number, number]] };
              if (sorted(at)) plan = q;
              const k = jarsKey(at.jars);
              if (seen.has(k)) continue;
              seen.add(k);
              next.push(q);
            }
        }
        frontier = next;
      }
      expect(plan, 'a plan from the words').toBeDefined();
      expect(plan!.path.length).toBe(best);

      // The listener's plan names jars by the words; after each move it hears the line again and goes on from it.
      let s = r.initialState;
      let h = start;
      for (const [i, [from, to]] of plan!.path.entries()) {
        const want = listenMove(h, from, to)!;
        const pick = moveChoices(r, s).find((c) => {
          const b = hearButton(c.label);
          const got = listenMove(h, b.from, b.to);
          return got && jarsKey(got.jars) === jarsKey(want.jars);
        });
        expect(pick, `a button for jar ${from + 1} to jar ${to + 1}`).toBeDefined();
        s = r.apply(s, pick!.move);
        const said = spokenState(r, s, r.status(s), i + 1, 'moves');
        if (i < plan!.path.length - 1) {
          h = hear(said);
          expect(jarsKey(h.jars)).toBe(jarsKey(want.jars));
        } else expect(said).toBe(`Solved in ${i + 1} moves!`);
      }
      expect(r.status(s).kind).toBe('won');
    }, 60_000);

    it('the solver\'s winning moves are all on the list', () => {
      let s = r.initialState;
      for (const m of solve(r)!.moves) {
        const to = r.key(r.apply(s, m));
        const pick = moveChoices(r, s).find((c) => r.key(r.apply(s, c.move)) === to);
        expect(pick).toBeDefined();
        s = r.apply(s, pick!.move);
      }
      expect(r.status(s).kind).toBe('won');
    }, 60_000);
  });
