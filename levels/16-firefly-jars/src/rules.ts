import type { RiddleRules } from '@riddle/engine';

/** Firefly colours. Each colour has exactly CAPACITY fireflies. */
/** `violet` is only used by longer puzzles that reuse this scene (level 16 has four colours). */
export type Color = 'gold' | 'pink' | 'mint' | 'sky' | 'violet';
export const COLORS: Color[] = ['gold', 'pink', 'mint', 'sky'];
export const COLOR_NAMES: Record<Color, string> = { gold: 'gold', pink: 'pink', mint: 'green', sky: 'blue', violet: 'purple' };
/** Each colour glows in a shape of its own, so nobody has to tell the kinds apart by colour alone. */
export const SHAPES: Record<Color, string> = { gold: 'star', pink: 'heart', mint: 'diamond', sky: 'bubble', violet: 'triangle' };
/** A kind of firefly in words: its colour and its shape, as in "gold star". */
export const kindName = (c: Color) => `${COLOR_NAMES[c]} ${SHAPES[c]}`;

/** How many fireflies fit in one jar. */
export const CAPACITY = 4;

/** Jar contents, bottom first. */
export type Jar = Color[];

export interface State {
  jars: Jar[];
  /** Moves made so far. The fireflies only have so much patience. */
  moves: number;
}

/** Move the top firefly of jar `from` onto jar `to`. */
export interface Move {
  from: number;
  to: number;
}

export const START: Jar[] = [
  ['pink', 'mint', 'pink', 'sky'],
  ['mint', 'gold', 'sky', 'pink'],
  ['gold', 'mint', 'sky', 'gold'],
  ['mint', 'sky', 'pink', 'gold'],
  [],
  [],
];

/** Shortest solution length (checked by the test). */
export const BEST = 16;
/** After this many moves without solving, the fireflies have had enough. */
export const PATIENCE = 30;

export const top = (j: Jar): Color | undefined => j[j.length - 1];

export function canMove(s: State, m: Move): boolean {
  if (m.from === m.to) return false;
  const a = s.jars[m.from];
  const b = s.jars[m.to];
  if (!a || !b || a.length === 0 || b.length >= CAPACITY) return false;
  return b.length === 0 || top(b) === top(a);
}

export const isSorted = (jars: Jar[]) => jars.every((j) => j.length === 0 || (j.length === CAPACITY && j.every((c) => c === j[0])));

/** Jars that are full of one colour (for glow and sounds). */
export const isDone = (j: Jar) => j.length === CAPACITY && j.every((c) => c === j[0]);

/** The colour sort for any starting jars and any patience. */
export function makeRules(start: Jar[], patience: number): RiddleRules<State, Move> {
  return {
    initialState: { jars: start, moves: 0 },

    legalMoves(s) {
      const out: Move[] = [];
      for (let from = 0; from < s.jars.length; from++) {
        for (let to = 0; to < s.jars.length; to++) {
          const m = { from, to };
          if (!canMove(s, m)) continue;
          // Moving a lone firefly from one jar into an empty one changes nothing useful.
          if (s.jars[from].length === 1 && s.jars[to].length === 0) continue;
          out.push(m);
        }
      }
      return out;
    },

    // Also the lone firefly into an empty jar.
    isLegal: (s, m) => Number.isInteger(m.from) && Number.isInteger(m.to) && canMove(s, m),

    apply(s, m) {
      const jars = s.jars.map((j) => j.slice());
      const c = jars[m.from].pop()!;
      jars[m.to].push(c);
      return { jars, moves: s.moves + 1 };
    },

    status(s) {
      if (isSorted(s.jars)) return { kind: 'won' };
      if (s.moves >= patience) return { kind: 'lost', reason: `The fireflies got grumpy after ${patience} moves and buzzed off!` };
      return { kind: 'playing' };
    },

    // Jars are interchangeable for the solver, and the move count is not part of the puzzle.
    key: (s) => s.jars.map((j) => j.join('')).sort().join('|'),

    // The hint's words, and the moves list's button names (which fall back to these): the firefly that flies, the
    // jar it leaves and the jar it lands in, by the numbers the jars wear ("Move the blue bubble from jar 1 to empty
    // jar 5"), never whether the move helps. One name for one move, so a VoiceOver player who hears the hint finds
    // its button by ear: "a blue bubble onto its own kind" fitted up to six of them.
    describeMove(m, s) {
      const c = top(s.jars[m.from]);
      const name = c ? kindName(c) : 'firefly';
      return s.jars[m.to].length === 0 ? `Move the ${name} from jar ${m.from + 1} to empty jar ${m.to + 1}` : `Move the ${name} from jar ${m.from + 1} onto jar ${m.to + 1}`;
    },
  };
}

