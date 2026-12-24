import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { guardSparkleShader, guardSparklesWithin, sparkleDot, steadyLists, uploadChanged, type SparkleLists } from './Sparkles';

/** drei's own Sparkles source, as installed. */
function dreiSparkles(): string {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('@react-three/drei/package.json'));
  return readFileSync(join(root, 'core', 'Sparkles.js'), 'utf8');
}

describe('guardSparkleShader', () => {
  it("takes the division by zero out of drei's sparkle shader", () => {
    const source = dreiSparkles();
    // If drei changes its shader, this fails: look again at whether the dots can still divide by zero.
    expect(source).toContain('0.05 / distanceToCenter');
    const guarded = guardSparkleShader(source);
    expect(guarded).not.toContain('0.05 / distanceToCenter');
    expect(guarded).toContain('0.05 / max(distanceToCenter, 0.001)');
  });

  it('leaves any other shader as it is', () => {
    expect(guardSparkleShader('void main() { gl_FragColor = vec4(1.0); }')).toBe('void main() { gl_FragColor = vec4(1.0); }');
  });
});

describe('guardSparklesWithin', () => {
  const sparkleMaterial = () => new THREE.ShaderMaterial({ fragmentShader: 'void main() { float s = 0.05 / distanceToCenter; }' });

  it('guards the points under it, and only once', () => {
    const group = new THREE.Group();
    const first = new THREE.Points(new THREE.BufferGeometry(), sparkleMaterial());
    group.add(first);
    expect(guardSparklesWithin(group)).toBe(1);
    expect((first.material as THREE.ShaderMaterial).fragmentShader).toContain('max(distanceToCenter, 0.001)');
    expect(guardSparklesWithin(group)).toBe(0);
  });

  it('guards new points that take the place of the first, as drei makes them when the HD/SD button changes the count', () => {
    const group = new THREE.Group();
    const first = new THREE.Points(new THREE.BufferGeometry(), sparkleMaterial());
    group.add(first);
    guardSparklesWithin(group);
    group.remove(first);
    const next = new THREE.Points(new THREE.BufferGeometry(), sparkleMaterial());
    group.add(next);
    expect(guardSparklesWithin(group)).toBe(1);
    expect((next.material as THREE.ShaderMaterial).fragmentShader).not.toContain('0.05 / distanceToCenter');
  });

  it('passes over nothing and over materials with no shader of their own', () => {
    expect(guardSparklesWithin(null)).toBe(0);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    expect(guardSparklesWithin(group)).toBe(0);
  });
});

describe('the sparkles in the game', () => {
  it("all come from @riddle/fx, never from drei's own Sparkles", () => {
    const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name.startsWith('.') || e.name.startsWith('dist')) continue;
        const path = join(dir, e.name);
        if (e.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(e.name)) files.push(path);
      }
    };
    for (const top of ['apps', 'levels', 'packages']) walk(join(repo, top));
    const own = join(repo, 'packages', 'fx', 'src', 'Sparkles.tsx');
    const fromDrei = files.filter((f) => f !== own && /import\s*\{[^}]*\bSparkles\b[^}]*\}\s*from\s*'@react-three\/drei'/.test(readFileSync(f, 'utf8')));
    expect(fromDrei.map((f) => relative(repo, f))).toEqual([]);
    expect(files.length).toBeGreaterThan(50);
  });
});

