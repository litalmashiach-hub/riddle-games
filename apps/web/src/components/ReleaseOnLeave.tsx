import { useThree } from '@react-three/fiber';
import { useLayoutEffect, type ReactNode } from 'react';
import type * as THREE from 'three';
import { Vector2 } from 'three';

/**
 * Lets go of everything a level drew with when the level closes, and makes its picture small (see
 * shrinkDrawingBuffer below).
 *
 * Each time three.js first draws a material, geometry or texture, it hangs a "dispose" listener on
 * that object, and the listener holds the whole renderer: its 3D context, its compiled programs, the
 * scene it drew. Many levels keep shared materials and geometries at module level, so they outlive
 * the level, and with them every renderer that ever drew them stayed in memory. Measured in Chromium,
 * each entry and exit of a level kept one more renderer (about 0.3 MB of page memory, plus its
 * shader programs and its context object). Disposing them here, while the scene is still whole,
 * makes three.js drop its listeners. A shared object is simply uploaded again by the next level that uses it.
 *
 * It must wrap the whole scene: its cleanup runs before the scene's own parts are taken down.
 */
export function ReleaseOnLeave({ children }: { children: ReactNode }) {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    // Only after a cleanup that was not the end (React's development double run): the picture gets its size back.
    restoreDrawingBuffer(gl);
    return () => {
      releaseScene(scene);
      shrinkDrawingBuffer(gl);
    };
  }, [scene, gl]);
  return <>{children}</>;
}

/** What shrinkDrawingBuffer needs of three.js's renderer: its canvas, and a way to give it its size back. */
export interface BufferOwner {
  domElement: { width: number; height: number };
  getSize(target: THREE.Vector2): THREE.Vector2;
  setSize(width: number, height: number, updateStyle?: boolean): void;
}

const shrunk = new WeakSet<object>();

/**
 * Makes the closing level's picture one pixel small, just before its 3D context is given up.
 *
 * Giving up a context ("losing" it, which is all a page can do) frees what the page made in it, but in
 * WebKit, the engine of every iPhone and iPad app, the context's own picture stays in the graphics process: a
 * colour and a depth image as large as the screen in pixels. It goes only when WebKit has seen sixteen
 * contexts and drops the oldest. Measured in the iPhone app in the simulator with nothing attached to the page
 * (2 December 2026), the graphics process grew about 20 MB with each level opened, from 60 MB to nearly
 * 400 MB at the sixteenth, and stayed there. A context that is lost can no longer be resized, so the picture
 * is made small first, while the context still lives: what then stays behind is one pixel.
 */
export function shrinkDrawingBuffer(gl: BufferOwner) {
  const canvas = gl.domElement;
  if (canvas.width <= 1 && canvas.height <= 1) return;
  canvas.width = 1;
  canvas.height = 1;
  shrunk.add(gl);
}

/** Undoes shrinkDrawingBuffer for a renderer that goes on being used. Does nothing for any other. */
export function restoreDrawingBuffer(gl: BufferOwner) {
  if (!shrunk.delete(gl)) return;
  const size = gl.getSize(new Vector2());
  gl.setSize(size.x, size.y, false);
}

const isTexture = (v: unknown): v is THREE.Texture => !!v && (v as THREE.Texture).isTexture === true;

/** Disposes every geometry, material and texture reachable from the scene. Exported for tests. */
export function releaseScene(scene: THREE.Scene) {
  const done = new Set<{ dispose(): void }>();
  const drop = (x: { dispose(): void } | null | undefined) => {
    if (!x || done.has(x)) return;
    done.add(x);
    x.dispose();
  };
  const dropMaterial = (m: THREE.Material) => {
    if (done.has(m)) return;
    for (const v of Object.values(m)) if (isTexture(v)) drop(v);
    const uniforms = (m as THREE.ShaderMaterial).uniforms;
    if (uniforms) for (const u of Object.values(uniforms)) if (isTexture(u?.value)) drop(u.value);
    drop(m);
  };
  scene.traverse((o) => {
    const obj = o as THREE.Mesh & Partial<Pick<THREE.InstancedMesh, 'isInstancedMesh' | 'dispose'>>;
    if (obj.geometry) drop(obj.geometry);
    const mat = obj.material;
    if (Array.isArray(mat)) mat.forEach(dropMaterial);
    else if (mat) dropMaterial(mat);
    // Instanced meshes hold per-instance buffers of their own.
    if (obj.isInstancedMesh) drop(obj as THREE.InstancedMesh);
  });
  if (isTexture(scene.background)) drop(scene.background);
  if (isTexture(scene.environment)) drop(scene.environment);
}
