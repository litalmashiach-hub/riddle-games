import type { Vec3 } from '@riddle/fx';
import { colOf, rowOf } from './rules';

/** From one burrow to the next along a row: each bunny is 44 points or more to tap on a small iPhone held sideways. */
export const SPACING = 1.2;
export const ROW_GAP = 1.16;
export const BURROW_R = 0.42;

/** The middle of a burrow, on the ground. Burrow 1 (0 here) is the far tip of the triangle. */
export const burrowPos = (i: number): Vec3 => [(colOf(i) - rowOf(i) / 2) * SPACING - 0.6, 0, (rowOf(i) - 2) * ROW_GAP];

/** Where a bunny that was leapt over goes: its own bed in the straw on the right. Bunnies are numbered 1 to 14 by their first burrow. */
export const bedPos = (bunny: number): Vec3 => [3.55 + ((bunny - 1) % 3) * 0.62, 0.08, -1.9 + Math.floor((bunny - 1) / 3) * 0.78];
export const BED_SCALE = 0.62;

export const NUTKIN: Vec3 = [-4.6, 0, 0.6];
