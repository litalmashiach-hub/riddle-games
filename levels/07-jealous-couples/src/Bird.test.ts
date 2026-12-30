import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

/**
 * The bird as the level builds it, read without drawing it: with React's hooks and the frame loop
 * stood in for, `Bird` is a plain function that returns its tree of meshes. That is enough to see
 * which mesh carries which `raycast`, and which marks a couple wears.
 */
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useRef: (v: unknown = null) => ({ current: v }),
  useMemo: (f: () => unknown) => f(),
}));
vi.mock('@react-three/fiber', () => ({ useFrame: () => {} }));
vi.mock('@riddle/props', () => ({ toon: (color: string) => ({ color }) }));

import { BREATHE, Bird, COUPLE_MARKS, HEAD_SWAY, HatReach } from './Bird';
import { BRIM_DEPTH } from './brim';
import { COUPLE_PATTERNS, COUPLES, type Couple, type Role } from './rules';

interface El {
  type: unknown;
  props: Record<string, any>;
}
/** Every element of the tree, with the elements it sits in. */
function walk(node: unknown, path: El[] = [], out: { el: El; path: El[] }[] = []) {
  if (Array.isArray(node)) for (const n of node) walk(n, path, out);
  else if (node && typeof node === 'object' && 'props' in node) {
    const el = node as El;
    out.push({ el, path });
    walk(el.props.children, [...path, el], out);
  }
  return out;
}
const tree = (couple: Couple, role: Role) => walk((Bird as (p: { couple: Couple; role: Role }) => unknown)({ couple, role }));
const geometryOf = (el: El) => walk(el.props.children).find((c) => typeof c.el.type === 'string' && c.el.type.endsWith('Geometry'))?.el;
/** The hat's brim: the wide, thin disc (see the top hat in Bird.tsx). */
const brimsOf = (couple: Couple, role: Role) =>
  tree(couple, role)
    .map((n) => n.el)
    .filter((el) => {
      if (el.type !== 'mesh') return false;
      const g = geometryOf(el);
      return g?.type === 'cylinderGeometry' && g.props.args[0] === 0.15 && g.props.args[2] === 0.02;
    });

describe("a gent's hat", () => {
  it('has one brim, and a tap on it counts as lying behind everything else that is drawn', () => {
    for (const couple of COUPLES) {
      const brims = brimsOf(couple, 'gent');
      expect(brims, 'the brim of the top hat').toHaveLength(1);
      const raycast = brims[0].props.raycast as THREE.Mesh['raycast'] | undefined;
      // Without this, the brim of a hat takes the tap from the bird that stands behind it (brim.ts).
      expect(raycast, "the brim's own raycast (brimRaycast in brim.ts)").toBeTypeOf('function');

      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 14), new THREE.MeshBasicMaterial());
      brim.updateMatrixWorld();
      const ray = new THREE.Raycaster(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0));
      const plain: THREE.Intersection[] = [];
      THREE.Mesh.prototype.raycast.call(brim, ray, plain);
      const soft: THREE.Intersection[] = [];
      raycast!.call(brim, ray, soft);
      expect(plain.length).toBeGreaterThan(0);
      expect(soft.map((h) => h.distance)).toEqual(plain.map((h) => h.distance + BRIM_DEPTH));
    }
  });

  it('is the only part of a bird with a picking rule of its own', () => {
    for (const couple of COUPLES)
      for (const role of ['gent', 'lady'] as Role[]) {
        const own = tree(couple, role).filter((n) => n.el.props.raycast);
        expect(own.map((n) => n.el)).toEqual(brimsOf(couple, role));
      }
    expect(brimsOf(0, 'lady')).toHaveLength(0);
  });
});