const NUMBER = ['', 'a', '2', '3', '4'];
/** "a blue bubble", "2 pink hearts". */
const kinds = (c: Color, n: number) => `${NUMBER[n] ?? n} ${kindName(c)}${n === 1 ? '' : 's'}`;
/** A jar from the top down, a run of one kind said once: "2 pink hearts, a gold star". */
export const jarInWords = (j: Jar) => {
  if (j.length === 0) return 'empty';
  const runs: [Color, number][] = [];
  for (let i = j.length - 1; i >= 0; i--) {
    const last = runs[runs.length - 1];
    if (last && last[0] === j[i]) last[1]++;
    else runs.push([j[i], 1]);
  }
  return runs.map(([c, n]) => kinds(c, n)).join(', ');
};

/**
 * The moves list's words (apps/web/src/movesList.ts), for a player who uses VoiceOver. See docs/voiceover.md.
 * The first line says every jar from the top down, as a player who sees has the row in view, and the moves left
 * before the fireflies buzz off. After a move, an undo or a redo the line says only the two jars that changed, and
 * the moves left ("Top first. Jar 1: 2 pink hearts. Jar 5: a blue bubble. 11 moves left."): six or seven whole jars
 * after every move were up to 81 words. A restart, a fresh start, says every jar again. The "Map" list has every jar, read when the player wishes. A button
 * says the hint's words (makeRules, `describeMove`). Kept apart from makeRules so a level that reuses this scene's rules gets the
 * list only once its own words have been looked at, as level 25's have (apps/web/src/movesList.levels-16-25.test.ts).
 */
export function jarWords(patience: number): Pick<RiddleRules<State, Move>, 'describeState' | 'describeChange' | 'describeMap'> {
  const leftWords = (s: State) => {
    const left = patience - s.moves;
    return left > 0 ? ` ${left} ${left === 1 ? 'move' : 'moves'} left.` : '';
  };
  const jarLine = (s: State, i: number) => `Jar ${i + 1}: ${jarInWords(s.jars[i])}.`;
  return {
    describeState(s) {
      return `Top first. ${s.jars.map((_, i) => jarLine(s, i)).join(' ')}${leftWords(s)}`;
    },
    describeChange(before, after) {
      if (before.jars.length !== after.jars.length) return undefined;
      const changed = after.jars.map((_, i) => i).filter((i) => before.jars[i].join() !== after.jars[i].join());
      // One move, its undo or its redo changes two jars. A restart is said whole by the moves list, which gives it
      // no state before; any other change of more than two jars is said whole too.
      if (changed.length === 0 || changed.length > 2) return undefined;
      return `Top first. ${changed.map((i) => jarLine(after, i)).join(' ')}${leftWords(after)}`;
    },
    describeMap(s) {
      return ['Every jar, top first.', ...s.jars.map((_, i) => jarLine(s, i))];
    },
  };
}

/** Level 16's rules, with the moves list's words. */
export const rules: RiddleRules<State, Move> = { ...makeRules(START, PATIENCE), ...jarWords(PATIENCE) };
