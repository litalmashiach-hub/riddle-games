import type { RiddleRules, RiddleStatus } from '@riddle/engine';

/**
 * Moonbeam Mirrors: a moonbeam enters a grid of lily pads. Crystal mirrors sit on some pads and
 * can be turned between "/" and "\". Light up every moon-flower at once without the beam ever
 * touching the sleeping toad, and before the moon sets.
 */

/** Columns run left to right (x), rows run back to front (z, row 0 is the far row). */
export const COLS = 5;
export const ROWS = 5;

export type Dir = 'N' | 'E' | 'S' | 'W';
export const STEP: Record<Dir, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

/** "/" mirrors and "\" mirrors. Turning a crystal swaps them. */
export type Tilt = '/' | '\\';
const BOUNCE: Record<Tilt, Record<Dir, Dir>> = {
  '/': { E: 'N', N: 'E', W: 'S', S: 'W' },
  '\\': { E: 'S', S: 'E', W: 'N', N: 'W' },
};

export interface Cell {
  c: number;
  r: number;
}

export interface Layout {
  /** The beam starts just outside the grid at this cell's edge and enters heading `dir`. */
  source: Cell & { dir: Dir };
  mirrors: (Cell & { start: Tilt })[];
  flowers: Cell[];
  toad: Cell;
  /** Mossy rocks swallow the beam. */
  rocks: Cell[];
  /** Turns before the moon sets. */
  maxTurns: number;
}

export const LAYOUT: Layout = {
  source: { c: -1, r: 2, dir: 'E' },
  mirrors: [
    { c: 4, r: 0, start: '/' },
    { c: 0, r: 1, start: '/' },
    { c: 2, r: 1, start: '\\' },
    { c: 1, r: 2, start: '/' },
    { c: 2, r: 3, start: '/' },
    { c: 4, r: 3, start: '\\' },
    { c: 0, r: 4, start: '/' },
    { c: 1, r: 4, start: '\\' },
  ],
  flowers: [
    { c: 2, r: 0 },
    { c: 3, r: 0 },
    { c: 0, r: 2 },
    { c: 2, r: 2 },
  ],
  toad: { c: 4, r: 4 },
  rocks: [{ c: 3, r: 1 }],
  maxTurns: 10,
};

export interface State {
  /** One tilt per mirror, in LAYOUT.mirrors order. */
  tilts: Tilt[];
  turns: number;
}

export interface Move {
  mirror: number;
}

/** One straight piece of the beam, from cell centre to cell centre (ends may sit on the grid edge). */
export interface BeamSeg {
  from: [number, number];
  to: [number, number];
}

export interface Trace {
  segs: BeamSeg[];
  /** Indexes into LAYOUT.flowers that the beam touches. */
  lit: number[];
  /** How the beam ends. */
  end: 'toad' | 'rock' | 'edge' | 'loop';
  /** Mirrors the beam bounced off, in order. */
  bounced: number[];
}

const same = (a: Cell, b: Cell) => a.c === b.c && a.r === b.r;

export function trace(state: State, layout: Layout = LAYOUT): Trace {
  let c = layout.source.c;
  let r = layout.source.r;
  let dir = layout.source.dir;
  const segs: BeamSeg[] = [];
  const lit = new Set<number>();
  const bounced: number[] = [];
  const seen = new Set<string>();
  let start: [number, number] = [c + STEP[dir][0] * 0.5, r + STEP[dir][1] * 0.5];
  for (let guard = 0; guard < 200; guard++) {
    c += STEP[dir][0];
    r += STEP[dir][1];
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) {
      segs.push({ from: start, to: [c - STEP[dir][0] * 0.5, r - STEP[dir][1] * 0.5] });
      return { segs, lit: [...lit], end: 'edge', bounced };
    }
    const here = { c, r };
    if (same(here, layout.toad)) {
      segs.push({ from: start, to: [c, r] });
      return { segs, lit: [...lit], end: 'toad', bounced };
    }
    if (layout.rocks.some((k) => same(k, here))) {
      segs.push({ from: start, to: [c - STEP[dir][0] * 0.35, r - STEP[dir][1] * 0.35] });
      return { segs, lit: [...lit], end: 'rock', bounced };
    }
    const f = layout.flowers.findIndex((k) => same(k, here));
    if (f >= 0) lit.add(f);
    const m = layout.mirrors.findIndex((k) => same(k, here));
    if (m >= 0) {
      const k = `${c},${r},${dir}`;
      if (seen.has(k)) {
        segs.push({ from: start, to: [c, r] });
        return { segs, lit: [...lit], end: 'loop', bounced };
      }
      seen.add(k);
      segs.push({ from: start, to: [c, r] });
      start = [c, r];
      bounced.push(m);
      dir = BOUNCE[state.tilts[m]][dir];
    }
  }
  return { segs, lit: [...lit], end: 'loop', bounced };
}

