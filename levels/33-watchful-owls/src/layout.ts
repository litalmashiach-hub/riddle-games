import type { Vec3 } from '@riddle/fx';
import { SIZE, colOf, rowOf } from './rules';

/** From one stump to the next: each stump is 44 points or more to tap on a small iPhone held sideways. */
export const SPACING = 1.12;
/** A stump no owl watches stands this tall; a watched one sinks to WATCHED_TOP. */
export const FREE_TOP = 0.34;
export const WATCHED_TOP = 0.1;
export const STUMP_R = 0.4;

/** The middle of a stump, on the ground. Row 1 (row 0 here) is the nearest row, column A (0) the left one. */
export const stumpPos = (cell: number): Vec3 => [(colOf(cell) - (SIZE - 1) / 2) * SPACING, 0, ((SIZE - 1) / 2 - rowOf(cell)) * SPACING];

/**
 * The branch on the left where the four owls wait for a stump. It stands a little in from the edge and back from
 * the front, so that on the small iPhone held sideways (667 by 375) the nearest owl sits clear of the Undo panel
 * in the bottom-left corner.
 */
export const PERCH_Y = 1.15;
export const PERCH_X = -3.8;
const PERCH_FRONT = 0.95;
const PERCH_STEP = 0.8;
export const perchPos = (owl: number): Vec3 => [PERCH_X, PERCH_Y, PERCH_FRONT - owl * PERCH_STEP];
/** Where the branch runs, along z: from just behind the last owl to just in front of the first, with a post at each end. */
export const BRANCH = { back: PERCH_FRONT - 3 * PERCH_STEP - 0.4, front: PERCH_FRONT + 0.3 };
