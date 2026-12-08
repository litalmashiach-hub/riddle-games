import { describe, expect, it } from 'vitest';
// Level 26 plays on this level's pond with a layout of its own; its numbers are drawn by this scene too.
import { LAYOUT as MAZE } from '../../26-moonbeam-maze/src/rules';
import type { PlaceLabel } from '@riddle/props';
import { LABEL_SIZE, SNORE_OUT, beamPath, cellLabels, cellPos, gridLabels, labelsUnderBeam, snoreOut } from './layout';
import { COLS, LAYOUT, ROWS, trace, type Layout, type State } from './rules';

/** Every way the crystals can stand. */
const every = (layout: Layout): State[] =>
  Array.from({ length: 1 << layout.mirrors.length }, (_, b) => ({ tilts: layout.mirrors.map((_, i) => ((b >> i) & 1 ? '\\' : '/')), turns: 0 }));

/**
 * The number the beam shoots over as it leaves the pond, worked out from the rules alone: the column's number if
 * it leaves on the side where the column numbers lie, the row's if on the side of the row numbers, else none.
 */
function expectedUnderBeam(state: State, layout: Layout): string[] {
  // Named as "column 4" or "row 3": a row and a column share their digits.
  const t = trace(state, layout);
  if (t.end !== 'edge') return [];
  const last = t.segs[t.segs.length - 1];
  const dc = Math.sign(last.to[0] - last.from[0]);
  const dr = Math.sign(last.to[1] - last.from[1]);
  // The last pad the beam crosses.
  const c = Math.round(last.to[0] - dc * 0.5);
  const r = Math.round(last.to[1] - dr * 0.5);
  const colsInFront = layout.source.r < ROWS;
  const rowsOnRight = layout.source.c < 0;
  if (dr === (colsInFront ? 1 : -1)) return [`column ${c + 1}`];
  if (dc === (rowsOnRight ? 1 : -1)) return [`row ${r + 1}`];
  return [];
}

describe.each([
  ['Moonbeam Mirrors (17)', LAYOUT],
  ['Moonbeam Maze (26)', MAZE],
])('%s: the numbers round the pond', (_, layout) => {
  const labels = gridLabels(layout);
  /** gridLabels lists the columns' numbers first, then the rows'. */
  const named = (l: PlaceLabel) => `${labels.indexOf(l) < COLS ? 'column' : 'row'} ${l.text}`;

  it('has a number for every row and every column', () => {
    expect(labels.length).toBe(ROWS + COLS);
    expect(cellLabels(labels, 3, 1).map(named)).toEqual(['column 4', 'row 2']);
  });

  it('knows which number the beam shoots over, whichever way the crystals stand', () => {
    let leavesOverANumber = 0;
    for (const state of every(layout)) {
      const want = expectedUnderBeam(state, layout);
      expect(labelsUnderBeam(beamPath(state, layout), labels).map(named)).toEqual(want);
      if (want.length) leavesOverANumber++;
    }
    // The case the scene draws a solid disc for does happen in play.
    expect(leavesOverANumber).toBeGreaterThan(0);
  });
});

describe('the sleeping toad\'s snore starts clear of the numbers', () => {
  /** Where the letters start, and the side they drift out on, as the toad works them out. */
  const start = (layout: Layout) => {
    const [x, , z] = cellPos(layout.toad.c, layout.toad.r);
    const side: -1 | 1 = x < 0 ? -1 : 1;
    return { x, z, side, out: snoreOut({ x, z }, side, gridLabels(layout)) };
  };

  it('in level 17, beside rows 4 and 5, starts out past the row numbers\' discs', () => {
    const { x, side, out } = start(LAYOUT);
    const rowsX = gridLabels(LAYOUT)[COLS].position[0];
    expect(side).toBe(1);
    expect(x + out * side).toBeGreaterThan(rowsX + LABEL_SIZE / 2);
  });

  it('in level 26, with no number on his side, starts just beside him as before', () => {
    expect(start(MAZE).out).toBe(SNORE_OUT);
  });
});
