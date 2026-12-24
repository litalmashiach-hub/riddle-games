import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { noteUploads, releaseScene, settlePrograms } from './ReleaseOnLeave';

/** Counts the "dispose" events an object sends, the way three.js's renderer listens for them. */
const watch = (x: THREE.EventDispatcher<{ dispose: object }>) => {
  const seen = { n: 0 };
  x.addEventListener('dispose', () => seen.n++);
  return seen;
};

describe('releaseScene', () => {
  it('disposes, once each, the geometries, materials, textures and instance buffers of a closing scene', () => {
    const scene = new THREE.Scene();
    // Shared at module level in many levels: two meshes use the same geometry and material.
    const geo = new THREE.BoxGeometry();
    const map = new THREE.Texture();
    const mat = new THREE.MeshStandardMaterial({ map });
    const glow = new THREE.Texture();
    const shader = new THREE.ShaderMaterial({ uniforms: { uGlow: { value: glow }, uTime: { value: 0 } } });
    const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(), shader, 4);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, mat), new THREE.Mesh(geo, [mat, shader]));
    scene.add(group, inst);
    const env = new THREE.Texture();
    scene.environment = env;

    const seen = [geo, map, mat, glow, shader, inst.geometry, inst, env].map(watch);
    releaseScene(scene);
    expect(seen.map((s) => s.n)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    // The scene itself is left whole: taking it down is React's job.
    expect(scene.children).toHaveLength(2);
  });
});

describe('noteUploads', () => {
  /** As three.js's renderer does the first time it uploads for an object. */
  const upload = (x: { addEventListener(type: 'dispose', listener: () => void): void }) => x.addEventListener('dispose', () => {});

  it('notes each kind of object the renderer holds graphics memory for, when the renderer starts to', () => {
    const uploads = noteUploads();
    const all = [new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), new THREE.Texture(), new THREE.WebGLRenderTarget(2, 2), new THREE.WebGLCubeRenderTarget(2), new THREE.InstancedMesh(undefined, undefined, 2), new THREE.MeshDepthMaterial()];
    for (const x of all) upload(x as never);
    upload(all[0] as never);
    expect([...uploads.seen]).toEqual(all);
    uploads.stop();
  });

  it('notes nothing for another kind of listener, or another kind of object', () => {
    const uploads = noteUploads();
    const material = new THREE.MeshBasicMaterial();
    (material as unknown as THREE.EventDispatcher<{ other: object }>).addEventListener('other', () => {});
    const mesh = new THREE.Mesh();
    (mesh as unknown as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => {});
    expect(uploads.seen.size).toBe(0);
    uploads.stop();
  });

  it('still hangs the listener it was asked to', () => {
    const uploads = noteUploads();
    const geometry = new THREE.BoxGeometry();
    const heard = watch(geometry);
    geometry.dispose();
    expect(heard.n).toBe(1);
    uploads.stop();
  });

  it('notes nothing once stopped, and a new level starts a list of its own', () => {
    const first = noteUploads();
    first.stop();
    upload(new THREE.BoxGeometry());
    expect(first.seen.size).toBe(0);
    const second = noteUploads();
    // A level that is taken down after the next one has opened does not stop the next one's list.
    first.stop();
    upload(new THREE.BoxGeometry());
    expect(first.seen.size).toBe(0);
    expect(second.seen.size).toBe(1);
    second.stop();
  });

  it('with releaseScene, frees what was uploaded and is no longer in the scene, once each, with its textures', () => {
    const scene = new THREE.Scene();
    const uploads = noteUploads();
    const map = new THREE.Texture();
    const kept = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const gone = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshStandardMaterial({ map }));
    const depth = new THREE.MeshDepthMaterial();
    const shadows = new THREE.WebGLRenderTarget(2, 2);
    scene.add(kept, gone);
    const all = [kept.geometry, kept.material, gone.geometry, gone.material, depth, shadows];
    const seen = [...all, map].map((x) => watch(x as THREE.EventDispatcher<{ dispose: object }>));
    expect([...uploads.seen]).toEqual([...all, map]);
    // A splash that came and went: out of the scene before the level closes.
    scene.remove(gone);
    uploads.stop();
    releaseScene(scene, uploads.seen);
    expect(seen.map((s) => s.n)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });
});