/** The tilts after turning one crystal. */
export function turned(state: State, mirror: number): State {
  return { tilts: state.tilts.map((t, i) => (i === mirror ? (t === '/' ? '\\' : '/') : t)), turns: state.turns + 1 };
}

/** Where the beam would go if one crystal it touches now were turned: the newcomer's look-before-you-tap. */
export interface TurnPreview {
  mirror: number;
  /** The beam after that turn. */
  trace: Trace;
  /** True when that turn would send the beam into the toad. */
  toad: boolean;
}

/**
 * One preview for each crystal the beam bounces off right now, in the order the beam meets them.
 * A crystal the beam doesn't reach changes nothing when turned, so it gets none.
 */
export function turnPreviews(state: State, layout: Layout = LAYOUT): TurnPreview[] {
  return [...new Set(trace(state, layout).bounced)].map((mirror) => {
    const t = trace(turned(state, mirror), layout);
    return { mirror, trace: t, toad: t.end === 'toad' };
  });
}

export function makeRules(layout: Layout): RiddleRules<State, Move> {
  return {
    initialState: { tilts: layout.mirrors.map((m) => m.start), turns: 0 },
    legalMoves: () => layout.mirrors.map((_, mirror) => ({ mirror })),
    apply: (s, { mirror }) => turned(s, mirror),
    status(s): RiddleStatus {
      const t = trace(s, layout);
      if (t.end === 'toad') return { kind: 'lost', reason: 'The moonbeam tickled the sleeping toad. AH-CHOO!' };
      if (t.lit.length === layout.flowers.length) return { kind: 'won' };
      if (s.turns >= layout.maxTurns) return { kind: 'lost', reason: 'The moon has set before every flower could bloom.' };
      return { kind: 'playing' };
    },
    key: (s) => s.tilts.join('') + '|' + s.turns,
    // The hint's words: the crystal and the lean it would get. The moves list's button (spokenWords, `moveLabel`)
    // says the same, then, for a crystal in the beam, what the turn would do. A VoiceOver player who hears the hint
    // finds its button by ear, the one whose name starts with it; the hint stays short enough to keep off the board's
    // numbers at the largest text size on a small iPhone (e2e/tests/place-labels.spec.ts), which the rest did not.
    describeMove: ({ mirror }, s) => turnWords(layout, mirror, s),
  };
}

/** Where things lie, as said aloud: rows count from the back (row 1) to the front, columns from the left. */
const at = ({ c, r }: Cell) => `row ${r + 1}, column ${c + 1}`;
/** A "/" crystal leans right as the player looks at the pond, a "\" one left. */
const lean = (t: Tilt) => (t === '/' ? 'leans right' : 'leans left');
const other = (t: Tilt) => (t === '/' ? 'lean left' : 'lean right');
const HEADING: Record<Dir, string> = { N: 'to the back', S: 'to the front', E: 'right', W: 'left' };
/** The side of the pond a beam heading this way comes in from, or leaves by. */
const FROM: Record<Dir, string> = { N: 'the front', S: 'the back', E: 'the left', W: 'the right' };
const LEAVES: Record<Dir, string> = { N: 'at the back', S: 'at the front', E: 'on the right', W: 'on the left' };
const flowersLit = (n: number, of: number) => `${n} of ${of} ${of === 1 ? 'flower' : 'flowers'}`;

/** The way the last piece of the beam heads. */
function lastHeading(t: Trace): Dir {
  const s = t.segs[t.segs.length - 1];
  const dc = Math.sign(s.to[0] - s.from[0]);
  const dr = Math.sign(s.to[1] - s.from[1]);
  return dc > 0 ? 'E' : dc < 0 ? 'W' : dr > 0 ? 'S' : 'N';
}

/** How the beam ends, in a few words: "leaves the pond at the back", "stops at the rock on row 2, column 4". */
function beamEnd(t: Trace, layout: Layout): string {
  const last = t.segs[t.segs.length - 1].to;
  const cell = { c: Math.round(last[0]), r: Math.round(last[1]) };
  if (t.end === 'toad') return 'hits the toad';
  if (t.end === 'rock') {
    // The beam stops just short of the rock's centre: the rock is the next cell on.
    const d = lastHeading(t);
    const rock = layout.rocks.find((k) => k.c === Math.round(last[0] + STEP[d][0] * 0.35) && k.r === Math.round(last[1] + STEP[d][1] * 0.35)) ?? cell;
    return `stops at the rock on ${at(rock)}`;
  }
  if (t.end === 'loop') return 'goes round in a loop';
  return `leaves the pond ${LEAVES[lastHeading(t)]}`;
}