/** The matrix that an element's own props (position, position-y, rotation-z, scale) give it. */
function local(el: El): THREE.Matrix4 {
  const o = new THREE.Object3D();
  const p = el.props;
  if (Array.isArray(p.position)) o.position.set(...(p.position as [number, number, number]));
  if (typeof p['position-y'] === 'number') o.position.y = p['position-y'];
  if (typeof p['rotation-z'] === 'number') o.rotation.z = p['rotation-z'];
  if (typeof p.scale === 'number') o.scale.setScalar(p.scale);
  else if (Array.isArray(p.scale)) o.scale.set(...(p.scale as [number, number, number]));
  o.updateMatrix();
  return o.matrix;
}
/** An element's matrix from the first element of `path` on: its ancestors' props, then its own. */
const along = (path: El[], el: El) => [...path, el].reduce((m, e) => m.multiply(local(e)), new THREE.Matrix4());

describe("a gent's hat, as it sways", () => {
  /** The hat on the gent's head, as Bird draws it: the group that holds the brim. */
  const hat = () => {
    const all = tree(0, 'gent');
    const isBrim = (el: El) => el.type === 'mesh' && el.props.raycast && geometryOf(el)?.props.args[0] === 0.15;
    const at = all.find((n) => isBrim(n.el))!;
    const brim = at.el;
    const group = at.path.at(-1)!;
    const crowns = all.filter((n) => n.path.at(-1) === group && n.el.type === 'mesh' && n.el !== brim).map((n) => n.el);
    return { group, crowns };
  };
  /** Points on and in the crown and its band, in the gent's own space, at a moment of the sway. */
  const crownPoints = (tilt: number, breathe: number) => {
    const { group, crowns } = hat();
    // The head turns the hat about the gent's feet, and his breathing stretches all of him (Bird's useFrame).
    const pose = new THREE.Matrix4().makeScale(1 + breathe * 0.5, 1 + breathe, 1 + breathe * 0.5).multiply(new THREE.Matrix4().makeRotationZ(tilt));
    const out: THREE.Vector3[] = [];
    for (const mesh of crowns) {
      const [rTop, rBottom, h] = geometryOf(mesh)!.props.args as number[];
      const m = pose.clone().multiply(local(group)).multiply(local(mesh));
      for (let k = 0; k <= 8; k++) {
        const y = -h / 2 + (h * k) / 8;
        const r = rBottom + ((rTop - rBottom) * k) / 8;
        for (let a = 0; a < 24; a++) {
          const t = (a / 24) * Math.PI * 2;
          for (const f of [1, 0.5, 0]) out.push(new THREE.Vector3(Math.cos(t) * r * f, y, Math.sin(t) * r * f).applyMatrix4(m));
        }
      }
    }
    return out;
  };
  /** The reach's cylinders: where each one is, and how wide and tall it is. */
  const reach = () =>
    walk((HatReach as () => unknown)())
      .filter((n) => n.el.type === 'mesh')
      .map((n) => {
        const [r, , h, sides] = geometryOf(n.el)!.props.args as number[];
        return { el: n.el, inverse: along(n.path, n.el).invert(), r: r * Math.cos(Math.PI / sides), h };
      });
  const inReach = (p: THREE.Vector3, shapes: ReturnType<typeof reach>) =>
    shapes.some(({ inverse, r, h }) => {
      const q = p.clone().applyMatrix4(inverse);
      return Math.hypot(q.x, q.z) <= r + 1e-6 && Math.abs(q.y) <= h / 2 + 1e-6;
    });

  it('has a still, unseen reach over every place its crown can be, at every moment of the sway', () => {
    const shapes = reach();
    expect(shapes.length).toBeGreaterThan(1);
    for (const { el } of shapes) expect(el.props.visible, 'the reach is never drawn').toBe(false);
    let points = 0;
    for (let i = 0; i <= 24; i++) {
      const tilt = -HEAD_SWAY + (2 * HEAD_SWAY * i) / 24;
      for (const breathe of [-BREATHE, 0, BREATHE])
        for (const p of crownPoints(tilt, breathe)) {
          points++;
          if (!inReach(p, shapes)) throw new Error(`a point of the crown, at a sway of ${tilt.toFixed(3)} and a breath of ${breathe}, lies outside the reach: ${p.toArray().map((v) => v.toFixed(3))}`);
        }
    }
    expect(points).toBeGreaterThan(10_000);
  });

  it('reaches no further than the crown sways: not past the brim on either side', () => {
    const shapes = reach();
    // The sway is HEAD_SWAY each way. A little more, and the crown leaves the reach: the reach does not stretch over the neighbours.
    const beyond = crownPoints(HEAD_SWAY + 0.12, 0).filter((p) => !inReach(p, shapes));
    expect(beyond.length).toBeGreaterThan(0);
    const [brim] = brimsOf(0, 'gent');
    const brimR = (geometryOf(brim)!.props.args as number[])[0];
    for (const { el } of shapes) expect((geometryOf(el)!.props.args as number[])[0]).toBeLessThan(brimR);
  });

  it('is tapped as a brim is: behind everything drawn, ahead of every padding', () => {
    const shapes = reach();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 10), new THREE.MeshBasicMaterial());
    mesh.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(0.02, 0, 5), new THREE.Vector3(0, 0, -1));
    const plain: THREE.Intersection[] = [];
    THREE.Mesh.prototype.raycast.call(mesh, ray, plain);
    expect(plain.length).toBeGreaterThan(0);
    for (const { el } of shapes) {
      const raycast = el.props.raycast as THREE.Mesh['raycast'] | undefined;
      expect(raycast, "the reach's own raycast (brimRaycast in brim.ts)").toBeTypeOf('function');
      const got: THREE.Intersection[] = [];
      raycast!.call(mesh, ray, got);
      expect(got.map((h) => h.distance)).toEqual(plain.map((h) => h.distance + BRIM_DEPTH));
    }
  });

  it('is a gent\'s alone, and sits outside the part of him that sways', () => {
    for (const couple of COUPLES) {
      const reachIn = (role: Role) => tree(couple, role).filter((n) => n.el.type === HatReach);
      expect(reachIn('lady')).toHaveLength(0);
      const [one, ...rest] = reachIn('gent');
      expect(rest).toHaveLength(0);
      // Its only ancestor is the bird's outer group (his size), never the group that useFrame moves.
      expect(one.path).toHaveLength(1);
    }
  });
});

