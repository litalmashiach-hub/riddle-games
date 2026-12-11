import { HINT_MARK, HINT_NAMED, HINT_SPARE, HINT_SWELL, PLACE_LABEL } from '@riddle/props';
import * as THREE from 'three';
import type { Box, NamedBox } from './hintPlace';
import type { PlaceName } from './placeNames';

/**
 * What a hint names, as boxes on the page: the hint's words must never lie over them (hintPlace.ts, `seatClear`).
 *
 * - Hint's own marks in the scene: every mesh named HINT_MARK (the gold ring, the halo, a level's own band), bar
 *   the rings a level draws in another colour for a pick (`userData.hintOwn === false`, set by HintRing).
 * - What stands in a ring on the ground: the crystal, the jug, the sheep. The ring lies at its feet, so a toast
 *   that only kept off the ring would sit on the thing itself. A ring that says it lies on the ground
 *   (`userData.stands`, and it does lie flat) counts with a column over it, twice its radius high and no higher
 *   than `STAND_MOST`.
 * - The board's painted numbers and letters that the hint's words name ("row 1, column 5", "burrow 4", "D1"):
 *   every PLACE_LABEL whose text is one of `names`. On a board whose rows and columns are both numbered, the
 *   labels say which they are (`userData.word`), so "row 1, column 5" picks two labels and not four.
 * - What the words name that Hint draws no mark on: the flask a pour goes into ("Pour the 8 L flask into the 5 L
 *   flask" rings the 8 L flask only), the pillar a cog goes to. The level says where it is with a `HintNamed`
 *   (packages/props): every object named HINT_NAMED counts with the box it gives (`userData.size`).
 *
 * A mark's pulse is left out: each mark counts at the largest it swells to, so its box holds still.
 *
 * With them, marked `spare`, the boxes a level gives round pieces its words don't name but asks them to keep off
 * all the same (a `HintSpare`: level 22's stack, level 29's board), and the cards of a board's numbers the words
 * don't name where its labels ask for that (PlaceLabels' `spare`: level 34's burrows). Those are no part of what the hint names: the
 * toast keeps off them where a place allows it (hintPlace.ts, `seatSpare`).
 */

/** The scene as the toast needs it: read from inside the canvas (PlayScreen's HintEyes). */
export interface StageView {
  scene: THREE.Object3D;
  camera: THREE.Camera;
  canvas: HTMLCanvasElement;
  /**
   * The things in the scene that take a tap or a touch: each object the renderer's events reach (react-three-fiber's
   * own list of them, `internal.interaction`). The board as `boardBoxes` measures it.
   */
  taps?: () => THREE.Object3D[];
}

/** A ring on the ground stands for what stands in it, up to this high, in the scene's units. */
export const STAND_MOST = 1.6;
/** How high that is, in the ring's own radius. */
export const STAND_RADII = 2;

/** A ring counts as lying on the ground when its own third way points this much upward (1 is straight up). */
const FLAT = 0.7;

/** How many points of each rim of a round box (a `HintSpare`) are taken: its page box is within 2 % of the round's. */
const RIM = 16;

/** A label's painted disc, from the middle of its card (PlaceLabels paints it 3 of 96 pixels in from the edge). */
const DISC = 0.47;

/** A label's whole card (1 across), corner to corner: what a board's numbers that the words keep off take up. */
const CARD: [number, number, number][] = [
  [-0.5, -0.5, 0],
  [0.5, -0.5, 0],
  [0.5, 0.5, 0],
  [-0.5, 0.5, 0],
];

const local = new THREE.Matrix4();
const world = new THREE.Matrix4();
const swell = new THREE.Vector3(1 + HINT_SWELL, 1 + HINT_SWELL, 1 + HINT_SWELL);
const v = new THREE.Vector3();
const up = new THREE.Vector3();

const shown = (o: THREE.Object3D) => {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) if (!n.visible) return false;
  return true;
};