describe('settlePrograms', () => {
  it('has three.js finish with every compiled program, with its link check off for that, and puts the check back', () => {
    const asked: boolean[] = [];
    const debug = { checkShaderErrors: true };
    const program = () => ({ getUniforms: () => void asked.push(debug.checkShaderErrors) });
    const gl = { info: { programs: [program(), program(), program()] }, debug } as unknown as Parameters<typeof settlePrograms>[0];
    settlePrograms(gl);
    expect(asked).toEqual([false, false, false]);
    expect(debug.checkShaderErrors).toBe(true);
  });

  it('gives up quietly on a renderer whose context is gone', () => {
    const debug = { checkShaderErrors: true };
    const gl = { info: { programs: [{ getUniforms: () => { throw new Error('lost'); } }] }, debug } as unknown as Parameters<typeof settlePrograms>[0];
    expect(() => settlePrograms(gl)).not.toThrow();
    expect(debug.checkShaderErrors).toBe(true);
    expect(() => settlePrograms({ info: { programs: null }, debug } as unknown as Parameters<typeof settlePrograms>[0])).not.toThrow();
  });
});

describe('a geometry whose attributes the 3D layer took off before disposing it', () => {
  /** As three.js's renderer does: it frees, at the geometry's "dispose", the attributes and index on it then. */
  const renderer = (geometry: THREE.BufferGeometry) => {
    const freed: unknown[] = [];
    const onDispose = () => {
      if (geometry.index !== null) freed.push(geometry.index);
      for (const name in geometry.attributes) freed.push(geometry.attributes[name]);
      geometry.removeEventListener('dispose', onDispose);
    };
    geometry.addEventListener('dispose', onDispose);
    return freed;
  };

  it('still has every attribute and its index freed, as drei Sparkles leaving mid-level needs', () => {
    const uploads = noteUploads();
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(12), 3);
    const size = new THREE.BufferAttribute(new Float32Array(4), 1);
    const index = new THREE.BufferAttribute(new Uint16Array(6), 1);
    geometry.setAttribute('position', position);
    geometry.setAttribute('size', size);
    geometry.setIndex(index);
    const freed = renderer(geometry);
    // The 3D layer's detach: `delete` on each attached key, then the geometry is disposed a moment later.
    delete (geometry.attributes as Record<string, unknown>).size;
    delete (geometry.attributes as Record<string, unknown>).position;
    delete (geometry as unknown as Record<string, unknown>).index;
    geometry.dispose();
    expect(new Set(freed)).toEqual(new Set([position, size, index]));
    expect(freed).toHaveLength(3);
    // Lent for the moment of the dispose only.
    expect(Object.keys(geometry.attributes)).toEqual([]);
    uploads.stop();
  });

  it('frees a replaced attribute too, and each buffer once', () => {
    const uploads = noteUploads();
    const geometry = new THREE.BufferGeometry();
    const first = new THREE.BufferAttribute(new Float32Array(3), 3);
    geometry.setAttribute('position', first);
    const freed = renderer(geometry);
    const second = new THREE.BufferAttribute(new Float32Array(3), 3);
    geometry.setAttribute('position', second);
    geometry.dispose();
    expect(freed).toEqual([second, first]);
    expect(geometry.attributes.position).toBe(second);
    // A second dispose finds nothing noted, and nothing is lent.
    geometry.dispose();
    expect(freed).toHaveLength(2);
    expect(Object.keys(geometry.attributes)).toEqual(['position']);
    uploads.stop();
  });

  it('leaves a geometry the renderer never held as it is', () => {
    const geometry = new THREE.BoxGeometry();
    const keys = Object.keys(geometry.attributes);
    expect(() => geometry.dispose()).not.toThrow();
    expect(Object.keys(geometry.attributes)).toEqual(keys);
  });
});

describe('a material disposed while its level is open', () => {
  it("has its programs that this ends settled first, before the renderer lets them go, and not one another material shares", () => {
    const order: string[] = [];
    const debug = { checkShaderErrors: true };
    const program = (name: string, usedTimes: number) => ({ usedTimes, getUniforms: () => void order.push(`${name} settled, check ${debug.checkShaderErrors}`) });
    const material = new THREE.PointsMaterial();
    const programs = new Map([
      ['sd', program('own', 1)],
      ['shared', program('shared', 2)],
    ]);
    const gl = { debug, properties: { get: (m: object) => (m === material ? { programs } : {}) } };
    const uploads = noteUploads(gl as unknown as Parameters<typeof noteUploads>[0]);
    // The renderer's own listener, hung as it first compiles for the material.
    material.addEventListener('dispose', () => void order.push('renderer lets go'));
    material.dispose();
    expect(order).toEqual(['own settled, check false', 'renderer lets go']);
    expect(debug.checkShaderErrors).toBe(true);
    uploads.stop();
    // With no level open nothing is asked.
    order.length = 0;
    material.dispose();
    expect(order).toEqual(['renderer lets go']);
  });
});
