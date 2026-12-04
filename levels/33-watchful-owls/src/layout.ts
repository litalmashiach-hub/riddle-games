import type { Vec3 } from '@riddle/fx';
import { SIZE, colOf, rowOf } from './rules';
import type { PlaceLabel } from '@riddle/props';

/** From one stump to the next: each stump is 44 points or more to tap on a small iPhone held sideways. */
export const SPACING = 1.12;
/** A stump no owl watches stands this tall; a watched one sinks to WATCHED_TOP. */
export const FREE_TOP = 0.34;
export const WATCHED_TOP = 0.1;
export const STUMP_R = 0.4;

/** The middle of a stump, on the ground. Row 1 (row 0 here) is the nearest row, column A (0) the left one. */
export const stumpPos = (cell: number): Vec3 => [(colOf(cell) - (SIZE - 1) / 2) * SPACING, 0, ((SIZE - 1) / 2 - rowOf(cell)) * SPACING];

/** How far out from the outer stumps' middles the field's letters and numbers sit. The letters sit further back, past Grandpa Hoot's head. */
const LABEL_OUT = 0.84;
const LETTERS_OUT = 1.5;
/**
 * The field's letters and numbers, as on a chessboard and as the hint and the moves list name the stumps ("Seat an
 * owl on D1"): columns A to E from the left, along the back, as the hint's words cover the front on a small iPhone;
 * rows 1 (the front) to 5 (the back), along the right, away from the owls' branch on the left. Drawn by the scene (PlaceLabels).
 */
export const FIELD_LABELS: PlaceLabel[] = [
  ...Array.from({ length: SIZE }, (_, c): PlaceLabel => ({ text: 'ABCDE'[c], position: [stumpPos(c)[0], 0.03, stumpPos(SIZE * (SIZE - 1))[2] - LETTERS_OUT] })),
  ...Array.from({ length: SIZE }, (_, r): PlaceLabel => ({ text: String(r + 1), position: [stumpPos(SIZE - 1)[0] + LABEL_OUT, 0.03, stumpPos(r * SIZE)[2]] })),
];

/** The branch on the left where the four owls wait for a stump. */
export const PERCH_Y = 1.15;
export const perchPos = (owl: number): Vec3 => [-4.35, PERCH_Y, 1.5 - owl * 0.85];