/** The box on the page of `points`, given in the space of `matrix`. Null when one of them is behind the camera. */
function pageBox(points: [number, number, number][], matrix: THREE.Matrix4, camera: THREE.Camera, page: DOMRect): Box | null {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [x, y, z] of points) {
    v.set(x, y, z).applyMatrix4(matrix).project(camera);
    if (v.z > 1 || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
    const px = page.left + ((v.x + 1) / 2) * page.width;
    const py = page.top + ((1 - v.y) / 2) * page.height;
    box.left = Math.min(box.left, px);
    box.right = Math.max(box.right, px);
    box.top = Math.min(box.top, py);
    box.bottom = Math.max(box.bottom, py);
  }
  return box;
}

/**
 * The boxes on the page of everything the hint names now. `names` are the places its words name (placeNames.ts).
 * A box a level gives with a `HintNamed` says so (`given`): where no place clears everything, the toast still
 * keeps off Hint's own marks and the painted numbers (hintPlace.ts, `sparings`). A box a level gives with a
 * `HintSpare` says so too (`spare`): it is no named thing, only pieces kept clear of where a place allows it.
 */
export function namedBoxes(stage: StageView, names: PlaceName[], board = false): NamedBox[] {
  const { scene, camera, canvas } = stage;
  const page = canvas.getBoundingClientRect();
  if (page.width < 2 || page.height < 2) return [];
  const out: NamedBox[] = [];
  scene.traverse((o) => {
    if (o.name === HINT_NAMED || o.name === HINT_SPARE) {
      const { size, round, foot } = o.userData as { size?: [number, number, number]; round?: boolean; foot?: number };
      if (!size || !shown(o)) return;
      const [w, h, d] = size.map((n) => n / 2);
      const corners: [number, number, number][] = [];
      // An upright drum (a `HintSpare`): the rims of its top and of its foot, which may be narrower.
      if (round)
        for (const y of [-h, h]) {
          const k = y < 0 && foot ? foot / 2 / w : 1;
          for (let i = 0; i < RIM; i++) corners.push([Math.cos((i / RIM) * Math.PI * 2) * w * k, y, Math.sin((i / RIM) * Math.PI * 2) * d * k]);
        }
      else for (const x of [-w, w]) for (const y of [-h, h]) for (const z of [-d, d]) corners.push([x, y, z]);
      // Its own place under its parent's, as for a mark: a box put in the scene since the last frame was drawn
      // has no place of its own in the world yet.
      local.compose(o.position, o.quaternion, o.scale);
      if (o.parent) world.multiplyMatrices(o.parent.matrixWorld, local);
      else world.copy(local);
      const box = pageBox(corners, world, camera, page);
      if (box) out.push(o.name === HINT_SPARE ? { ...box, spare: true } : { ...box, given: true });
      return;
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (o.name !== HINT_MARK && o.name !== PLACE_LABEL) || !shown(o)) return;
    if (o.name === PLACE_LABEL) {
      const { text, word, spare } = o.userData as { text?: string; word?: string; spare?: boolean };
      if (!names.some((n) => n.name === text && (!word || word === n.word))) {
        // A number the words don't name, on a board that asks them to keep off every number (PlaceLabels' `spare`):
        // its whole card, a piece kept clear of where a place allows it.
        if (!spare) return;
        const box = pageBox(CARD, o.matrixWorld, camera, page);
        if (box) out.push({ ...box, spare: true });
        return;
      }
      const rim = Array.from({ length: 12 }, (_, i): [number, number, number] => [Math.cos((i / 12) * Math.PI * 2) * DISC, Math.sin((i / 12) * Math.PI * 2) * DISC, 0]);
      const box = pageBox(rim, o.matrixWorld, camera, page);
      if (box) out.push(box);
      return;
    }
    if (o.userData.hintOwn === false) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox!;
    // Where the mark lies, at the top of its swell: its own pulse (useHintPulse scales the mesh) is left out.
    local.compose(o.position, o.quaternion, swell);
    if (o.parent) world.multiplyMatrices(o.parent.matrixWorld, local);
    else world.copy(local);
    const points: [number, number, number][] = [];
    const xs = [bb.min.x, (bb.min.x + bb.max.x) / 2, bb.max.x];
    const ys = [bb.min.y, (bb.min.y + bb.max.y) / 2, bb.max.y];
    for (const x of xs) for (const y of ys) for (const z of [bb.min.z, bb.max.z]) points.push([x, y, z]);
    // A ring lies in its own flat, its third way pointing up from the ground: the column over it. A ring that
    // stands upright round a thing (level 35's lantern) has nothing standing in it that way.
    if (o.userData.stands && up.set(0, 0, 1).transformDirection(world).y > FLAT) {
      const radius = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y) / 2;
      const up = Math.min(STAND_RADII * radius, STAND_MOST) / (1 + HINT_SWELL);
      for (const x of xs) for (const y of ys) points.push([x, y, up]);
    }
    const box = pageBox(points, world, camera, page);
    if (box) out.push(box);
  });
  // The board as measured (`boardBoxes`), where it is asked for and the level gives no pieces of its own.
  if (board && !out.some((b) => b.spare)) out.push(...boardBoxes(stage));
  return out;
}

