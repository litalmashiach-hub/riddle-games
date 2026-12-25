import type { Vec3 } from '@riddle/fx';
import type { PlaceLabel } from '@riddle/props';
import { EXIT_ROW, PIECES, SIZE, type Piece } from './rules';

/** One grid cell is one world unit. The pond is centred on the origin. */
export const HALF = SIZE / 2;
export const cellX = (c: number) => c - HALF + 0.5;
export const cellZ = (r: number) => r - HALF + 0.5;
export const EXIT_Z = cellZ(EXIT_ROW);

/** Logs float half sunk; this is the height of a log's axis. */
export const FLOAT_Y = 0.1;
export const LOG_R = 0.34;

/**
 * The row and column numbers round the pond, as the hint and the moves list count them: columns 1 to 6 from the
 * left, along the front, and rows 1 (the back) to 6 (the front), along the left, away from the gap and the lagoon on
 * the right. Each lies on the ring of stones, just over their tops, so the front ones stay clear of the hint's words
 * on a small iPhone. Drawn by the scene (PlaceLabels).
 */
export const LABEL_OUT = HALF + 0.42;
export const BANK_TOP = 0.66;
export const GRID_LABELS: PlaceLabel[] = [
  ...Array.from({ length: SIZE }, (_, c): PlaceLabel => ({ text: String(c + 1), position: [cellX(c), BANK_TOP, LABEL_OUT], word: 'column' })),
  ...Array.from({ length: SIZE }, (_, r): PlaceLabel => ({ text: String(r + 1), position: [-LABEL_OUT, BANK_TOP, cellZ(r)], word: 'row' })),
];

/** How far a log is lifted when picked, and how far it bobs up and down on the water (Scene's PieceActor). */
export const PICK_LIFT = 0.07;
export const BOB = 0.018;

/**
 * The pond's cells, for the hint's words to keep off where a place allows it, the logs they don't name too
 * (`HintSpare`, docs/larger-text.md): an upright drum over each cell, a cell across, from just under the water to over
 * a log's top as it bobs and is lifted when picked. At the largest text size on a small iPhone the words lay over a
 * third of the board, among it logs and the column numbers the move is read by; now they stand beside the pond. Each
 * cell's drum holds still as logs slide through it, so the words don't hop with a slide. Level 27 plays on this
 * scene too.
 */
export const CELL_SPARE_FOOT = -0.05;
export const CELL_SPARE_TOP = 0.65;
export const CELL_SPARES: { key: number; position: Vec3; size: [number, number] }[] = Array.from({ length: SIZE * SIZE }, (_, cell) => ({
  key: cell,
  position: [cellX(cell % SIZE), (CELL_SPARE_FOOT + CELL_SPARE_TOP) / 2, cellZ(Math.floor(cell / SIZE))],
  size: [1, CELL_SPARE_TOP - CELL_SPARE_FOOT],
}));

/** World centre of piece `i` when its start is at `p`. */
export function pieceCenter(i: number, p: number, pieces: Piece[] = PIECES): Vec3 {
  const pc = pieces[i];
  const along = p + pc.len / 2 - HALF;
  return pc.axis === 'h' ? [along, FLOAT_Y, cellZ(pc.line)] : [cellX(pc.line), FLOAT_Y, along];
}

/** The lagoon past the gap in the bank, where the ducklings wait. */
export const LAGOON: { x: number; z: number; r: number } = { x: 6.5, z: EXIT_Z, r: 2.05 };
/** Half the width of the channel from the pond to the lagoon. */
export const CHANNEL_HALF = 0.56;
/** Where the raft parks in the lagoon after a win. */
export const RAFT_HOME: Vec3 = [LAGOON.x - 0.3, FLOAT_Y, EXIT_Z + 0.3];

/** Timing. */
export const SLIDE_MS = 560;
export const MOVE_MS = SLIDE_MS + 60;
export const SAIL_MS = 1800;
