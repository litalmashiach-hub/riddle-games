import { solve, type RiddleRules } from '@riddle/engine';
import cricketSwap from '@riddle/level-21-cricket-swap';
import { type Move, type State } from '@riddle/level-21-cricket-swap/rules';
import cricketCrossing from '@riddle/level-29-cricket-crossing';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 21, Cricket Swap, and level 29, Cricket Crossing, which plays the same leap on a longer
 * patch (see movesList.test.ts for level 1). The line after each leap says where every cricket sits, team by team;
 * a button names the cricket and the two toadstools; the map says the patch once: its rows, the jar, each team's
 * home and where a leap from each toadstool lands. These tests hold the words by hand, read every line, button and
 * map line back with a listener written here, apart from the game, that knows toadstools only by the names it
 * heard, and win both levels as that listener would: from the words alone.
 */

const TEAM: Record<string, 'A' | 'B'> = { 'striped amber': 'A', 'spotted blue': 'B' };
const BAR_WORDS = /^(Undo|Redo|Restart|Hint)\b/;

// ---- A listener: what a player can know from the words alone. Toadstools are names to it, nothing more. ----

interface Patch {
  toadstools: string[];
  jar: string[];
  home: Record<'A' | 'B', string[]>;
  leaps: Map<string, string[]>;
}

/** "a", "a and b", "a, b and c" back into parts. */
const parts = (words: string, last: string) => {
  const m = words.match(new RegExp(`^(.*) ${last} ([^,]+)$`));
  return m ? [...m[1].split(', '), m[2]] : [words];
};

/** Reads the map. Fails the test on any line that doesn't read as expected. */
function hearMap(lines: string[]): Patch {
  const p: Patch = { toadstools: [], jar: [], home: { A: [], B: [] }, leaps: new Map() };
  const first = lines[0].match(/^The patch has (\d) rows of 3 toadstools: the (.+) rows, each with a left, middle and right toadstool\.$/);
  expect(first, lines[0]).not.toBeNull();
  const rows = parts(first![2], 'and');
  expect(rows.length).toBe(Number(first![1]));
  for (const line of lines.slice(1)) {
    let m = line.match(/^The (.+) toadstool holds the firefly jar: nobody can land there\.$/);
    if (m) {
      p.jar.push(m[1]);
      continue;
    }
    m = line.match(/^Home for the (striped amber|spotted blue) crickets: (.+)\.$/);
    if (m) {
      p.home[TEAM[m[1]]] = parts(m[2], 'and');
      continue;
    }
    m = line.match(/^From (.+), a leap lands on (.+)\.$/);
    expect(m, line).not.toBeNull();
    p.toadstools.push(m![1]);
    p.leaps.set(m![1], parts(m![2], 'or'));
  }
  expect(p.toadstools.length + p.jar.length).toBe(rows.length * 3);
  // A leap is an L both ways: what lands from a on b lands from b on a.
  for (const [a, to] of p.leaps) for (const b of to) expect(p.leaps.get(b), `${a} to ${b}`).toContain(a);
  return p;
}

/** A plain check, not expect: the listener reads every one of level 29's 18,480 positions, and must be quick. */
function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`can't read: ${what}`);
}

/** Who sits where, as heard: toadstool name to team. */
type Heard = Map<string, 'A' | 'B'>;

function hear(line: string, patch: Patch): Heard {
  const m = line.match(/^Striped amber crickets: (.+)\. Spotted blue crickets: (.+)\.$/);
  check(m, line);
  const h: Heard = new Map();
  for (const [team, words] of [['A', m![1]], ['B', m![2]]] as const)
    for (const t of parts(words, 'and')) {
      check(patch.toadstools.includes(t), `${t} in "${line}"`);
      check(!h.has(t), `${t} twice`);
      h.set(t, team);
    }
  return h;
}

function hearButton(label: string): { team: 'A' | 'B'; from: string; to: string } {
  // Level 21: "from the back left toadstool to the middle right one"; level 29, bare: "from back left to mid-back right".
  const m =
    label.match(/^Leap the (striped amber|spotted blue) cricket from the (.+) toadstool to the (.+) one$/) ??
    label.match(/^Leap the (striped amber|spotted blue) cricket from (?!the )(.+) to (.+)$/);
  check(m, label);
  return { team: TEAM[m![1]], from: m![2], to: m![3] };
}

/** The rules card, as the listener plays it: a cricket leaps in an L, onto an empty toadstool. */
function listenLeap(h: Heard, patch: Patch, from: string, to: string): Heard | null {
  if (!h.has(from) || h.has(to) || !patch.leaps.get(from)?.includes(to)) return null;
  const next = new Map(h);
  next.set(to, next.get(from)!);
  next.delete(from);
  return next;
}
const home = (h: Heard, patch: Patch) => (['A', 'B'] as const).every((t) => patch.home[t].every((x) => h.get(x) === t));
const heardKey = (h: Heard) => [...h].map(([k, v]) => `${k}=${v}`).sort().join('|');

