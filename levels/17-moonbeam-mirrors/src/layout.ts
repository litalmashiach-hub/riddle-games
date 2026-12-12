import type { PlaceLabel } from '@riddle/props';
import { COLS, LAYOUT, ROWS, trace, type Layout, type State } from './rules';

/** Distance between lily pad centres. */
export const S = 1.3;
/** Height of the moonbeam above the water. */
export const BEAM_Y = 0.52;
export const PAD_Y = 0.04;

export type V3 = [number, number, number];

/** Grid cell (column, row) to world x/z. Fractions are fine (beam ends sit between cells). */
export const cellX = (c: number) => (c - (COLS - 1) / 2) * S;
export const cellZ = (r: number) => (r - (ROWS - 1) / 2) * S;
export const cellPos = (c: number, r: number, y = 0): V3 => [cellX(c), y, cellZ(r)];

/** How far out from the outer pads' centres the row and column numbers sit: just past a pad's rim, on open water. */
const LABEL_OUT = 1.02;
/**
 * The numbers lean up from the water toward the camera by this much. Flat on the water, the far rows' numbers are
 * seen so flattened that they come out about 11 pixels tall on the smallest iPhone held sideways.
 */
const LABEL_LEAN = 0.5;
/** A number's width on the water. */
export const LABEL_SIZE = 0.58;
export const LABEL_TILT: [number, number, number] = [-Math.PI / 2 + LABEL_LEAN, 0, 0];
/**
 * The smallest a row or column number may be on the screen, across its narrower way, in page pixels: the far ones
 * grow to it on a small screen. The front numbers are about 26 pixels there.
 */
export const LABEL_MIN_PX = 22;

/**
 * The row and column numbers round the pond, as the hint and the moves list count them: columns 1 to 5 from the
 * left, rows 1 (the back) to 5 (the front). The columns' numbers lie along the front edge, the rows' along the side
 * the moonbeam doesn't come in from, so neither sits under the moonstone lantern. Each leans up toward the camera
 * (LABEL_TILT). Drawn by the scene (PlaceLabels).
 */
export function gridLabels(layout: Layout): PlaceLabel[] {
  // High enough that a leaning number's front edge stays above the water.
  const y = PAD_Y + 0.02 + (LABEL_SIZE / 2) * Math.sin(LABEL_LEAN);
  const rowsX = layout.source.c < 0 ? cellX(COLS - 1) + LABEL_OUT : cellX(0) - LABEL_OUT;
  const colsZ = layout.source.r >= ROWS ? cellZ(0) - LABEL_OUT : cellZ(ROWS - 1) + LABEL_OUT;
  return [
    ...Array.from({ length: COLS }, (_, c): PlaceLabel => ({ text: String(c + 1), position: [cellX(c), y, colsZ], word: 'column' })),
    ...Array.from({ length: ROWS }, (_, r): PlaceLabel => ({ text: String(r + 1), position: [rowsX, y, cellZ(r)], word: 'row' })),
  ];
}

/** How far out from the toad's middle, in the scene's units, his snore letters start: past the red "!" over his head. */
export const SNORE_OUT = 0.35;
/** The open water kept between a row or column number's disc and the snore letters, in the scene's units. */
const SNORE_LABEL_GAP = 0.15;

/**
 * How far out from the toad's middle, on `side`, his snore letters start. They rise about a cell's depth toward the
 * back of the pond as they drift out. Where a row or column number stands in that reach on that side (level 17: he
 * sleeps in the outer column, right beside the row numbers 4 and 5), the letters start past the number's disc, out
 * on the open water, so they never pass over a number the hint and the moves list name.
 */
export function snoreOut(home: { x: number; z: number }, side: -1 | 1, labels: readonly PlaceLabel[]): number {
  let out = SNORE_OUT;
  for (const { position: [x, , z] } of labels) {
    const away = (x - home.x) * side;
    // Out on the snore's side, within the letters' drift across (about a cell), from his own row back about a cell.
    if (away > 0 && away < S * 1.25 && z < home.z + S / 2 && z > home.z - S * 1.25) out = Math.max(out, away + LABEL_SIZE / 2 + SNORE_LABEL_GAP);
  }
  return out;
}

/** Where the moonstone lantern sits (one cell outside the grid, where the beam enters). */
export const sourcePos = (layout: Layout): V3 => cellPos(layout.source.c - 0.4, layout.source.r, 0);
export const SOURCE: V3 = sourcePos(LAYOUT);

/** The beam as a polyline in world space, with distances along it. */
export interface BeamPath {
  pts: THREE_V2[];
  /** Cumulative distance at each point. */
  dist: number[];
  total: number;
  /** Distance at which each flower is first reached (Infinity = never). */
  flowerAt: number[];
  end: 'toad' | 'rock' | 'edge' | 'loop';
  /** Distance at which each mirror is first hit (Infinity = never). */
  mirrorAt: number[];
}
export type THREE_V2 = [number, number];

const toWorld = ([c, r]: [number, number]): THREE_V2 => [cellX(c), cellZ(r)];

