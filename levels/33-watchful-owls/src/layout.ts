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

/** The branch on the left where the four owls wait for a stump. */
export const PERCH_Y = 1.15;
export const perchPos = (owl: number): Vec3 => [-4.35, PERCH_Y, 1.5 - owl * 0.85];
