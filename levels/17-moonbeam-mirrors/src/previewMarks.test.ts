import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

/**
 * The look-ahead marks of levels 17 and 26 (Preview.tsx, previewMarks.ts), read without drawing them. A path that
 * would wake the toad must differ from a safe path by more than colour: pink and lilac look nearly the same to
 * red-green colour-blind players.
 */
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useRef: (v: unknown = null) => ({ current: v }),
  useMemo: (f: () => unknown) => f(),
}));
vi.mock('@react-three/fiber', () => ({ useFrame: () => {} }));
vi.mock('@react-three/drei', () => ({ Html: () => null }));

import { LAYOUT as MAZE } from '../../26-moonbeam-maze/src/rules';
import { beamPath } from './layout';
import { TurnPreview, previewLines } from './Preview';
import { SAFE_DOT, SAFE_GAP, TOAD_GAP, TOAD_MARK, luminance, safeDotGeometry, toadEdgeGeometry, toadMarkGeometry } from './previewMarks';
import { LAYOUT, makeRules, type Layout, type State } from './rules';

/** Whether a geometry covers a point of its own XY plane: a ray along -Z through it, as a camera facing it sees. */
function covers(geometry: THREE.BufferGeometry, x: number, y: number): boolean {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.updateMatrixWorld();
  const hits: THREE.Intersection[] = [];
  THREE.Mesh.prototype.raycast.call(mesh, new THREE.Raycaster(new THREE.Vector3(x, y, 5), new THREE.Vector3(0, 0, -1)), hits);
  return hits.length > 0;
}

/** Walks once round a circle of this radius about the middle: how many separate covered stretches it crosses. */
function stretchesRound(geometry: THREE.BufferGeometry, radius: number, steps = 720): number {
  const on = Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2 + 1e-3;
    return covers(geometry, Math.cos(a) * radius, Math.sin(a) * radius);
  });
  let n = 0;
  for (let i = 0; i < steps; i++) if (on[i] && !on[(i + steps - 1) % steps]) n++;
  return n === 0 && on[0] ? 1 : n;
}

