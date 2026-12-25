import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

/**
 * Hint's marks, read without drawing them: with React's hooks and the frame loop stood in for,
 * `HintRing` and `HintHalo` are plain functions that return their meshes.
 */
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useRef: (v: unknown = null) => ({ current: v }),
  useMemo: (f: () => unknown) => f(),
}));
vi.mock('@react-three/fiber', () => ({ useFrame: () => {} }));

import { HintHalo } from './HintHalo';
import { dashedBandGeometry, edgedBandGeometry, HintRing } from './HintRing';
import { HINT_EDGE, HINT_GOLD, HINT_LABEL_STYLE, PICK_DASH_MIN, RING_OPACITY, haloBands, hintLabelReach, pickDashes, ringBands } from './hintMark';

interface El {
  type: unknown;
  props: Record<string, any>;
}
function walk(node: unknown, out: El[] = []) {
  if (Array.isArray(node)) for (const n of node) walk(n, out);
  else if (node && typeof node === 'object' && 'props' in node) {
    out.push(node as El);
    walk((node as El).props.children, out);
  }
  return out;
}
const meshesOf = (node: unknown) => walk(node).filter((el) => el.type === 'mesh');
const materialOf = (mesh: El) => walk(mesh.props.children).find((el) => el.type === 'meshBasicMaterial')!;

/** The radii the levels ask for, from a seated rider's ring to the ring round a tower. */
const RADII = [0.36, 0.4, 0.42, 0.45, 0.5, 0.55, 0.6, 0.66, 0.82, 0.95, 1.02, 1.3, 1.4, 1.45, 1.5];

/** How far from the middle each colour of a band's geometry reaches. */
function reach(geometry: THREE.BufferGeometry) {
  const pos = geometry.getAttribute('position');
  const col = geometry.getAttribute('color');
  const out = new Map<string, { from: number; to: number }>();
  for (let i = 0; i < pos.count; i++) {
    const hex = '#' + new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHexString();
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    const seen = out.get(hex) ?? { from: Infinity, to: 0 };
    out.set(hex, { from: Math.min(seen.from, r), to: Math.max(seen.to, r) });
  }
  return out;
}

describe("the hint ring's band", () => {
  it('is never thinner than 0.15, and a small ring is at least as wide as it was', () => {
    for (const r of RADII) {
      const b = ringBands(r);
      // As it was: a band from 78% of the radius to the radius, 2 to 4 points wide round a figure on an iPhone.
      expect(b.outer - b.inner, `radius ${r}`).toBeGreaterThanOrEqual(0.15 - 1e-9);
      expect(b.outer - b.inner, `radius ${r}`).toBeGreaterThanOrEqual(r * 0.22 - 1e-9);
    }
  });

  it('covers no more of what it is drawn around than before', () => {
    for (const r of RADII) {
      const b = ringBands(r);
      expect(b.inner, `radius ${r}`).toBeCloseTo(r * 0.78, 9);
      // The dark edge inside is thin: under a tenth of the radius.
      expect(b.edge, `radius ${r}`).toBeLessThan(r * 0.1);
    }
  });

  it('a wide ring keeps its size', () => {
    for (const r of RADII.filter((x) => x >= 0.7)) expect(ringBands(r).outer, `radius ${r}`).toBeCloseTo(r, 9);
  });

  it('never fades away', () => {
    // As it was, the ring swung between 0.40 and 0.90, and at its low point it was nearly gone on a pale table.
    expect(RING_OPACITY.low).toBeGreaterThanOrEqual(0.8);
    expect(RING_OPACITY.high).toBeLessThanOrEqual(1);
  });

  it('has a dark edge on both sides of the colour, so it does not rest on colour alone', () => {
    for (const [name, bands, color] of [
      ['ring', ringBands(0.5), HINT_GOLD],
      ['ring in another colour', ringBands(0.82), '#7ee0b0'],
      ['halo', haloBands(0.46), HINT_GOLD],
    ] as const) {
      const seen = reach(edgedBandGeometry(bands.inner, bands.outer, bands.edge, color));
      const fill = seen.get(color)!;
      const edge = seen.get(HINT_EDGE)!;
      expect([...seen.keys()].sort(), name).toEqual([HINT_EDGE, color].sort());
      expect(fill.from, name).toBeCloseTo(bands.inner, 5);
      expect(fill.to, name).toBeCloseTo(bands.outer, 5);
      // Three decimals: the edge is drawn a hair wider at the corners of the 48 straight pieces a round band is made of.
      expect(edge.from, name).toBeCloseTo(bands.inner - bands.edge, 3);
      expect(edge.to, name).toBeCloseTo(bands.outer + bands.edge, 3);
    }
  });

  it('with four corners it is a square whose dark edge is as wide along its sides', () => {
    const seen = reach(edgedBandGeometry(0.43, 0.56, 0.035, HINT_GOLD, 4, Math.PI / 4));
    // Corners lie further out than the sides by 1 / cos(45 degrees).
    expect(seen.get(HINT_EDGE)!.to).toBeCloseTo(0.56 + 0.035 * Math.SQRT2, 5);
  });
});

