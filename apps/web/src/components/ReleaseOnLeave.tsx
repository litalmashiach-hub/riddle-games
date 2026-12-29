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
    const uploads = noteUploads(gl);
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
/** The open level's renderer: its programs are settled before a material it drew with lets them go (`settleBeforeRelease`). */
let glNow: ProgramHolder | null = null;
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
export function noteUploads(gl?: ProgramHolder): { seen: Set<Disposable>; stop(): void } {
  if (!listening) {
    listening = true;
    for (const kind of [THREE.BufferGeometry, THREE.Material, THREE.Texture, THREE.RenderTarget, THREE.InstancedMesh]) {
      const proto = kind.prototype as unknown as { addEventListener(this: Disposable, type: string, listener: unknown): void };
      const add = proto.addEventListener;
      proto.addEventListener = function (type, listener) {
        if (type === 'dispose' && listener !== settleBeforeRelease) {
          if (seenNow) seenNow.add(this);
          if ((this as unknown as THREE.BufferGeometry).isBufferGeometry) noteDrawnWith(this as unknown as THREE.BufferGeometry);
          // Heard before the renderer's own listener, which lets the material's programs go.
          const dispatcher = this as unknown as THREE.EventDispatcher<{ dispose: object }>;
          if ((this as unknown as THREE.Material).isMaterial && !dispatcher.hasEventListener('dispose', settleBeforeRelease)) add.call(this, 'dispose', settleBeforeRelease);
        }
        add.call(this, type, listener);
      };
    }
    freeDetachedAttributes();
  }
  const seen = new Set<Disposable>();
  seenNow = seen;
  const renderer = gl ?? null;
  glNow = renderer;
  return {
    seen,
    stop() {
      if (seenNow === seen) seenNow = null;
      if (glNow === renderer) glNow = null;
    },
  };
}

type Program = { usedTimes: number; getUniforms(): unknown };
/** The renderer, as far as this file reads it: three.js keeps a material's programs, by variant, in its properties. */
type ProgramHolder = Pick<THREE.WebGLRenderer, 'debug'> & { properties?: { get(material: object): unknown } };

/**
 * Settles the programs that a material is about to let go of for good, as `settlePrograms` does for a closing
 * level: a program compiled ahead and never drawn with keeps its two shaders after it is deleted.
 *
 * A material can be disposed while its level is open: drei's Sparkles builds new points with a new material when
 * its count of dots changes, and many levels give their sparkles more dots in HD. The SD material, compiled ahead
 * (FirstFrames in PlayScreen.tsx) in a variant the frames then did not draw with, let its program go at the
 * SD/HD press, before the level closed and `settlePrograms` came: 2 shaders stayed in the kept context.
 */
function settleBeforeRelease(this: unknown, event: { target: object }) {
  const gl = glNow;
  const programs = (gl?.properties?.get(event.target) as { programs?: Map<string, Program> } | undefined)?.programs;
  if (!gl || !programs) return;
  // Only those that this release ends: a program another material shares is still in use.
  settle(gl, [...programs.values()].filter((p) => p.usedTimes === 1));
}

/** By geometry: the attributes and index it had when the renderer began to hold buffers for it. */
const drawnWith = new WeakMap<THREE.BufferGeometry, { attributes: Set<unknown>; index: THREE.BufferAttribute | null }>();

/** Notes what the geometry holds now: three.js hangs its "dispose" listener on a geometry as it first uploads it. */
function noteDrawnWith(geometry: THREE.BufferGeometry) {
  const had = drawnWith.get(geometry);
  const attributes = had?.attributes ?? new Set<unknown>();
  for (const a of Object.values(geometry.attributes ?? {})) attributes.add(a);
  drawnWith.set(geometry, { attributes, index: geometry.index ?? had?.index ?? null });
}

let freeing = false;

/**
 * Makes a geometry's `dispose` free the buffers of every attribute it was drawn with, also of one that was taken
 * off it since.
 *
 * three.js frees, when a geometry is disposed, the buffers of the attributes the geometry has at that moment. The
 * 3D layer takes a geometry's attributes off it before it disposes the geometry: a `<bufferGeometry>` with
 * `<bufferAttribute>` children, as drei's Sparkles and Stars are made, that leaves the scene while the level is
 * open has each of its attributes detached first, then the geometry disposed a moment later, with nothing left on
 * it to free. Each of its buffers stayed in the kept context for the rest of the sitting: 6 for every Sparkles
 * built anew (at each press of SD/HD, where the count of dots goes with it) or put away (level 3's win sparkles,
 * which can flash on for a frame before the winning pour and go again). A level that closes is not touched by
 * this: `releaseScene` disposes its geometries before the 3D layer takes anything off them.
 *
 * So the attributes a geometry had when it was first uploaded are noted (`noteDrawnWith`), and for its dispose
 * any of them it no longer holds are put back on it, under names of their own, for the moment that three.js
 * reads them.
 */
function freeDetachedAttributes() {
  if (freeing) return;
  freeing = true;
  const proto = THREE.BufferGeometry.prototype;
  const dispose = proto.dispose;
  proto.dispose = function (this: THREE.BufferGeometry) {
    const had = drawnWith.get(this);
    drawnWith.delete(this);
    if (!had) return dispose.call(this);
    const attributes = this.attributes as Record<string, unknown>;
    const now = new Set<unknown>(Object.values(attributes));
    if (this.index) now.add(this.index);
    const lent: string[] = [];
    for (const a of [...had.attributes, had.index]) {
      if (!a || now.has(a)) continue;
      const name = `(detached ${lent.length})`;
      attributes[name] = a;
      lent.push(name);
    }
    // An index taken off by the 3D layer is deleted, not set to null; three.js reads null as "none".
    if (this.index === undefined) this.index = null;
    try {
      dispose.call(this);
    } finally {
      for (const name of lent) delete attributes[name];
    }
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
  settle(gl, (gl.info?.programs ?? []) as { getUniforms(): unknown }[]);
}

function settle(gl: Pick<THREE.WebGLRenderer, 'debug'>, programs: { getUniforms(): unknown }[]) {
  if (!programs.length) return;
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
