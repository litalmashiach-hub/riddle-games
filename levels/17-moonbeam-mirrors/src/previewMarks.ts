import * as THREE from 'three';

/**
 * The marks of the dotted look-ahead lines (Preview.tsx), in levels 17 and 26.
 *
 * A path that stays safe is drawn as small round lilac dots. A path that would wake the toad is drawn as small ✕
 * marks: a pink ✕ inside a dark ✕ a little larger, so each mark has a dark edge all round. Pink and lilac look nearly
 * the same to red-green colour-blind players, so the two differ by shape (a round dot, a cross) and by brightness
 * (the toad's marks carry a dark edge that the safe dots lack), and not by colour alone. They read apart in grayscale
 * too.
 */

/** A safe dot: a small round bead. */
export const SAFE_DOT = { color: '#dcd6ff', radius: 0.045 } as const;
/** Gap between the dots of a safe path. */
export const SAFE_GAP = 0.24;

/**
 * A mark on a path to the toad. `reach` is how far each arm's tip lies from the middle, `arm` the width of the
 * pink arm, `edge` the dark border's width round it. The marks are spaced wider than the dots, so each ✕ has room.
 */
export const TOAD_MARK = { color: '#ff8a8a', edge: '#3a0718', reach: 0.085, arm: 0.034, edgeWidth: 0.016 } as const;
/** Gap between the marks of a path to the toad. */
export const TOAD_GAP = 0.3;

/**
 * The outline of an ✕ in the XY plane, centred on the origin: two bars of width `arm` crossing at right angles,
 * turned 45°, each tip `reach` from the middle along its bar. One outline with no overlap, so a see-through
 * material is drawn once at the crossing and not twice.
 */
export function crossShape(reach: number, arm: number): THREE.Shape {
  const a = arm / 2;
  const h = reach;
  // A plus sign, then turned 45°.
  const plus: [number, number][] = [
    [a, a], [a, h], [-a, h], [-a, a], [-h, a], [-h, -a],
    [-a, -a], [-a, -h], [a, -h], [a, -a], [h, -a], [h, a],
  ];
  const c = Math.SQRT1_2;
  const pts = plus.map(([x, y]) => new THREE.Vector2(c * x - c * y, c * x + c * y));
  return new THREE.Shape(pts);
}

/** The pink ✕ of a toad mark, facing +Z. */
export function toadMarkGeometry(): THREE.BufferGeometry {
  return new THREE.ShapeGeometry(crossShape(TOAD_MARK.reach, TOAD_MARK.arm));
}

/** The dark ✕ drawn just behind the pink one, wider by the edge on every side. */
export function toadEdgeGeometry(): THREE.BufferGeometry {
  const e = TOAD_MARK.edgeWidth;
  // Along the bar the tip grows by the edge; across it, the bar by the edge on each side.
  return new THREE.ShapeGeometry(crossShape(TOAD_MARK.reach + e, TOAD_MARK.arm + 2 * e));
}

/** A safe dot. */
export function safeDotGeometry(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(SAFE_DOT.radius, 8, 6);
}

/** sRGB relative luminance of a colour, 0 to 1. */
export function luminance(hex: string): number {
  const c = new THREE.Color(hex);
  // THREE.Color keeps linear values when colour management is on (the default).
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}
