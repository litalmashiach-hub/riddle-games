import { describe, expect, it } from 'vitest';
import { BOB, CELL_SPARE_FOOT, CELL_SPARE_TOP, CELL_SPARES, FLOAT_Y, HALF, LOG_R, PICK_LIFT, cellX, cellZ } from './layout';
import { SIZE } from './rules';

/**
 * The drums over the pond's cells that the hint's words keep off (`HintSpare`, docs/larger-text.md, "Hint, off the
 * pond"). At the largest text size on a small iPhone the words lay over a third of the board, logs and the column
 * numbers they are read by among it. e2e/tests/level-18-27-hint-off-board.spec.ts checks the words as drawn.
 */
describe('Log Jam: the pond the hint keeps off', () => {
  it('has a drum over every cell of the pond, one each', () => {
    expect(CELL_SPARES).toHaveLength(SIZE * SIZE);
    for (let r = 0; r < SIZE; r++)
      for (let c = 0; c < SIZE; c++) {
        const over = CELL_SPARES.filter((s) => Math.abs(s.position[0] - cellX(c)) < 1e-9 && Math.abs(s.position[2] - cellZ(r)) < 1e-9);
        expect(over, `row ${r + 1}, column ${c + 1}`).toHaveLength(1);
      }
    expect(new Set(CELL_SPARES.map((s) => s.key)).size).toBe(SIZE * SIZE);
  });

  it('reaches no further out than the pond: a cell across', () => {
    for (const s of CELL_SPARES) {
      expect(s.size[0]).toBe(1);
      expect(Math.abs(s.position[0]) + s.size[0] / 2).toBeLessThanOrEqual(HALF);
      expect(Math.abs(s.position[2]) + s.size[0] / 2).toBeLessThanOrEqual(HALF);
    }
  });

  it('stands from the water to over a log picked up at the top of its bob', () => {
    const logTop = FLOAT_Y + LOG_R + PICK_LIFT + BOB;
    expect(CELL_SPARE_FOOT).toBeLessThanOrEqual(0);
    expect(CELL_SPARE_TOP).toBeGreaterThan(logTop);
    for (const s of CELL_SPARES) {
      expect(s.position[1] - s.size[1] / 2).toBeCloseTo(CELL_SPARE_FOOT, 9);
      expect(s.position[1] + s.size[1] / 2).toBeCloseTo(CELL_SPARE_TOP, 9);
    }
  });
});