/** A box that reaches over more of the page than this share is no piece but the ground the pieces stand on. */
export const GROUND_SHARE = 0.6;

/**
 * The board, measured: a box on the page round each thing in the scene the player taps (every mesh in it, its unseen
 * tap shape too, corner to corner), and the whole card of each of the board's painted numbers and letters
 * (PLACE_LABEL), each marked `spare`. The hint's words keep off them where a place allows it, as they keep off a
 * level's `HintSpare` (hintPlace.ts, `seatSpare`), and else cover the least of them.
 *
 * At the largest text sizes on an iPhone the toast at the bottom lay over the board's front: the jug in level 3, the
 * ice hole in levels 15 and 24, the front crystals and their column numbers in 17 and 26, the islets in 20, both blue
 * crickets in 21, the stumps in 33. A level that says itself where its pieces are (a `HintSpare`, or labels that say
 * `spare`: levels 18, 22, 27, 29 and 34) keeps its own say: `namedBoxes` asks for these only where it found none.
 *
 * A thing that reaches over more than `GROUND_SHARE` of the canvas is left out: what takes a tap there is the ground
 * under everything, not a piece beside which the words could stand. Level 15's ice, a little under half of a small
 * iPhone's screen, is the board itself and counts.
 */
export function boardBoxes(stage: StageView): NamedBox[] {
  const { camera, canvas, taps } = stage;
  const page = canvas.getBoundingClientRect();
  if (!taps || page.width < 2 || page.height < 2) return [];
  const out: NamedBox[] = [];
  for (const o of taps()) {
    // A piece put away (its group hidden) takes no taps the player can see; its own unseen tap shape still counts.
    if (o.parent && !shown(o.parent)) continue;
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry || m.name === HINT_MARK) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox!;
      if (bb.isEmpty()) return;
      const points: [number, number, number][] = [];
      for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) points.push([x, y, z]);
      const b = pageBox(points, m.matrixWorld, camera, page);
      if (!b) return;
      box.left = Math.min(box.left, b.left);
      box.top = Math.min(box.top, b.top);
      box.right = Math.max(box.right, b.right);
      box.bottom = Math.max(box.bottom, b.bottom);
    });
    if (!Number.isFinite(box.left)) continue;
    const onCanvas = { left: Math.max(box.left, page.left), top: Math.max(box.top, page.top), right: Math.min(box.right, page.left + page.width), bottom: Math.min(box.bottom, page.top + page.height) };
    const area = Math.max(0, onCanvas.right - onCanvas.left) * Math.max(0, onCanvas.bottom - onCanvas.top);
    if (area <= 0 || area > GROUND_SHARE * page.width * page.height) continue;
    out.push({ ...box, spare: true });
  }
  stage.scene.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh || o.name !== PLACE_LABEL || !shown(o)) return;
    const box = pageBox(CARD, o.matrixWorld, camera, page);
    if (box) out.push({ ...box, spare: true });
  });
  return out;
}