describe("a couple's pattern", () => {
  /** The meshes that wear the couple's mark colour. */
  const marks = (couple: Couple, role: Role) => tree(couple, role).filter((n) => n.el.type === 'mesh' && n.el.props.material?.color === COUPLE_MARKS[couple].color);

  it('is a different kind for each couple, named in the rules in the same order', () => {
    expect(COUPLES.map((c) => COUPLE_MARKS[c].kind)).toEqual(['spots', 'stripes', 'mask']);
    expect([...COUPLE_PATTERNS]).toEqual(['spotted', 'striped', 'pale-faced']);
  });

  it('is worn by husband and wife alike, and by no other couple', () => {
    const shape = (couple: Couple, role: Role) =>
      marks(couple, role)
        .map((n) => `${geometryOf(n.el)!.type}${JSON.stringify(geometryOf(n.el)!.props.args)}@${JSON.stringify(n.el.props.position ?? n.el.props['position-y'] ?? 0)}`)
        .sort();
    const seen = new Set<string>();
    for (const couple of COUPLES) {
      const gent = shape(couple, 'gent');
      expect(gent.length, `marks on couple ${couple}`).toBeGreaterThan(0);
      expect(shape(couple, 'lady')).toEqual(gent);
      seen.add(gent.join('|'));
    }
    expect(seen.size).toBe(COUPLES.length);
  });

  it('does not rest on colour: no mark is the colour of the body or the belly it lies on', () => {
    // Told apart by brightness alone (the grey picture): spots and stripes are far darker than the body, the mask far lighter.
    const grey = (hex: string) => {
      const c = new THREE.Color(hex);
      return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    };
    const BODY = ['#ff7f6e', '#2ec4b6', '#9d74e0'];
    for (const couple of COUPLES) {
      const a = grey(COUPLE_MARKS[couple].color);
      const b = grey(BODY[couple]);
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `mark against body, couple ${couple}`).toBeGreaterThan(3);
    }
  });
});