/**
 * What a ring's geometry draws at a point of its flat plane: the colour of the piece there, or null for nothing.
 * A ray straight down through the point, as the camera would see it from above.
 */
function colourAt(geometry: THREE.BufferGeometry, x: number, y: number): string | null {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.updateMatrixWorld();
  const hits: THREE.Intersection[] = [];
  THREE.Mesh.prototype.raycast.call(mesh, new THREE.Raycaster(new THREE.Vector3(x, y, 5), new THREE.Vector3(0, 0, -1)), hits);
  if (!hits.length) return null;
  const col = geometry.getAttribute('color');
  const i = hits[0].face!.a;
  return '#' + new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHexString();
}

/** Walk once round the middle of a ring's band, in small steps: what each step shows, run together. */
function roundTheMiddle(ring: El, radius: number, steps = 720) {
  const b = ringBands(radius);
  const mid = (b.inner + b.outer) / 2;
  const geometry = ring.props.geometry as THREE.BufferGeometry;
  const runs: { colour: string | null; length: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2 + 1e-4;
    const colour = colourAt(geometry, Math.cos(a) * mid, Math.sin(a) * mid);
    const last = runs[runs.length - 1];
    if (last && last.colour === colour) last.length += (Math.PI * 2 * mid) / steps;
    else runs.push({ colour, length: (Math.PI * 2 * mid) / steps });
  }
  // The walk starts in the middle of a run: join its two ends.
  if (runs.length > 1 && runs[0].colour === runs[runs.length - 1].colour) runs[0].length += runs.pop()!.length;
  return runs;
}

describe("a picked ring and Hint's ring differ by shape, not by colour alone", () => {
  // The rings the levels draw for a pick: green round a jug, a seat or a bunny's burrow (levels 1 to 3, 5 to 11, 34).
  const PICKS = [
    { level: 'boat seat (1, 2, 6, 7, 9, 11)', radius: 0.45, color: '#7ee0b0' },
    { level: 'raft seat (11)', radius: 0.36, color: '#7ee0b0' },
    { level: 'jug (3)', radius: 0.62, color: '#7ee0b0' },
    { level: 'bank (5)', radius: 0.7, color: '#7ee0b0' },
    { level: 'flask (8)', radius: 0.82, color: '#7ee0b0' },
    { level: 'pillar (10)', radius: 1.25, color: '#7ee0b0' },
    { level: 'burrow (34)', radius: 0.48, color: '#7ee08a' },
  ];

  it("Hint's gold ring is whole: its colour runs all the way round", () => {
    for (const radius of [0.52, 0.55, 0.6, 0.95, 1.4]) {
      const ring = meshesOf(HintRing({ position: [0, 0, 0], radius }))[0];
      expect(ring.props.userData).toMatchObject({ hintOwn: true, dashed: false });
      expect(roundTheMiddle(ring, radius), `radius ${radius}`).toEqual([{ colour: HINT_GOLD, length: expect.any(Number) }]);
    }
  });

  it('a ring Hint wears in another colour (level 12) is whole too', () => {
    const ring = meshesOf(HintRing({ position: [0, 0, 0], radius: 0.4, color: '#7ec8ff', hint: true }))[0];
    expect(ring.props.userData).toMatchObject({ hintOwn: true, dashed: false });
    expect(roundTheMiddle(ring, 0.4)).toHaveLength(1);
  });

  it('a picked ring is broken into pieces with open gaps, each piece dark-edged at both ends', () => {
    for (const { level, radius, color } of PICKS) {
      const ring = meshesOf(HintRing({ position: [0, 0, 0], radius, color }))[0];
      expect(ring.props.userData, level).toMatchObject({ hintOwn: false, dashed: true });
      const runs = roundTheMiddle(ring, radius);
      const pieces = runs.filter((r) => r.colour === color);
      const gaps = runs.filter((r) => r.colour === null);
      expect(pieces.length, level).toBe(pickDashes(radius).count);
      expect(pieces.length, level).toBeGreaterThanOrEqual(PICK_DASH_MIN);
      expect(gaps.length, level).toBe(pieces.length);
      // Colour, dark end, open gap, dark end, colour, ... and nothing else.
      for (let i = 0; i < runs.length; i++) {
        const here = runs[i].colour;
        const next = runs[(i + 1) % runs.length].colour;
        if (here === color || here === null) expect(next, `${level}: after ${here}`).toBe(HINT_EDGE);
      }
      const b = ringBands(radius);
      const width = b.outer - b.inner;
      // A gap is open most of a band's width, and a piece is longer than its gap: it reads as dashes, not as dots.
      for (const g of gaps) expect(g.length, `${level}: gap`).toBeGreaterThanOrEqual(width * 0.7);
      for (const p of pieces) expect(p.length, `${level}: piece`).toBeGreaterThan(Math.max(...gaps.map((g) => g.length)));
    }
  });

  it("the picked ring's band is as wide as Hint's, with the same dark edge inside and outside", () => {
    for (const { level, radius, color } of PICKS) {
      const b = ringBands(radius);
      const d = pickDashes(radius);
      const seen = reach(dashedBandGeometry(b.inner, b.outer, b.edge, color, d.count, d.gap));
      expect([...seen.keys()].sort(), level).toEqual([HINT_EDGE, color].sort());
      expect(seen.get(color)!.from, level).toBeCloseTo(b.inner, 5);
      expect(seen.get(color)!.to, level).toBeCloseTo(b.outer, 5);
      expect(seen.get(HINT_EDGE)!.from, level).toBeCloseTo(b.inner - b.edge, 5);
      expect(seen.get(HINT_EDGE)!.to, level).toBeCloseTo(b.outer + b.edge, 5);
    }
  });

  it('a picked ring has a piece straight in front of what it is round', () => {
    for (const { level, radius, color } of PICKS) {
      const ring = meshesOf(HintRing({ position: [0, 0, 0], radius, color }))[0];
      const b = ringBands(radius);
      const mid = (b.inner + b.outer) / 2;
      // The ring is laid flat (turned -90 degrees about x): its -y is the side towards the camera.
      expect(colourAt(ring.props.geometry, 0, -mid), level).toBe(color);
    }
  });
});