describe('the lists handed to drei', () => {
  const round = (list: ArrayLike<number>) => Array.from(list, (v) => +v.toFixed(4));

  it('hold for each dot what drei itself would put there', () => {
    const c = new THREE.Color('#fff6c8');
    const lists = steadyLists(new Map(), { size: 4.5, speed: 0.35, opacity: 0.95, noise: [1, 2, 3], color: '#fff6c8' }, 2);
    expect(round(lists.size)).toEqual([4.5, 4.5]);
    expect(round(lists.speed)).toEqual([0.35, 0.35]);
    expect(round(lists.opacity)).toEqual([0.95, 0.95]);
    expect(round(lists.noise)).toEqual([1, 2, 3, 1, 2, 3]);
    expect(round(lists.color)).toEqual(round([c.r, c.g, c.b, c.r, c.g, c.b]));
    for (const list of Object.values(lists)) expect(list).toBeInstanceOf(Float32Array);
  });

  it("fall back as drei does: a size of its own for each dot, full opacity, speed 1, the same wobble each way, white", () => {
    const lists = steadyLists(new Map(), {}, 3);
    expect(new Set(lists.size).size).toBe(3);
    for (const v of lists.size) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThan(1);
    expect(round(lists.opacity)).toEqual([1, 1, 1]);
    expect(round(lists.speed)).toEqual([1, 1, 1]);
    expect(round(lists.noise)).toEqual(Array(9).fill(1));
    expect(round(lists.color)).toEqual(Array(9).fill(1));
    expect(round(steadyLists(new Map(), { noise: new THREE.Vector3(1, 2, 3) }, 1).noise)).toEqual([1, 2, 3]);
  });

  it('stay the same lists from one drawing to the next, also for a colour made anew each time', () => {
    const held: SparkleLists = new Map();
    const first = steadyLists(held, { size: 4.5, color: new THREE.Color('#fff3a0') }, 28);
    const again = steadyLists(held, { size: 4.5, color: new THREE.Color('#fff3a0') }, 28);
    for (const kind of ['size', 'opacity', 'speed', 'noise', 'color'] as const) expect(again[kind]).toBe(first[kind]);
    // The dots keep the sizes of their own, too.
    const own = steadyLists(held, {}, 28).size;
    expect([...steadyLists(held, {}, 28).size]).toEqual([...own]);
  });

  it('take a new value in place, and have only the changed lists sent to the graphics card again', () => {
    const held: SparkleLists = new Map();
    // Level 19 at rest, then at its win.
    const rest = steadyLists(held, { size: 4.5, speed: 0.35, opacity: 0.95 }, 2);
    const geometry = new THREE.BufferGeometry();
    for (const kind of ['size', 'speed', 'opacity'] as const) geometry.setAttribute(kind, new THREE.BufferAttribute(rest[kind], 1));
    const group = new THREE.Group().add(new THREE.Points(geometry));
    uploadChanged(held, group);
    const versions = () => (['size', 'speed', 'opacity'] as const).map((k) => (geometry.attributes[k] as THREE.BufferAttribute).version);
    expect(versions()).toEqual([0, 0, 0]);

    const party = steadyLists(held, { size: 7, speed: 1.6, opacity: 0.95 }, 2);
    expect(party.size).toBe(rest.size);
    expect(party.speed).toBe(rest.speed);
    expect(round(party.size)).toEqual([7, 7]);
    expect(round(party.speed)).toEqual([1.6, 1.6]);
    uploadChanged(held, group);
    expect(versions()).toEqual([1, 1, 0]);
    // Once sent, not sent again.
    uploadChanged(held, group);
    expect(versions()).toEqual([1, 1, 0]);
  });

  it('are made new for another number of dots, when drei builds new points (the HD/SD button)', () => {
    const held: SparkleLists = new Map();
    const sd = steadyLists(held, { size: 4.5 }, 28);
    const hd = steadyLists(held, { size: 4.5 }, 70);
    expect(hd.size).not.toBe(sd.size);
    expect(hd.size).toHaveLength(70);
    expect(hd.noise).toHaveLength(210);
    expect(held.get('size')!.changed).toBe(false);
  });

  it("pass on a list the level made itself, and are what drei takes as it is", () => {
    const own = new Float32Array([1, 2, 3]);
    const colours = new Float32Array(9);
    const lists = steadyLists(new Map(), { size: own, color: colours }, 3);
    expect(lists.size).toBe(own);
    expect(lists.color).toBe(colours);
    expect(sparkleDot({ speed: own }).speed).toBe(own);
    // drei keeps a list of numbers as it is, and makes its own from anything else: a new one for each new
    // value, and for a colour at every drawing. If drei changes that, look again at whether these lists are needed.
    const source = dreiSparkles();
    expect(source).toMatch(/if \(isFloat32Array\(prop\)\) \{\s*return prop;/);
    expect(source).toMatch(/!isFloat32Array\(color\) \? new THREE\.Color\(color\) : color/);
  });
});
