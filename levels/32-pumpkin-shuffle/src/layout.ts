import type { Vec3 } from '@riddle/fx';
import { MAX_MOVES, SLOTS } from './rules';

/** Top of the long bench the row stands on. */
export const BENCH_TOP = 0.42;
/** From one place to the next: each thing is 44 points or more to tap on a small iPhone held sideways. */
export const SPACING = 1.0;
export const slotX = (slot: number) => (slot - (SLOTS - 1) / 2) * SPACING;
/** Where the thing in place `slot` stands (its foot, on the bench). */
export const slotPos = (slot: number): Vec3 => [slotX(slot), BENCH_TOP, 0];

/** Nutkin waits behind the bench, with his row of snacks on a stump in front of him. */
export const NUTKIN: Vec3 = [0, 0, -2.0];
export const NUTKIN_SCALE = 1.6;
/** His snacks lie on a log in front of the bench, where the player can count them. */
export const SNACK_LOG_Z = 1.45;
export const SNACK_Y = 0.42;
export const snackPos = (i: number): Vec3 => [(i - (MAX_MOVES - 1) / 2) * 0.42, SNACK_Y, SNACK_LOG_Z];
