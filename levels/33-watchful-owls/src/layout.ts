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

/**
 * The field, for the hint's words to keep off where a place allows it, the stumps and owls they don't name too
 * (`HintSpare`, docs/larger-text.md). At the standard text size on an 852-wide iPhone the words, at the bottom in the
 * middle, lay over the foot of the front row: the stumps of row 1 and the owl seated on one of them. The play screen
 * measures the board only while the words are grown, so the level says here where its pieces are.
 *
 * An upright drum over each stump, as wide as its tap pad (a stump's spacing across) and from the ground to over an
 * owl's ears as it hoots and bobs. Each holds still as owls fly to and from it, so the words don't hop with a move.
 * The branch where owls wait gets none: the field and its pieces are one block to the words (apps/web/src/hintPlace.ts,
 * `seatSpare`), and with the branch in it no lane at the bottom beside the field is left on the left. The owls waiting
 * there are the hint's "an owl" (`OWL_WAITING`).
 */
export const STUMP_SPARE_TOP = 1.5;
export const STUMP_SPARES: { key: number; position: Vec3; size: [number, number] }[] = Array.from({ length: SIZE * SIZE }, (_, cell) => ({
  key: cell,
  position: [stumpPos(cell)[0], STUMP_SPARE_TOP / 2, stumpPos(cell)[2]],
  size: [SPACING, STUMP_SPARE_TOP],
}));

/**
 * An owl waiting on the branch, for the hint's words to keep off as a thing they name (`HintNamed`): "Seat an owl on
 * D1" sends one of them. A box round its place on the branch, from under the branch it stands on to over its ears as
 * it bobs, as wide as it is with its wings. Without it, at the largest text size the words stood lifted beside the
 * field, on the left, over the waiting owls. Its foot reaches under the branch so that words lifted on the left keep
 * a gap from the owl's wings: from just under its feet, on the largest iPhone the words for the last move stood 1
 * pixel from the wings of the one owl left on the branch.
 */
export const OWL_WAITING = { across: 0.9, foot: -0.3, top: 1.35 };
export const waitingBox = (owl: number): { position: Vec3; size: [number, number, number] } => ({
  position: [perchPos(owl)[0], PERCH_Y + (OWL_WAITING.foot + OWL_WAITING.top) / 2, perchPos(owl)[2]],
  size: [OWL_WAITING.across, OWL_WAITING.top - OWL_WAITING.foot, OWL_WAITING.across],
});

/**
 * Nutkin the squirrel, who watches from beside the field's back right corner, past row 5's number: where he stands,
 * which way he faces and how big he is. He stood further forward and larger, beside rows 1 to 3 (at 4.5, 0.9, scale
 * 1.5): just where the hint's words, grown, stand lifted over the Hint button on every iPhone, and they hid most of
 * him. Kept off him there, they found no other place at their size, and shrank (to the standard size on a small
 * iPhone). Back here he stands clear of them at their full size, and below the top bar's buttons.
 */
export const NUTKIN = { position: [4.3, 0, -1.6] as Vec3, turn: -1.0, scale: 1.1 };

/**
 * Nutkin, for the hint's words to keep off too, wherever they go. He is no piece and takes no tap, so the board as
 * the play screen measures it has no place for him, and a `HintSpare` round him would join the stumps' block and shut
 * every lane beside the field on his side (hintPlace.ts, `seatSpare`). So he is given as a thing the words keep off
 * (`HintNamed`), as the waiting owls are. A box round him in his own space, turned and scaled as he is, round all he
 * reaches as drawn while he idles and shakes his head at a refused move: every corner of every shape of him, read from
 * the scene with his body and tail turned to each end of their `userData.reach` (12 December). In his own units:
 *
 * - 0.46 to each side: his arms and cheeks (0.34) as the shake turns him, and his tail swung out with it;
 * - 0.92 behind: his tail's curl, tilted back 0.25 and swaying 0.08 more (the box gave 0.68 before, which left
 *   nearly half of the curl outside it);
 * - 0.42 in front: his feet and nose, the shake and nod included;
 * - from 0.02 under the ground (his feet, as he nods) to 1.45 high (the tail's tip; his ears 1.36).
 *
 * Each side has a few hundredths over that. The top keeps its room for a hop. The play-through test holds the box to
 * this: every corner of him, at each end of his reach, must lie in it (e2e/tests/hint-off-board.spec.ts, `BOXED`).
 */
const NUTKIN_BOX = { side: 0.5, back: 0.96, front: 0.45, foot: -0.05, top: 1.6 };
export const NUTKIN_NAMED: { position: Vec3; rotation: Vec3; size: [number, number, number] } = (() => {
  const mid = ((NUTKIN_BOX.front - NUTKIN_BOX.back) / 2) * NUTKIN.scale;
  return {
    position: [NUTKIN.position[0] + Math.sin(NUTKIN.turn) * mid, ((NUTKIN_BOX.foot + NUTKIN_BOX.top) / 2) * NUTKIN.scale, NUTKIN.position[2] + Math.cos(NUTKIN.turn) * mid],
    rotation: [0, NUTKIN.turn, 0],
    size: [2 * NUTKIN_BOX.side * NUTKIN.scale, (NUTKIN_BOX.top - NUTKIN_BOX.foot) * NUTKIN.scale, (NUTKIN_BOX.front + NUTKIN_BOX.back) * NUTKIN.scale],
  };
})();
