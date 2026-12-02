import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { releaseScene, restoreDrawingBuffer, shrinkDrawingBuffer, type BufferOwner } from './ReleaseOnLeave';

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

/** A stand-in for three.js's renderer: a canvas of 2868 x 1320 pixels, shown at 956 x 440 points at 3x. */
function renderer() {
  const domElement = { width: 2868, height: 1320 };
  const sets: [number, number, boolean | undefined][] = [];
  const gl: BufferOwner = {
    domElement,
    getSize: (v) => v.set(956, 440),
    setSize: (w, h, style) => {
      sets.push([w, h, style]);
      domElement.width = w * 3;
      domElement.height = h * 3;
    },
  };
  return { gl, domElement, sets };
}

describe('shrinkDrawingBuffer', () => {
  it('leaves a closing level with a picture of one pixel', () => {
    const { gl, domElement, sets } = renderer();
    shrinkDrawingBuffer(gl);
    expect(domElement).toEqual({ width: 1, height: 1 });
    // The renderer itself is not asked to do anything: it is about to be given up.
    expect(sets).toEqual([]);
  });

  it('gives the picture its size back when the renderer goes on being used, once, and without touching its style', () => {
    const { gl, domElement, sets } = renderer();
    shrinkDrawingBuffer(gl);
    restoreDrawingBuffer(gl);
    expect(domElement).toEqual({ width: 2868, height: 1320 });
    restoreDrawingBuffer(gl);
    expect(sets).toEqual([[956, 440, false]]);
  });

  it('restores nothing for a renderer that was never made small', () => {
    const { gl, domElement, sets } = renderer();
    restoreDrawingBuffer(gl);
    expect(domElement).toEqual({ width: 2868, height: 1320 });
    expect(sets).toEqual([]);
  });
});