export function beamPath(state: State, layout: Layout = LAYOUT): BeamPath {
  const t = trace(state, layout);
  const pts: THREE_V2[] = [];
  t.segs.forEach((s, i) => {
    if (i === 0) {
      // Start at the lantern's orb instead of the grid edge.
      const [dc, dr] = [Math.sign(s.to[0] - s.from[0]), Math.sign(s.to[1] - s.from[1])];
      pts.push(toWorld([s.from[0] - dc * 0.72, s.from[1] - dr * 0.72]));
    }
    let to = s.to;
    if (i === t.segs.length - 1 && t.end === 'edge') {
      // Let the beam shoot off far across the lagoon.
      const [dc, dr] = [Math.sign(s.to[0] - s.from[0]), Math.sign(s.to[1] - s.from[1])];
      to = [s.to[0] + dc * 2.2, s.to[1] + dr * 2.2];
    }
    if (i === t.segs.length - 1 && t.end === 'toad') {
      const [dc, dr] = [Math.sign(s.to[0] - s.from[0]), Math.sign(s.to[1] - s.from[1])];
      to = [s.to[0] - dc * 0.3, s.to[1] - dr * 0.3];
    }
    pts.push(toWorld(to));
  });
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = dist[dist.length - 1] ?? 0;
  const along = (x: number, z: number) => {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const minX = Math.min(ax, bx) - 0.01, maxX = Math.max(ax, bx) + 0.01;
      const minZ = Math.min(az, bz) - 0.01, maxZ = Math.max(az, bz) + 0.01;
      if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return dist[i - 1] + Math.hypot(x - ax, z - az);
    }
    return Infinity;
  };
  const flowerAt = layout.flowers.map((f, i) => (t.lit.includes(i) ? along(cellX(f.c), cellZ(f.r)) : Infinity));
  const mirrorAt = layout.mirrors.map((m, i) => (t.bounced.includes(i) ? along(cellX(m.c), cellZ(m.r)) : Infinity));
  return { pts, dist, total, flowerAt, end: t.end, mirrorAt };
}

/** A number lies under the beam where the beam passes this near its middle, seen from above. */
const UNDER_BEAM = 0.5;

/** The column's number and the row's number of the pad at column `c`, row `r` (0 based), out of gridLabels' list. */
export const cellLabels = (labels: PlaceLabel[], c: number, r: number): PlaceLabel[] => [labels[c], labels[COLS + r]];

/**
 * The row and column numbers that the beam passes over: where it leaves the pond, it shoots on across the water
 * over that row's or column's number. Every number stands on a solid disc in the scene, so the glow can't show
 * through these.
 */
export function labelsUnderBeam(path: BeamPath, labels: PlaceLabel[]): PlaceLabel[] {
  const near = ([x, , z]: [number, number, number]) => {
    for (let i = 1; i < path.pts.length; i++) {
      const [ax, az] = path.pts[i - 1];
      const [bx, bz] = path.pts[i];
      const len2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2));
      if (Math.hypot(x - (ax + (bx - ax) * k), z - (az + (bz - az) * k)) < UNDER_BEAM) return true;
    }
    return false;
  };
  return labels.filter((l) => near(l.position));
}

/** How much of the new beam is the same as the old one (so only the changed part regrows). */
export function sharedLength(a: BeamPath, b: BeamPath) {
  let d = 0;
  for (let i = 1; i < Math.min(a.pts.length, b.pts.length); i++) {
    const [a0, a1] = [a.pts[i - 1], a.pts[i]];
    const [b0, b1] = [b.pts[i - 1], b.pts[i]];
    if (a0[0] !== b0[0] || a0[1] !== b0[1]) return d;
    if (a1[0] === b1[0] && a1[1] === b1[1]) {
      d = b.dist[i];
      continue;
    }
    // Same start: if they head the same way, they share the shorter part.
    const da = [Math.sign(a1[0] - a0[0]), Math.sign(a1[1] - a0[1])];
    const db = [Math.sign(b1[0] - b0[0]), Math.sign(b1[1] - b0[1])];
    if (da[0] === db[0] && da[1] === db[1]) return b.dist[i - 1] + Math.min(a.dist[i] - a.dist[i - 1], b.dist[i] - b.dist[i - 1]);
    return d;
  }
  return d;
}

/** Point at distance `d` along the beam. */
export function pointAt(p: BeamPath, d: number, out: THREE_V2 = [0, 0]): THREE_V2 {
  if (p.pts.length === 0) return out;
  for (let i = 1; i < p.pts.length; i++) {
    if (d <= p.dist[i] || i === p.pts.length - 1) {
      const seg = p.dist[i] - p.dist[i - 1] || 1;
      const k = Math.min(1, Math.max(0, (d - p.dist[i - 1]) / seg));
      out[0] = p.pts[i - 1][0] + (p.pts[i][0] - p.pts[i - 1][0]) * k;
      out[1] = p.pts[i - 1][1] + (p.pts[i][1] - p.pts[i - 1][1]) * k;
      return out;
    }
  }
  return out;
}