/** Machado, Oliveira and Fernandes (2009), full strength, in linear RGB. */
const CVD = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
};
/** A colour's luminance as a player with normal vision, or each kind of red-green colour-blindness, sees it. */
function seen(hex: string, view: 'normal' | keyof typeof CVD): number {
  if (view === 'normal') return luminance(hex);
  const c = new THREE.Color(hex);
  const m = CVD[view];
  const [r, g, b] = m.map((row) => Math.min(1, Math.max(0, row[0] * c.r + row[1] * c.g + row[2] * c.b)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe("the toad's marks and the safe dots differ by shape", () => {
  const mark = toadMarkGeometry();
  const edge = toadEdgeGeometry();
  const dot = safeDotGeometry();
  const { reach, arm, edgeWidth } = TOAD_MARK;
  const d = Math.SQRT1_2;

  it("a toad's mark is a cross: its middle and the tips of its four arms are drawn, the space between the arms is open", () => {
    expect(covers(mark, 0, 0)).toBe(true);
    for (const [sx, sy] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ])
      expect(covers(mark, sx * d * reach * 0.9, sy * d * reach * 0.9), `the arm toward (${sx}, ${sy})`).toBe(true);
    // Straight up, down, left and right of the middle, between two arms.
    for (const [x, y] of [
      [0, reach * 0.7],
      [0, -reach * 0.7],
      [reach * 0.7, 0],
      [-reach * 0.7, 0],
    ])
      expect(covers(mark, x, y), `between the arms at (${x.toFixed(3)}, ${y.toFixed(3)})`).toBe(false);
    // Walking round it, a circle meets four arms with open gaps between.
    expect(stretchesRound(mark, reach * 0.7)).toBe(4);
  });

  it('a safe dot is round: a circle inside it is drawn all the way round', () => {
    expect(dot.type).toBe('SphereGeometry');
    const r = SAFE_DOT.radius;
    // Seen from above, as the camera looks down on the pond: the sphere's outline in the XZ plane.
    const flat = dot.clone().rotateX(-Math.PI / 2);
    expect(stretchesRound(flat, r * 0.8)).toBe(1);
  });

  it("a toad's mark is larger than a safe dot, and its arms are long next to their width", () => {
    // The cross's tips reach well past the dot's edge, so the shape shows even at the small iPhone size.
    expect(reach + edgeWidth).toBeGreaterThan(SAFE_DOT.radius * 1.8);
    expect(reach * 2).toBeGreaterThan(arm * 4);
  });

  it("the dark edge goes all round the cross: drawn just outside every side of an arm, and past each tip", () => {
    // Every point of the pink cross lies on the dark one too.
    for (let i = 0; i <= 20; i++) {
      const t = (i / 20) * reach * 0.98;
      expect(covers(edge, d * t, d * t)).toBe(true);
    }
    // Just past the pink tip, and just beside the pink arm: dark only.
    const tip = reach + edgeWidth / 2;
    expect(covers(mark, d * tip, d * tip)).toBe(false);
    expect(covers(edge, d * tip, d * tip)).toBe(true);
    const along = reach * 0.6;
    const beside = arm / 2 + edgeWidth / 2;
    const [x, y] = [d * along - d * beside, d * along + d * beside];
    expect(covers(mark, x, y)).toBe(false);
    expect(covers(edge, x, y)).toBe(true);
  });
});

describe("the toad's marks differ by brightness too, for every kind of red-green vision", () => {
  for (const view of ['normal', 'protanopia', 'deuteranopia'] as const) {
    it(`${view}: the pink cross stands out from its dark edge by 4.5 to 1 or more`, () => {
      expect(ratio(seen(TOAD_MARK.color, view), seen(TOAD_MARK.edge, view))).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('the safe dots carry no dark edge: a safe path is light dots alone', () => {
    // The two colours alone are nearly the same lightness to a red-green colour-blind player: why shape and edge carry it.
    expect(luminance(SAFE_DOT.color)).toBeGreaterThan(luminance(TOAD_MARK.edge) * 10);
  });
});

/** Every way the crystals can stand. */
const every = (layout: Layout): State[] =>
  Array.from({ length: 1 << layout.mirrors.length }, (_, b) => ({ tilts: layout.mirrors.map((_, i) => ((b >> i) & 1 ? '\\' : '/')), turns: 0 }));

describe.each([
  ['Moonbeam Mirrors (17)', LAYOUT],
  ['Moonbeam Maze (26)', MAZE],
])('%s: the look-ahead lines', (_, layout) => {
  const rules = makeRules(layout);
  const states = every(layout).filter((s) => rules.status(s).kind === 'playing');

  it('there are paths to the toad to mark, and safe ones', () => {
    const lines = states.flatMap((s) => previewLines(s, layout, beamPath(s, layout)));
    expect(lines.some((l) => l.toad && l.dots.length > 0)).toBe(true);
    expect(lines.some((l) => !l.toad && l.dots.length > 0)).toBe(true);
  });

  it("a path to the toad is marked at the toad's wider spacing, a safe path at the dots' spacing", () => {
    for (const s of states) {
      for (const line of previewLines(s, layout, beamPath(s, layout))) {
        const gap = line.toad ? TOAD_GAP : SAFE_GAP;
        for (let i = 1; i < line.dots.length; i++) {
          const step = Math.hypot(line.dots[i][0] - line.dots[i - 1][0], line.dots[i][1] - line.dots[i - 1][1]);
          // Along a straight stretch the step is the gap; round a bounce, the corner is cut, so shorter.
          expect(step).toBeLessThanOrEqual(gap + 1e-6);
          if (line.toad) expect(step, "two toad's marks don't touch").toBeGreaterThan(2 * (TOAD_MARK.reach * Math.SQRT1_2 + TOAD_MARK.edgeWidth) * 0.6);
        }
      }
    }
  });
});

interface El {
  type: unknown;
  props: Record<string, any>;
}
/** Every element a component returns, nested ones too. */
function walk(el: unknown, out: El[] = []): El[] {
  if (Array.isArray(el)) for (const e of el) walk(e, out);
  else if (el && typeof el === 'object' && 'props' in el) {
    out.push(el as El);
    walk((el as El).props.children, out);
  }
  return out;
}

describe('what the scene draws for the look-ahead lines', () => {
  const s = makeRules(LAYOUT).initialState;
  const els = walk(TurnPreview({ state: s, layout: LAYOUT, path: beamPath(s, LAYOUT), show: true }));
  const named = (name: string) => {
    const found = els.filter((e) => e.type === 'instancedMesh' && e.props.name === name);
    expect(found, name).toHaveLength(1);
    return found[0].props;
  };
  const safe = named('turn-preview-safe');
  const toad = named('turn-preview-toad');
  const edge = named('turn-preview-toad-edge');

  it('safe dots are round beads in lilac', () => {
    expect(safe.args[0].type).toBe('SphereGeometry');
    expect('#' + safe.args[1].color.getHexString()).toBe(SAFE_DOT.color);
  });

  it("the toad's marks are pink crosses on dark crosses, the dark one drawn first", () => {
    for (const [props, colour] of [
      [toad, TOAD_MARK.color],
      [edge, TOAD_MARK.edge],
    ] as const) {
      const g = props.args[0] as THREE.BufferGeometry;
      expect(g.type).toBe('ShapeGeometry');
      expect(stretchesRound(g, TOAD_MARK.reach * 0.7)).toBe(4);
      expect('#' + props.args[1].color.getHexString()).toBe(colour);
      // Not round, unlike a safe dot.
      expect(covers(g, 0, TOAD_MARK.reach * 0.7)).toBe(false);
    }
    expect(edge.renderOrder).toBeLessThan(toad.renderOrder);
    // Neither takes a tap.
    for (const p of [safe, toad, edge]) expect(p.raycast()).toBeNull();
  });
});