describe('a hint mark in the scene', () => {
  const ray = () => new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));

  it('takes no taps: the ring, in any colour, and the halo', () => {
    const marks = [
      HintRing({ position: [0, 0, 0] }),
      HintRing({ position: [0, 0, 0], radius: 1.4, color: '#7ee0b0' }),
      HintHalo({ position: [0, 0, 0] }),
    ];
    for (const mark of marks) {
      const meshes = meshesOf(mark);
      expect(meshes.length).toBeGreaterThan(0);
      for (const el of meshes) {
        // The mesh as the scene builds it: a ray straight through its band hits it, unless its own raycast says no.
        const mesh = new THREE.Mesh(el.props.geometry as THREE.BufferGeometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        mesh.updateMatrixWorld();
        const r = ray();
        const pos = (el.props.geometry as THREE.BufferGeometry).getAttribute('position');
        r.ray.origin.set((pos.getX(0) + pos.getX(1)) / 2, (pos.getY(0) + pos.getY(1)) / 2, 5);
        const plain: THREE.Intersection[] = [];
        THREE.Mesh.prototype.raycast.call(mesh, r, plain);
        expect(plain.length, 'a mesh like it, with no rule of its own, is hit').toBeGreaterThan(0);
        const own: THREE.Intersection[] = [];
        expect(el.props.raycast, 'the mark has a raycast of its own').toBeTypeOf('function');
        (el.props.raycast as THREE.Mesh['raycast']).call(mesh, r, own);
        expect(own).toHaveLength(0);
      }
    }
  });

  it('the ring lies on the ground and is hidden by what stands in front; the halo is drawn over everything', () => {
    const ring = meshesOf(HintRing({ position: [0, 0, 0] }))[0];
    expect(ring.props['rotation-x']).toBeCloseTo(-Math.PI / 2);
    expect(materialOf(ring).props.depthTest).not.toBe(false);
    const halo = meshesOf(HintHalo({ position: [0, 0, 0] }))[0];
    expect(halo.props['rotation-x']).toBeUndefined();
    expect(materialOf(halo).props.depthTest).toBe(false);
    expect(halo.props.renderOrder).toBeGreaterThan(10);
    // Neither is faded by a world's haze, nor writes depth that would cut a hole in what is drawn later.
    for (const el of [ring, halo]) expect(materialOf(el).props).toMatchObject({ fog: false, depthWrite: false, transparent: true });
  });

  it('a hidden ring draws nothing', () => {
    expect(HintRing({ position: [0, 0, 0], visible: false })).toBeNull();
  });
});

describe("a hinted name label's band", () => {
  it('is gold between two dark edges, and takes up no room in the page', () => {
    expect(HINT_LABEL_STYLE.boxShadow).toMatch(new RegExp(`^0 0 0 [\\d.]+px ${HINT_EDGE}, 0 0 0 [\\d.]+px ${HINT_GOLD}, 0 0 0 [\\d.]+px ${HINT_EDGE}`));
    // A shadow and a transform change nothing in the layout, so labels that step aside for each other stay put.
    expect(Object.keys(HINT_LABEL_STYLE).sort()).toEqual(['animation', 'boxShadow']);
  });

  it("a hinted label's reach covers its band at the top of its swell", () => {
    // The outermost band of the shadow, scaled about the label's middle by the swell.
    const bands = [...HINT_LABEL_STYLE.boxShadow.matchAll(/0 0 0 ([\d.]+)px/g)].map((m) => Number(m[1]));
    const outer = Math.max(...bands);
    const swell = 1.1;
    for (const [w, h] of [[40, 16], [70, 16], [120, 20]]) {
      const r = hintLabelReach(w, h);
      expect(r.x).toBeGreaterThanOrEqual(((w + 2 * outer) * swell - w) / 2 - 1e-9);
      expect(r.y).toBeGreaterThanOrEqual(((h + 2 * outer) * swell - h) / 2 - 1e-9);
      // And not much more: a label should not stand far from its neighbours for the band's sake.
      expect(r.x).toBeLessThan(((w + 2 * outer) * swell - w) / 2 + 1);
    }
  });
});

