import { HINT_MARK, HINT_NAMED, HINT_SPARE, HINT_SWELL, PLACE_LABEL } from '@riddle/props';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boardBoxes, GROUND_SHARE, heldBy, namedBoxes, STAND_MOST, takesTap, type StageView } from './hintNamed';

/** A stage 800 by 400 on the page, seen straight from the front, 10 away: one unit of the scene is 60 pixels there. */
function stage(): StageView & { scene: THREE.Scene } {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(2 * THREE.MathUtils.radToDeg(Math.atan(400 / 60 / 2 / 10)), 2, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }) } as unknown as HTMLCanvasElement;
  return { scene, camera, canvas };
}

/** A flat mark, one unit wide, facing the camera, with its middle at (x, y). */
function mark(x: number, y: number, userData: Record<string, unknown> = {}, name = HINT_MARK) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
  mesh.name = name;
  mesh.position.set(x, y, 0);
  mesh.userData = userData;
  return mesh;
}

const round = (b: { left: number; top: number; right: number; bottom: number }) => ({ left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) });

describe('namedBoxes', () => {
  it('gives each of Hint\'s marks as a box on the page, at the top of its swell', () => {
    const s = stage();
    s.scene.add(mark(1, 1));
    s.scene.updateMatrixWorld(true);
    const half = 30 * (1 + HINT_SWELL);
    expect(namedBoxes(s, []).map(round)).toEqual([round({ left: 460 - half, right: 460 + half, top: 140 - half, bottom: 140 + half })]);
  });

  it('holds still while the mark pulses', () => {
    const s = stage();
    const m = mark(0, 0);
    s.scene.add(m);
    m.scale.setScalar(0.92);
    s.scene.updateMatrixWorld(true);
    const small = namedBoxes(s, []);
    m.scale.setScalar(1.08);
    s.scene.updateMatrixWorld(true);
    expect(namedBoxes(s, [])).toEqual(small);
  });

  it('leaves out a ring that marks a pick, a mark that is hidden, and one behind the camera', () => {
    const s = stage();
    const hidden = new THREE.Group();
    hidden.visible = false;
    hidden.add(mark(0, 0));
    s.scene.add(mark(-2, 0, { hintOwn: false }), hidden, mark(0, 0).translateZ(20));
    s.scene.updateMatrixWorld(true);
    expect(namedBoxes(s, [])).toEqual([]);
  });

  it('counts what stands in a ring on the ground: a column over it, no higher than the most', () => {
    const s = stage();
    // A ring lying on the ground (turned as HintRing turns it), seen from the front: a thin line on the page.
    const ring = mark(0, -1, { hintOwn: true, stands: true });
    ring.rotation.x = -Math.PI / 2;
    const wide = mark(3, -1, { hintOwn: true, stands: true });
    wide.rotation.x = -Math.PI / 2;
    wide.geometry = new THREE.PlaneGeometry(4, 4);
    s.scene.add(ring, wide);
    s.scene.updateMatrixWorld(true);
    const [small, big] = namedBoxes(s, []);
    // Its foot is on the ground, 60 pixels under the middle of the page; its column is twice its radius high.
    expect(small.bottom).toBeGreaterThan(255);
    expect(small.bottom).toBeLessThan(266);
    expect(small.top).toBeLessThan(260 - 55);
    expect(small.top).toBeGreaterThan(260 - 70);
    // A wide ring's column stops at the most: 1.6 units is 96 pixels at the ring's middle, a little more at its near edge.
    expect(STAND_MOST).toBe(1.6);
    expect(big.top).toBeGreaterThan(260 - 135);
    expect(big.top).toBeLessThan(260 - 90);
  });

  it('counts no column over a ring that stands upright round a thing', () => {
    const s = stage();
    // Level 35's ring round a lantern: it faces the player, and its third way points at the camera, not up.
    s.scene.add(mark(1, 1, { hintOwn: true, stands: true }));
    s.scene.updateMatrixWorld(true);
    const half = 30 * (1 + HINT_SWELL);
    expect(namedBoxes(s, []).map(round)).toEqual([round({ left: 460 - half, right: 460 + half, top: 140 - half, bottom: 140 + half })]);
  });

  it('takes the board numbers the words name, and tells a row from a column of the same number', () => {
    const s = stage();
    const label = (x: number, y: number, text: string, word?: string) => mark(x, y, { text, word }, PLACE_LABEL);
    s.scene.add(label(-3, 1, '5', 'column'), label(3, -1, '5', 'row'), label(3, 1, '1', 'row'), label(-3, -1, '1', 'column'), label(0, 0, 'D'), label(0, 1.5, '4'));
    s.scene.updateMatrixWorld(true);
    const at = (x: number, y: number) => ({ left: Math.round(400 + x * 60 - 28.2), right: Math.round(400 + x * 60 + 28.2), top: Math.round(200 - y * 60 - 28.2), bottom: Math.round(200 - y * 60 + 28.2) });
    expect(
      namedBoxes(s, [
        { word: 'row', name: '1' },
        { word: 'column', name: '5' },
      ]).map(round),
    ).toEqual([at(-3, 1), at(3, 1)]);
    // A board that paints each name once says no word: the name alone picks its label.
    expect(namedBoxes(s, [{ word: 'column', name: 'D' }, { word: 'burrow', name: '4' }]).map(round)).toEqual([at(0, 0), at(0, 1.5)]);
    expect(namedBoxes(s, [])).toEqual([]);
  });

  it('takes the whole card of every number the words don\'t name, as a spare piece, on a board that asks for it', () => {
    const s = stage();
    // Level 34's burrows: labels one unit across that say `spare` (PlaceLabels' `spare`), and one that doesn't.
    const label = (x: number, y: number, text: string, spare?: boolean) => mark(x, y, { text, spare }, PLACE_LABEL);
    const hidden = new THREE.Group();
    hidden.visible = false;
    hidden.add(label(-1, -1, '9', true));
    s.scene.add(label(-3, 1, '1', true), label(3, -1, '2', true), label(0, 0, '3'), hidden);
    s.scene.updateMatrixWorld(true);
    const card = (x: number, y: number) => ({ left: 400 + x * 60 - 30, right: 400 + x * 60 + 30, top: 200 - y * 60 - 30, bottom: 200 - y * 60 + 30 });
    const disc = (x: number, y: number) => ({ left: Math.round(400 + x * 60 - 28.2), right: Math.round(400 + x * 60 + 28.2), top: Math.round(200 - y * 60 - 28.2), bottom: Math.round(200 - y * 60 + 28.2) });
    // Named, a number is a named thing by its disc, as on any board; not named, by its whole card, marked `spare`.
    const boxes = namedBoxes(s, [{ word: 'burrow', name: '1' }]);
    expect(boxes.map(round)).toEqual([disc(-3, 1), card(3, -1)]);
    expect(boxes.map((b) => !!b.spare)).toEqual([false, true]);
    // A label that doesn't say `spare` and isn't named counts for nothing, as before; nor does a hidden one.
    expect(namedBoxes(s, []).map(round)).toEqual([card(-3, 1), card(3, -1)]);
  });

  it('takes the box a level gives for a thing the words name that Hint draws no mark on', () => {
    const s = stage();
    // Level 8's flask to pour into: a box one unit wide and two high, standing at (2, 0), as HintNamed gives it.
    const named = (size: [number, number, number] | undefined, x: number, y: number) => {
      const g = new THREE.Group();
      g.name = HINT_NAMED;
      g.position.set(x, y, 0);
      if (size) g.userData = { size };
      return g;
    };
    const flask = named([1, 2, 0], 2, 0);
    const hidden = new THREE.Group();
    hidden.visible = false;
    hidden.add(named([1, 1, 0], -2, 0));
    s.scene.add(flask, hidden, named(undefined, 0, 0), named([1, 1, 0], 0, 0).translateZ(20));
    s.scene.updateMatrixWorld(true);
    // One that is hidden, one that gives no box and one behind the camera are left out.
    expect(namedBoxes(s, []).map(round)).toEqual([{ left: 490, right: 550, top: 140, bottom: 260 }]);
    // Put somewhere else since the last frame was drawn: it counts where it is now, under its parent's place.
    flask.position.set(-2, 1, 0);
    expect(namedBoxes(s, []).map(round)).toEqual([{ left: 250, right: 310, top: 80, bottom: 200 }]);
    // A level's own box says so, for the place that keeps off Hint's marks at the least (hintPlace.ts, `sparings`).
    expect(namedBoxes(s, []).map((b) => b.given)).toEqual([true]);
    // Hint's own marks count beside it.
    s.scene.add(mark(1, 1));
    s.scene.updateMatrixWorld(true);
    expect(namedBoxes(s, [])).toHaveLength(2);
    expect(namedBoxes(s, []).map((b) => !!b.given).sort()).toEqual([false, true]);
  });
  it('takes the box a level gives round pieces its words don\'t name, marked as such and not as a named thing', () => {
    const s = stage();
    // Level 22's stack: a drum two units across and four high at (0, 1), as HintSpare gives it, and a named pancake in it.
    const spare = new THREE.Group();
    spare.name = HINT_SPARE;
    spare.position.set(0, 1, 0);
    spare.userData = { size: [2, 4, 2], round: true };
    const named = new THREE.Group();
    named.name = HINT_NAMED;
    named.position.set(0, 2, 0);
    named.userData = { size: [2, 1, 0] };
    s.scene.add(spare, named);
    s.scene.updateMatrixWorld(true);
    const boxes = namedBoxes(s, []);
    // The drum's sides are where its widest points are, a unit out at its middle depth; its top and foot are its near
    // rim's, nearer the camera and so further out.
    expect(boxes.map(round)).toEqual([
      { left: 340, right: 460, top: 0, bottom: 267 },
      { left: 340, right: 460, top: 50, bottom: 110 },
    ]);
    // A box of the same size reaches further out at its sides, by its near corners: the drum keeps to the round.
    spare.userData = { size: [2, 4, 2] };
    expect(round(namedBoxes(s, [])[0])).toEqual({ left: 333, right: 467, top: 0, bottom: 267 });
    // A narrower foot, a unit across, reaches less far down: its near rim is half a unit nearer, not a whole one.
    spare.userData = { size: [2, 4, 2], round: true, foot: 1 };
    expect(round(namedBoxes(s, [])[0])).toEqual({ left: 340, right: 460, top: 0, bottom: 263 });
    spare.userData = { size: [2, 4, 2], round: true };
    // The spare box is no named thing: it says `spare`, never `given`, and the named one never `spare`.
    expect(boxes.map((b) => [!!b.spare, !!b.given])).toEqual([
      [true, false],
      [false, true],
    ]);
    // Hidden, it is left out like any other.
    spare.visible = false;
    expect(namedBoxes(s, []).filter((b) => b.spare)).toEqual([]);
  });
});