/**
 * The moves list's words (apps/web/src/movesList.ts), for a player who uses VoiceOver. Level 17 can't be won by
 * the beam's state alone: the shortest win turns five crystals the beam doesn't reach yet. So the list carries
 * the pond's map in words (`describeMap`): each row's flowers, crystals, rock and toad, which way each crystal
 * leans and what a lean does to the beam, and the beam's way now. The line spoken after each turn is short: the
 * flowers lit, where the beam ends, the turns left. A button says the hint's words (makeRules, `describeMove`): its
 * crystal and the lean it would get, and, for a crystal in the beam, what the turn would do, as the dots in the
 * scene show a sighted player.
 * Kept apart from makeRules so a level that reuses these rules (26) gets the list only once its own words have been looked at.
 */
/** "Turn the crystal on row 1, column 5 to lean left": the hint, and the start of the turn's button. */
const turnWords = (layout: Layout, mirror: number, s: State) => `Turn the crystal on ${at(layout.mirrors[mirror])} to ${other(s.tilts[mirror])}`;

export function spokenWords(layout: Layout): Pick<RiddleRules<State, Move>, 'describeState' | 'moveLabel' | 'describeMap'> {
  const total = layout.flowers.length;
  return {
    // A loss says only where the beam was left: the loss card says why. With no turns left, no count.
    describeState(s) {
      const t = trace(s, layout);
      const line = `Lit: ${flowersLit(t.lit.length, total)}. The beam ${beamEnd(t, layout)}.`;
      const left = layout.maxTurns - s.turns;
      if (t.end === 'toad' || left <= 0) return line;
      return `${line} ${left === 1 ? '1 turn' : `${left} turns`} left.`;
    },
    moveLabel({ mirror }, s) {
      const name = turnWords(layout, mirror, s);
      if (!trace(s, layout).bounced.includes(mirror)) return name;
      const after = trace(turned(s, mirror), layout);
      if (after.end === 'toad') return `${name}: the beam would hit the toad`;
      return `${name}: ${flowersLit(after.lit.length, total)} would be lit`;
    },
    describeMap(s) {
      const t = trace(s, layout);
      const { source } = layout;
      const way = source.dir === 'E' || source.dir === 'W' ? `row ${source.r + 1}` : `column ${source.c + 1}`;
      const rows: string[] = [];
      for (let r = 0; r < ROWS; r++) {
        const things: string[] = [];
        for (let c = 0; c < COLS; c++) {
          const here = { c, r };
          const f = layout.flowers.findIndex((k) => same(k, here));
          const m = layout.mirrors.findIndex((k) => same(k, here));
          if (f >= 0) things.push(`column ${c + 1}, a flower, ${t.lit.includes(f) ? 'lit' : 'dark'}`);
          if (m >= 0) things.push(`column ${c + 1}, a crystal that ${lean(s.tilts[m])}`);
          if (same(layout.toad, here)) things.push(`column ${c + 1}, the sleeping toad`);
          if (layout.rocks.some((k) => same(k, here))) things.push(`column ${c + 1}, a rock`);
        }
        rows.push(`Row ${r + 1}${r === 0 ? ', at the back' : r === ROWS - 1 ? ', at the front' : ''}: ${things.length ? things.join('; ') : 'open water'}.`);
      }
      // The beam's way now, crystal by crystal, as the scene draws it.
      const turns = t.bounced.map((i, k) => {
        const m = layout.mirrors[i];
        const next = t.segs[k + 1];
        const d = next ? lastHeading({ ...t, segs: [next] }) : source.dir;
        return `off the crystal on ${at(m)} ${HEADING[d]}`;
      });
      const path = [`in from ${FROM[source.dir]} on ${way}, heading ${HEADING[source.dir]}`, ...turns].join(', then ');
      return [
        `The pond has ${ROWS} rows, from row 1 at the back to row ${ROWS} at the front, and ${COLS} columns, from left to right.`,
        `The moonbeam comes in from ${FROM[source.dir]} on ${way}.`,
        ...rows,
        'A crystal that leans right bounces the beam between its left and back sides, and between its front and right sides. One that leans left bounces it between its left and front sides, and between its back and right sides.',
        `The beam now: ${path}, and ${beamEnd(t, layout)}. Lit: ${flowersLit(t.lit.length, total)}.`,
      ];
    },
  };
}

export const rules: RiddleRules<State, Move> = { ...makeRules(LAYOUT), ...spokenWords(LAYOUT) };
