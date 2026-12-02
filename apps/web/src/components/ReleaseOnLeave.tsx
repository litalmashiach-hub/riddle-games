import { useThree } from '@react-three/fiber';
import { useLayoutEffect, type ReactNode } from 'react';
import * as THREE from 'three';

/**
 * Lets go of everything a level drew with when the level closes.
 *
 * Every level of a sitting is drawn in one kept 3D context (sceneStage.ts), so nothing is freed for a level
 * by its context going away: what a level uploaded stays on the graphics card until it is disposed. So when a
 * level closes, this disposes every geometry, material and texture that is in its scene, and everything else
 * the renderer came to hold graphics memory for while the level was open (`noteUploads`): also what the scene
 * no longer holds by then (a splash that came and went), what was drawn outside it (the lamps of the world's
 * reflections), what was made ready and never drawn, the materials and pictures three.js draws shadows with,
 * and what is kept at module level and shared between levels. A shared object is simply uploaded again by the
 * next level that uses it.
 *
 * Disposing also makes three.js drop the "dispose" listener it hangs on each such object, which holds the
 * renderer's records of it.
 *
 * It must wrap the whole scene: its cleanup runs before the scene's own parts are taken down.
 */
export function ReleaseOnLeave({ children }: { children: ReactNode }) {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    const uploads = noteUploads();
    return () => {
      uploads.stop();
      settlePrograms(gl);
      releaseScene(scene, uploads.seen);
    };
  }, [scene, gl]);
  return <>{children}</>;
}

type Disposable = { dispose(): void };

/** What the renderer has come to hold graphics memory for since the open level began. Null while no level is open. */
let seenNow: Set<Disposable> | null = null;
let listening = false;

/**
 * Notes, from now until `stop`, every object that three.js's renderer starts to hold graphics memory for.
 *
 * The renderer keeps what it uploads for a geometry, a material, a texture, a render target or an instanced
 * mesh until that object is disposed, and to hear of that it hangs a "dispose" listener on the object the
 * first time it uploads for it. That moment is caught here: these five kinds of object get an
 * `addEventListener` of their own, which notes the object when the listener is for "dispose" and then does
 * what it always did. Anyone else who listens for an object's disposal has it noted too, which only means
 * that it is disposed with the level.
 */
export function noteUploads(): { seen: Set<Disposable>; stop(): void } {
  if (!listening) {
    listening = true;
    for (const kind of [THREE.BufferGeometry, THREE.Material, THREE.Texture, THREE.RenderTarget, THREE.InstancedMesh]) {
      const proto = kind.prototype as unknown as { addEventListener(this: Disposable, type: string, listener: unknown): void };
      const add = proto.addEventListener;
      proto.addEventListener = function (type, listener) {
        if (type === 'dispose' && seenNow) seenNow.add(this);
        add.call(this, type, listener);
      };
    }
  }
  const seen = new Set<Disposable>();
  seenNow = seen;
  return {
    seen,
    stop() {
      if (seenNow === seen) seenNow = null;
    },
  };
}

/**
 * Lets three.js finish with every shader program it has compiled and not yet drawn with.
 *
 * A scene's programs are compiled ahead, before its first frame (FirstFrames in PlayScreen.tsx), also those of
 * things not in view yet. three.js deletes a program's two shaders at the program's first use; one that is never
 * used keeps them, and they are not deleted with the program either (WebGLProgram.destroy, three 0.187): about
 * two dozen shader objects a level were left in the kept context. Asking each program for its uniforms is that
 * first use. The link check and its log are skipped: the programs are about to be thrown away.
 */
export function settlePrograms(gl: Pick<THREE.WebGLRenderer, 'info' | 'debug'>) {
  const programs = (gl.info?.programs ?? []) as { getUniforms(): unknown }[];
  const check = gl.debug.checkShaderErrors;
  gl.debug.checkShaderErrors = false;
  try {
    for (const p of programs) p.getUniforms();
  } catch {
    /* a lost context: there is nothing left to free */
  } finally {
    gl.debug.checkShaderErrors = check;
  }
}

const isTexture = (v: unknown): v is THREE.Texture => !!v && (v as THREE.Texture).isTexture === true;

/**
 * Disposes every geometry, material and texture reachable from the scene, and what is in `uploads`: the other
 * objects the renderer held graphics memory for while the scene was open. Each once. Exported for tests.
 */
export function releaseScene(scene: THREE.Scene, uploads?: Iterable<Disposable | null | undefined>) {
  const done = new Set<Disposable>();
  const drop = (x: Disposable | null | undefined) => {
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
  for (const x of uploads ?? []) {
    if ((x as THREE.Material | null)?.isMaterial) dropMaterial(x as THREE.Material);
    else drop(x);
  }
}