describe('boardBoxes', () => {
  /** A piece the player taps: a group holding a drawn box one unit across and an unseen tap shape round it. */
  function piece(x: number, y: number, hit = 1.5) {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0), new THREE.MeshBasicMaterial()));
    const shape = new THREE.Mesh(new THREE.PlaneGeometry(hit, hit), new THREE.MeshBasicMaterial());
    shape.visible = false;
    g.add(shape);
    return g;
  }

  it('gives a box round each thing that takes a tap, its unseen tap shape too, and each number\'s card, all spare', () => {
    const s = stage();
    const a = piece(-2, 0);
    const b = piece(2, 1);
    const label = mark(0, -2, { text: '3' }, PLACE_LABEL);
    s.scene.add(a, b, label);
    s.scene.updateMatrixWorld(true);
    const boxes = boardBoxes({ ...s, taps: () => [a, b] });
    expect(boxes.map(round)).toEqual([
      { left: 235, right: 325, top: 155, bottom: 245 },
      { left: 475, right: 565, top: 95, bottom: 185 },
      { left: 370, right: 430, top: 290, bottom: 350 },
    ]);
    expect(boxes.every((x) => x.spare && !x.given)).toBe(true);
  });

  it('leaves out a piece put away, Hint\'s own mark in a piece, and the ground under everything', () => {
    const s = stage();
    const away = new THREE.Group();
    away.visible = false;
    const gone = piece(0, 0);
    away.add(gone);
    const ringed = piece(-2, 0, 1);
    ringed.add(mark(0, 0, {}, HINT_MARK).translateX(3));
    // The ground: a tap catcher over more than GROUND_SHARE of the canvas (800 by 400, 13.3 by 6.7 units).
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(13, 6.5), new THREE.MeshBasicMaterial());
    s.scene.add(away, ringed, ground);
    s.scene.updateMatrixWorld(true);
    expect(GROUND_SHARE).toBeLessThan(1);
    expect(boardBoxes({ ...s, taps: () => [gone, ringed, ground] }).map(round)).toEqual([{ left: 250, right: 310, top: 170, bottom: 230 }]);
  });

  it('is asked for by namedBoxes only on `board`, and counted with the pieces a level gives of its own', () => {
    const s = stage();
    const a = piece(-2, 0);
    s.scene.add(a, mark(2, 0));
    s.scene.updateMatrixWorld(true);
    const view = { ...s, taps: () => [a] };
    // The standard size: the hint's own mark alone, as before.
    expect(namedBoxes(view, []).map((b) => !!b.spare)).toEqual([false]);
    expect(namedBoxes(view, [], true).map((b) => !!b.spare)).toEqual([false, true]);
    // A level that says where its pieces are (a HintSpare) has its board measured all the same, its own box with it.
    const own = new THREE.Group();
    own.name = HINT_SPARE;
    own.userData = { size: [1, 1, 1], round: true };
    own.position.set(0, 2, 0);
    s.scene.add(own);
    s.scene.updateMatrixWorld(true);
    expect(namedBoxes(view, [], true).filter((b) => b.spare)).toHaveLength(2);
    expect(namedBoxes(view, [], true).filter((b) => b.measured)).toHaveLength(1);
    expect(namedBoxes(view, []).filter((b) => b.spare)).toHaveLength(1);
    // One the measured board already holds (a drum round the piece the player taps) is left out: no piece counts twice.
    const same = new THREE.Group();
    same.name = HINT_SPARE;
    same.userData = { size: [0.5, 0.5, 0.5], round: true };
    same.position.set(-2, 0, 0);
    s.scene.add(same);
    s.scene.updateMatrixWorld(true);
    expect(namedBoxes(view, [], true).filter((b) => b.spare)).toHaveLength(2);
    expect(namedBoxes(view, []).filter((b) => b.spare)).toHaveLength(2);
  });

  it('takes a box as held by a measured one where that one holds most of it (`heldBy`)', () => {
    const b = { left: 0, top: 0, right: 100, bottom: 100 };
    expect(heldBy(b, { left: -10, top: -10, right: 110, bottom: 110 })).toBe(true);
    expect(heldBy(b, { left: 10, top: 0, right: 110, bottom: 100 })).toBe(true);
    expect(heldBy(b, { left: 50, top: 0, right: 150, bottom: 100 })).toBe(false);
    expect(heldBy(b, { left: 200, top: 0, right: 300, bottom: 100 })).toBe(false);
  });

  it('holds still while a ring in a piece spins: once seen to turn, it counts as the ball round it', () => {
    const s = stage();
    const p = piece(0, 0, 1);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial());
    p.add(ring);
    s.scene.add(p);
    const view = { ...s, taps: () => [p] };
    const at = (turn: number) => {
      ring.rotation.z = turn;
      s.scene.updateMatrixWorld(true);
      return boardBoxes(view).map(round);
    };
    at(0);
    const turned = [0.3, 0.8, 1.2, 2].map(at);
    expect(new Set(turned.map((b) => JSON.stringify(b))).size).toBe(1);
  });

  it('counts a piece inside another once, leaves out one that only answers a hover, and one that reaches far off', () => {
    const s = stage();
    const outer = piece(-2, 0, 1);
    const inner = piece(0, 0, 1);
    outer.add(inner);
    const river = new THREE.Mesh(new THREE.PlaneGeometry(40, 1), new THREE.MeshBasicMaterial());
    river.position.set(0, -2, 0);
    s.scene.add(outer, river);
    s.scene.updateMatrixWorld(true);
    expect(boardBoxes({ ...s, taps: () => [outer, inner, river] })).toHaveLength(1);
    const hover = piece(2, 0);
    (hover as unknown as { __r3f: unknown }).__r3f = { handlers: { onPointerOver: () => {} } };
    const tap = piece(2, 0);
    (tap as unknown as { __r3f: unknown }).__r3f = { handlers: { onPointerOver: () => {}, onClick: () => {} } };
    expect([takesTap(hover), takesTap(tap)]).toEqual([false, true]);
  });
});