/** Every position a level can reach. */
function positions(r: RiddleRules<State, Move>): State[] {
  const seen = new Map<string, State>([[r.key(r.initialState), r.initialState]]);
  let frontier = [r.initialState];
  while (frontier.length) {
    const next: State[] = [];
    for (const s of frontier)
      for (const m of r.legalMoves(s)) {
        const t = r.apply(s, m);
        if (seen.has(r.key(t))) continue;
        seen.set(r.key(t), t);
        next.push(t);
      }
    frontier = next;
  }
  return [...seen.values()];
}

const r21 = cricketSwap.rules as RiddleRules<State, Move>;
const r29 = cricketCrossing.rules as RiddleRules<State, Move>;
const labels = (r: RiddleRules<State, Move>, s: State) => moveChoices(r, s).map((c) => c.label);

describe('the moves list (levels 21 and 29)', () => {
  it('level 21 says the crickets, the buttons and the map in words written out by hand', () => {
    expect(r21.describeState!(r21.initialState)).toBe('Striped amber crickets: back left and back right. Spotted blue crickets: front left and front right.');
    expect(labels(r21, r21.initialState)).toEqual([
      'Leap the striped amber cricket from the back left toadstool to the middle right one',
      'Leap the striped amber cricket from the back left toadstool to the front middle one',
      'Leap the striped amber cricket from the back right toadstool to the middle left one',
      'Leap the striped amber cricket from the back right toadstool to the front middle one',
      'Leap the spotted blue cricket from the front left toadstool to the back middle one',
      'Leap the spotted blue cricket from the front left toadstool to the middle right one',
      'Leap the spotted blue cricket from the front right toadstool to the back middle one',
      'Leap the spotted blue cricket from the front right toadstool to the middle left one',
    ]);
    // Worked out by hand from the L: two toadstools straight and one to the side, never onto the jar.
    expect(r21.describeMap!(r21.initialState)).toEqual([
      'The patch has 3 rows of 3 toadstools: the back, middle and front rows, each with a left, middle and right toadstool.',
      'The middle toadstool holds the firefly jar: nobody can land there.',
      'Home for the spotted blue crickets: back left and back right.',
      'Home for the striped amber crickets: front left and front right.',
      'From back left, a leap lands on middle right or front middle.',
      'From back middle, a leap lands on front left or front right.',
      'From back right, a leap lands on middle left or front middle.',
      'From middle left, a leap lands on back right or front right.',
      'From middle right, a leap lands on back left or front left.',
      'From front left, a leap lands on back middle or middle right.',
      'From front middle, a leap lands on back left or back right.',
      'From front right, a leap lands on back middle or middle left.',
    ]);
    // The map is the patch, so it is the same whoever sits where.
    const s = r21.apply(r21.initialState, { from: 0, to: 5 });
    expect(r21.describeMap!(s)).toEqual(r21.describeMap!(r21.initialState));
    expect(r21.describeState!(s)).toBe('Striped amber crickets: back right and middle right. Spotted blue crickets: front left and front right.');
  });

  it('level 29 says the same on its longer patch, with no jar', () => {
    expect(r29.describeState!(r29.initialState)).toBe(
      'Striped amber crickets: back left, back middle and back right. Spotted blue crickets: front left, front middle and front right.',
    );
    expect(r29.describeMap!(r29.initialState)).toEqual([
      'The patch has 4 rows of 3 toadstools: the back, mid-back, mid-front and front rows, each with a left, middle and right toadstool.',
      'Home for the spotted blue crickets: back left, back middle and back right.',
      'Home for the striped amber crickets: front left, front middle and front right.',
      'From back left, a leap lands on mid-back right or mid-front middle.',
      'From back middle, a leap lands on mid-front left or mid-front right.',
      'From back right, a leap lands on mid-back left or mid-front middle.',
      'From mid-back left, a leap lands on back right, mid-front right or front middle.',
      'From mid-back middle, a leap lands on front left or front right.',
      'From mid-back right, a leap lands on back left, mid-front left or front middle.',
      'From mid-front left, a leap lands on back middle, mid-back right or front right.',
      'From mid-front middle, a leap lands on back left or back right.',
      'From mid-front right, a leap lands on back middle, mid-back left or front left.',
      'From front left, a leap lands on mid-back middle or mid-front right.',
      'From front middle, a leap lands on mid-back left or mid-back right.',
      'From front right, a leap lands on mid-back middle or mid-front left.',
    ]);
    expect(labels(r29, r29.initialState)).toHaveLength(12);
  });

  for (const [n, r, level] of [
    [21, r21, cricketSwap],
    [29, r29, cricketCrossing],
  ] as const) {
    it(`level ${n}: in every position, the line and every button are true to the patch, and the buttons are every leap a tap can make`, () => {
      const patch = hearMap(r.describeMap!(r.initialState));
      const all = positions(r);
      // Two of eight toadstools for each team on level 21, on its one ring; three of twelve each on level 29.
      expect(all.length).toBe(n === 21 ? 280 : 18_480);
      const faults: string[] = [];
      for (const s of all) {
        const st = r.status(s);
        const line = spokenState(r, s, st, 3, 'leaps');
        if (st.kind === 'won') {
          if (line !== 'Solved in 3 leaps!') faults.push(`win line at ${s.board}`);
          continue;
        }
        const h = hear(line, patch);
        const choices = moveChoices(r, s);
        const names = choices.map((c) => c.label);
        if (new Set(names).size !== names.length) faults.push(`two buttons of one name at ${s.board}`);
        if (choices.length !== r.legalMoves(s).length) faults.push(`a leap with no button at ${s.board}`);
        // Every leap the listener can foresee from the map and the line is a button, and no other.
        const foreseen = new Set<string>();
        for (const [from] of h) for (const to of patch.leaps.get(from)!) if (listenLeap(h, patch, from, to)) foreseen.add(`${from}>${to}`);
        const pressed = new Set<string>();
        for (const c of choices) {
          if (BAR_WORDS.test(c.label)) faults.push(`button ${c.label}`);
          const b = hearButton(c.label);
          pressed.add(`${b.from}>${b.to}`);
          if (h.get(b.from) !== b.team) faults.push(`button ${c.label}: team at ${s.board}`);
          const want = listenLeap(h, patch, b.from, b.to);
          const t = r.apply(s, c.move);
          const ts = r.status(t);
          if (!want) faults.push(`button ${c.label} breaks the rules card at ${s.board}`);
          else if (ts.kind === 'won') {
            if (!home(want, patch)) faults.push(`a win the listener didn't foresee at ${s.board}`);
          } else {
            if (heardKey(hear(r.describeState!(t), patch)) !== heardKey(want)) faults.push(`button ${c.label} at ${s.board}`);
            if (home(want, patch)) faults.push(`a foreseen win that isn't one at ${s.board}`);
          }
        }
        if ([...foreseen].sort().join() !== [...pressed].sort().join()) faults.push(`buttons at ${s.board}`);
      }
      expect(faults).toEqual([]);
    }, 60_000);

    it(`level ${n}: a listener wins it from the words alone, in the fewest leaps`, () => {
      const patch = hearMap(r.describeMap!(r.initialState));
      const start = hear(r.describeState!(r.initialState), patch);
      type Plan = { at: Heard; path: [string, string][] };
      const seen = new Set([heardKey(start)]);
      let frontier: Plan[] = [{ at: start, path: [] }];
      let plan: Plan | undefined;
      while (frontier.length && !plan) {
        const next: Plan[] = [];
        for (const p of frontier)
          for (const [from] of p.at)
            for (const to of patch.leaps.get(from)!) {
              const at = listenLeap(p.at, patch, from, to);
              if (!at || plan) continue;
              const q = { at, path: [...p.path, [from, to] as [string, string]] };
              if (home(at, patch)) plan = q;
              if (seen.has(heardKey(at))) continue;
              seen.add(heardKey(at));
              next.push(q);
            }
        frontier = next;
      }
      expect(plan, 'a plan from the words').toBeDefined();
      expect(plan!.path.length).toBe(level.bestMoves);

      let s = r.initialState;
      let h = start;
      for (const [i, [from, to]] of plan!.path.entries()) {
        const pick = moveChoices(r, s).find((c) => {
          const b = hearButton(c.label);
          return b.from === from && b.to === to;
        });
        expect(pick, `a button from ${from} to ${to}`).toBeDefined();
        s = r.apply(s, pick!.move);
        const said = spokenState(r, s, r.status(s), i + 1, 'leaps');
        const want = listenLeap(h, patch, from, to)!;
        if (i < plan!.path.length - 1) {
          h = hear(said, patch);
          expect(heardKey(h)).toBe(heardKey(want));
        } else expect(said).toBe(`Solved in ${i + 1} leaps!`);
      }
      expect(r.status(s).kind).toBe('won');
    });

    it(`level ${n}: the solver's winning leaps are all on the list`, () => {
      let s = r.initialState;
      for (const m of solve(r)!.moves) {
        const pick = moveChoices(r, s).find((c) => c.move.from === m.from && c.move.to === m.to);
        expect(pick).toBeDefined();
        s = r.apply(s, pick!.move);
      }
      expect(r.status(s).kind).toBe('won');
    });
  }
});
