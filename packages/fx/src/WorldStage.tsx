import type { WorldId } from '@riddle/engine';
import { Environment, Lightformer, Sky } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { memo, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { PostFX } from './PostFX';
import { useSettings } from './settings';
import { WORLDS, type WorldLook } from './worlds';

/**
 * True once the canvas has its event element, which is one commit after it mounts.
 *
 * drei's <Html> labels attach to that element and fall back to another one until it exists. A label
 * mounted too early therefore moves once, and drei then builds a second React root on the same DOM
 * node. The first root's late clean-up empties the node, so the label goes blank, and React throws
 * "removeChild ... not a child of this node" when that label is later taken away. Holding the scene
 * back until the element is known means every label attaches once and keeps a single root.
 */
function useCanvasConnected() {
  const connected = useThree((s) => Boolean(s.events.connected));
  // Latched, so a later reconnect can never unmount the scene and lose its state.
  const [ready, setReady] = useState(connected);
  useEffect(() => {
    if (connected) setReady(true);
  }, [connected]);
  return ready || connected;
}

/**
 * Counts the times the canvas's 3D context was handed back after it was lost.
 *
 * The world's soft reflections are drawn once, into a picture the GPU holds (drei's `Environment` with
 * `frames={1}`). A lost context takes that picture with it, and three.js sets itself up again with an empty
 * one: the level looks flatter (about 14% darker) until it is left. An iPhone can do this when the app comes
 * back from the background. A new count gives the reflections a new key, so they are made and drawn again,
 * once for each return of the context: the old picture is disposed as they go (and with it its blurred copy,
 * see `freeWith` in the app's sceneStage.ts), and nothing is drawn at each frame.
 *
 * Heard in a layout effect, so that it is listened for from the moment the reflections were first drawn:
 * those drawn while the context was lost (they draw nothing then) are drawn when it comes back.
 */
function useContextRestores() {
  const gl = useThree((s) => s.gl);
  const [restores, setRestores] = useState(0);
  useLayoutEffect(() => {
    const canvas = gl.domElement;
    const restored = () => setRestores((n) => n + 1);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => canvas.removeEventListener('webglcontextrestored', restored);
  }, [gl]);
  return restores;
}

/**
 * The world's soft reflections: a few lamps (`Lightformer`s), drawn once into a picture with six faces that shiny
 * surfaces mirror, and a blurred copy of it that three.js makes for them.
 *
 * Drawn once per level, and again only when what they show changes: another world's look, the picture's size
 * (SD or HD, which makes a new picture), or a new key (a 3D context handed back, see `useContextRestores`). The
 * play screen renders `WorldStage` at every change of the game, at the start and the end of each move, and
 * drei's `Environment` draws its picture again whenever it is rendered with lamps made anew, which an inline
 * list of them always is. That was a second picture and blurred copy at every move: about 0.9 s on a machine
 * that draws without a graphics chip, and wasted work on a phone. Kept apart and memoised, it is rendered again
 * only when its look or size changes or its key does, so the moves no longer hand drei new lamps.
 * `worldStageReflections.test.ts` and `reflections-after-lost-context.spec.ts` count the drawings.
 *
 * `memo(...)` is marked pure: the map imports from this package too, and a call at the top of a module that the
 * bundler must assume has side effects keeps the module, with drei and the whole 3D library, in the game's first
 * script (docs/level-loading.md; the build fails if it does, apps/web/firstScript.ts).
 */
const Reflections = /* @__PURE__ */ memo(function Reflections({ look, resolution }: { look: WorldLook; resolution: number }) {
  return (
    <Environment resolution={resolution} frames={1}>
      <Lightformer intensity={2} color={look.hemiSky} position={[0, 6, -8]} scale={[20, 6, 1]} />
      <Lightformer intensity={1.2} color={look.sunColor} position={[8, 4, 4]} scale={[6, 6, 1]} />
      <Lightformer intensity={0.6} color={look.hemiGround} position={[-8, -2, 2]} scale={[10, 4, 1]} rotation-y={Math.PI / 2} />
    </Environment>
  );
});

/**
 * Lighting, sky, fog, reflections and post-processing for a world.
 * The shell wraps every level scene in this, so levels only build their diorama.
 */
export function WorldStage({ world, children }: { world: WorldId; children: ReactNode }) {
  const look = WORLDS[world];
  const quality = useSettings((s) => s.quality);
  const high = quality === 'high';
  const ready = useCanvasConnected();
  const restores = useContextRestores();
  return (
    <>
      <color attach="background" args={[look.fog]} />
      <fog attach="fog" args={[look.fog, look.fogNear, look.fogFar]} />
      <Sky distance={450} sunPosition={look.sun} {...look.sky} />
      <hemisphereLight args={[look.hemiSky, look.hemiGround, look.hemiIntensity]} />
      <directionalLight
        position={look.sun}
        color={look.sunColor}
        intensity={look.sunIntensity}
        castShadow
        shadow-mapSize={high ? [2048, 2048] : [1024, 1024]}
        shadow-camera-left={-16}
        shadow-camera-right={16}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
        shadow-camera-near={1}
        shadow-camera-far={60}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      {/* Soft studio reflections, generated in-browser (no HDR download), and again after a lost context. */}
      <Reflections key={restores} look={look} resolution={high ? 256 : 64} />
      {ready && children}
      <PostFX />
    </>
  );
}
