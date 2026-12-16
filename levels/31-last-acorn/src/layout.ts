import type { Vec3 } from '@riddle/fx';
import { START } from './rules';

/** Top of the big stump the acorns lie on. */
export const TABLE_TOP = 0.5;
/** From one acorn to the next in a row: wide enough that each is 44 points or more to tap on a small iPhone held sideways. */
export const SPACING = 1.0;
/** The three rows, from the top row (the far one) to the bottom row (the near one). */
export const ROW_Z = [-1.25, 0, 1.25];
/** The rows stand a little left of the middle, to leave Nutkin his seat on the right. */
export const ROWS_X = -0.5;
export const ACORN_R = 0.3;

/** Where acorn `i` of row `row` lies (0 is the left one). The rows are centred, so they make a little pyramid. */
export const acornPos = (row: number, i: number): Vec3 => [ROWS_X + (i - (START[row] - 1) / 2) * SPACING, TABLE_TOP + ACORN_R, ROW_Z[row]];

/** A number for each acorn, 0 to 11, row by row. */
export const acornId = (row: number, i: number) => START.slice(0, row).reduce((a, b) => a + b, 0) + i;

/** Your basket, front left, and each acorn's own place in it. */
export const BASKET: Vec3 = [-4.55, 0, 0.1];
export const basketPos = (id: number): Vec3 => [BASKET[0] + ((id % 4) - 1.5) * 0.3, 0.32 + Math.floor(id / 8) * 0.2, BASKET[2] + ((Math.floor(id / 4) % 2) - 0.5) * 0.3];

/** Nutkin sits on the right of the stump, turned towards the acorns. */
export const NUTKIN: Vec3 = [3.75, 0, 0.3];
export const NUTKIN_SCALE = 1.5;
/** His mouth, where the acorns he takes go. */
export const NUTKIN_MOUTH: Vec3 = [NUTKIN[0] - 0.3, 0.92 * NUTKIN_SCALE, NUTKIN[2] + 0.3];
