import { solve, type RiddleLevel } from '@riddle/engine';
import { ENDLESS_TAGLINE, ENDLESS_TITLE } from './card';
import twoJugs, { makeRules, makeScene, type JugSpec, type Move, type State } from '@riddle/level-03-two-jugs';

/**
 * Endless Jugs: two-jug measuring riddles made in code, played in level 3's scene. See docs/endless-jugs.md.
 *
 * A riddle is two jug sizes and a number of litres to measure. The generator draws them from a seeded random
 * stream, and keeps a draw only when the engine's own breadth-first search wins it, from two empty jugs, in a
 * number of moves inside the band asked for. That number is the riddle's par: the three-star target.
 * Nothing here is saved or sent: a run lives in memory, and a new visit starts a new run.
 */

export interface JugRiddle {
  /** Litres the smaller jug holds. */
  small: number;
  /** Litres the bigger jug holds. */
  big: number;
  /** Litres to measure in one jug. */
  goal: number;
  /** The fewest moves that win it, found by the solver. */
  par: number;
}

/** The smallest and largest jug, in litres. */
export const MIN_SIZE = 2;
export const MAX_SIZE = 15;
/** Fewer moves than this is no riddle: fill one jug, or fill one and pour once. */
export const MIN_PAR = 3;
/** More than this is a chore: every move takes close to three seconds to play out. */
export const MAX_PAR = 10;

export const riddleKey = (r: Pick<JugRiddle, 'small' | 'big' | 'goal'>) => `${r.small}-${r.big}-${r.goal}`;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** A small seeded random stream (mulberry32): the same seed gives the same numbers on every device. */
export function seededStream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const specOf = (r: Pick<JugRiddle, 'small' | 'big' | 'goal'>): JugSpec => ({ capacity: { small: r.small, big: r.big }, goal: r.goal });

/**
 * Checks one draw. Returns the riddle with its par, or null when it is not one to show:
 * - the sizes are out of range, equal, or share a factor (4 and 6 litres are 2 and 3 litres with every number doubled);
 * - it is level 3 itself (3 and 5 litres, measure 4);
 * - the search finds no win, or one of fewer than MIN_PAR or more than MAX_PAR moves.
 */
export function checkRiddle(small: number, big: number, goal: number): JugRiddle | null {
  if (!(Number.isInteger(small) && Number.isInteger(big) && Number.isInteger(goal))) return null;
  if (small < MIN_SIZE || big > MAX_SIZE || small >= big || goal < 1 || goal > big) return null;
  if (gcd(small, big) !== 1) return null;
  if (small === 3 && big === 5 && goal === 4) return null;
  const won = solve(makeRules(specOf({ small, big, goal })));
  if (!won) return null;
  const par = won.moves.length;
  if (par < MIN_PAR || par > MAX_PAR) return null;
  return { small, big, goal, par };
}

/**
 * The pars asked for after `solved` riddles of a run: short ones first, then a gentle rise. From the tenth
 * riddle on the band stays wide, so a long riddle is followed by shorter ones as often as not.
 */
export function parBand(solved: number): [number, number] {
  if (solved < 3) return [MIN_PAR, 4];
  if (solved < 6) return [4, 6];
  if (solved < 10) return [6, 8];
  return [6, MAX_PAR];
}

/** The biggest jug asked for after `solved` riddles: small numbers first, which are easier to add up in the head. */
export function sizeCap(solved: number): number {
  if (solved < 3) return 9;
  if (solved < 6) return 12;
  return MAX_SIZE;
}

/** Every riddle the generator can make, smallest jugs first. Used when the draws find nothing new, and by the tests. */
export function everyRiddle(): JugRiddle[] {
  const out: JugRiddle[] = [];
  for (let small = MIN_SIZE; small < MAX_SIZE; small++)
    for (let big = small + 1; big <= MAX_SIZE; big++)
      for (let goal = 1; goal <= big; goal++) {
        const r = checkRiddle(small, big, goal);
        if (r) out.push(r);
      }
  return out;
}

/** How many draws are tried before the generator stops asking for a riddle the run has not had yet. */
const DRAWS = 400;

/** One run of riddles from a seed. `at(i)` is its riddle number i + 1, the same every time it is asked. */
export function riddleRun(seed: number): { seed: number; at(index: number): JugRiddle } {
  const next = seededStream(seed);
  const made: JugRiddle[] = [];
  const had = new Set<string>();
  const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
  const draw = (lo: number, hi: number, cap: number, fresh: boolean): JugRiddle | null => {
    for (let i = 0; i < DRAWS; i++) {
      const small = int(MIN_SIZE, cap - 1);
      const big = int(small + 1, cap);
      const r = checkRiddle(small, big, int(1, big - 1));
      if (r && r.par >= lo && r.par <= hi && !(fresh && had.has(riddleKey(r)))) return r;
    }
    return null;
  };
  const make = (): JugRiddle => {
    const [lo, hi] = parBand(made.length);
    // A new riddle in the band; then, with the band used up, one the run has had; then, never in practice, any at all.
    const cap = sizeCap(made.length);
    return draw(lo, hi, cap, true) ?? draw(lo, hi, cap, false) ?? everyRiddle().find((r) => r.par >= lo && r.par <= hi)!;
  };
  return {
    seed,
    at(index) {
      while (made.length <= index) {
        const r = make();
        had.add(riddleKey(r));
        made.push(r);
      }
      return made[index];
    },
  };
}

/**
 * "a 4 litre jug", "an 8 litre jug": the word "litre" in full, as VoiceOver reads "L" as a letter; the word before the number goes by how the number is said. Of the sizes a riddle can
 * have, eight and eleven begin with a vowel sound (and so would eighteen, and the eighties).
 */
export const aJug = (litres: number) => `${/^(8|11|18)/.test(String(litres)) ? 'an' : 'a'} ${litres} litre jug`;

export const ENDLESS_ID = 'endless-jugs';
export { ENDLESS_TAGLINE, ENDLESS_TITLE };

/** The riddle as a level the play screen can show: level 3's scene, camera and timing, with this riddle's numbers. */
export function jugLevel(r: JugRiddle, number: number): RiddleLevel<State, Move> {
  const spec = specOf(r);
  return {
    ...(twoJugs as RiddleLevel<State, Move>),
    id: ENDLESS_ID,
    number,
    title: ENDLESS_TITLE,
    tagline: ENDLESS_TAGLINE,
    instructions: [
      `Get exactly ${r.goal} ${r.goal === 1 ? 'litre' : 'litres'} of water into one jug.`,
      `You have ${aJug(r.small)} and ${aJug(r.big)}, with no marks in between.`,
      'Fill a jug at the pump, empty it into the river, or pour one into the other until it is full or empty.',
    ],
    rules: makeRules(spec),
    bestMoves: r.par,
    Scene: makeScene(spec),
  };
}

/** The win card's line on the run so far. Kept in memory only: it starts again with every visit. */
export function runLine(solved: number, stars: number): string {
  return `${solved} ${solved === 1 ? 'riddle' : 'riddles'} solved this visit, ${stars} ${stars === 1 ? 'star' : 'stars'}.`;
}
