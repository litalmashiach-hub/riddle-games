import { createRoot, events as createPointerEvents, extend, unmountComponentAtNode, type ReconcilerRoot, type RenderProps, type RootState } from '@react-three/fiber';
import { Component, Suspense, useCallback, useEffect, useInsertionEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import { hasTestFlag } from '../appShell';
import { stageClosing, stageFree, stagesMade, takeStageFor, type Stage } from './sceneStage';

// The 3D layer's own <Canvas> lists three.js's classes for its elements (<mesh>, <group>) when it mounts.
// This file stands in for it, so it does the same.
extend(THREE as any);

type Config = RenderProps<HTMLCanvasElement>;

interface Props {
  children: ReactNode;
  /** How sharp the picture is: the SD/HD switch. */
  dpr: Config['dpr'];
  /** The level's camera, as the 3D layer makes it for each level. */
  camera: Config['camera'];
  /** The 3D layer's pointer events, or the app's own (sceneTaps). */
  events?: Config['events'];
  onPointerMissed?: (event: MouseEvent) => void;
  /** Called once per level, when its scene exists and nothing has been drawn yet. */
  onCreated?: (state: RootState) => void;
}

/**
 * A level's scene is given this long to be taken down before the next one stops waiting for it. It takes a few
 * milliseconds; the wait runs out only if the scene never got as far as being drawn (no context, a root that
 * could not be set up). It is a backstop, so it is left long: cut short, a slow phone's cleanups of a large scene
 * could still be running when the next level starts to draw.
 */
const CLOSE_WAIT_MS = 1000;

interface Held {
  stage: Stage;
  /** What the 3D layer knows this level's root by. Never in the page, and never given a context. */
  handle: HTMLCanvasElement;
  root: ReconcilerRoot<HTMLCanvasElement>;
  /** Kept when the level's scene has been taken down: all of it unmounted, every cleanup of its own run. */
  gone: Promise<void>;
  tellGone(): void;
}

/**
 * The play screen's canvas. It looks and behaves as the 3D layer's own <Canvas> did here (drawn on demand, with
 * shadows, colours as the levels set them), with one difference: the <canvas> element and its 3D context are
 * not this level's own. They are the sitting's (sceneStage.ts): put into this screen when the level opens,
 * and left alive, out of the page, when it closes.
 *
 * Each level still gets a root of the 3D layer to itself: its own scene, camera, clock and events, made when
 * it opens and taken down when it closes, exactly as before. Only the renderer under them is shared. A level
 * that opens while the one before is still being taken down ("Next level") waits for that, a few milliseconds,
 * so two scenes never draw with the one renderer at once.
 *
 * An error is thrown on to the screen's own boundary (SceneGuard): no 3D context from the device, or a scene
 * that threw while it was made.
 */
export function SceneCanvas({ children, dpr, camera, events = createPointerEvents, onPointerMissed, onCreated }: Props) {
  const [error, setError] = useState<{ thrown: unknown } | null>(null);
  if (error) throw error.thrown;

  /** Takes the taps: the 3D layer listens here. */
  const wrap = useRef<HTMLDivElement>(null);
  /** Measured for the picture's size. The canvas goes in it, and beside the canvas the levels' own labels. */
  const box = useRef<HTMLDivElement>(null);
  const size = useBounds(box);
  const held = useRef<Held | null>(null);
  /** What the stage knows this screen by while it has it: the same object for the screen's whole life. */
  const [me] = useState(() => ({}));
  const [, lookAgain] = useReducer((n: number) => n + 1, 0);

  // The latest callbacks, behind ones that never change: a new function is no new configuration.
  const missed = useRef(onPointerMissed);
  missed.current = onPointerMissed;
  const pointerMissed = useCallback((event: MouseEvent) => missed.current?.(event), []);
  const created = useRef(onCreated);
  created.current = onCreated;

  // Only this screen's final removal ends the level's root (an insertion effect is not replayed, as layout
  // effects are in development). The renderer stays: the stage's copy of "lose the context" does nothing.
  useInsertionEffect(
    () => () => {
      const h = held.current;
      held.current = null;
      if (!h) return;
      // The 3D layer takes the root down once the scene's last cleanups have run, and then tells the renderer to
      // lose its context (not this one: see sceneStage.ts). The next level waits for the scene's own parts to be
      // gone, and no longer than CLOSE_WAIT_MS.
      unmountComponentAtNode(h.handle);
      stageClosing(h.stage, Promise.race([h.gone, new Promise<void>((resolve) => setTimeout(resolve, CLOSE_WAIT_MS))]), me);
    },
    [me],
  );

  useLayoutEffect(() => {
    const into = box.current;
    if (!into || !size || size.width <= 0 || size.height <= 0) return;
    let h = held.current;
    if (!h) {
      let busy: Promise<void> | null;
      try {
        // Another play screen that still has the stage is refused here: loudly in development (sceneStage.ts).
        busy = stageFree(me);
      } catch (thrown) {
        setError({ thrown });
        return;
      }
      if (busy) {
        let live = true;
        void busy.then(() => live && lookAgain());
        return () => {
          live = false;
        };
      }
      try {
        // A throw before the stage is held here hands it straight back (takeStageFor): nothing would hand it back later.
        h = held.current = takeStageFor(me, (stage) => {
          // `?debug` shows the stage to the play-through tests: its renderer, and how many contexts were made.
          if (hasTestFlag('debug')) (window as any).__stage = { gl: stage.gl, made: stagesMade };
          // In the page before the scene is made: the levels' labels look for the canvas's parent.
          into.appendChild(stage.canvas);
          const handle = document.createElement('canvas');
          let tellGone!: () => void;
          const gone = new Promise<void>((resolve) => (tellGone = resolve));
          return { stage, handle, root: createRoot(handle), gone, tellGone };
        });
      } catch (thrown) {
        setError({ thrown });
        return;
      }
    }
    const { root, stage, tellGone } = h;
    root
      .configure({
        gl: stage.gl,
        events,
        // Drawn only when something changes, and at 30 frames a second at rest (see DrawOnChange).
        frameloop: 'demand',
        shadows: true,
        flat: true,
        dpr,
        camera,
        size,
        onPointerMissed: pointerMissed,
        onCreated: (state) => {
          state.events.connect?.(wrap.current);
          created.current?.(state);
        },
      })
      .catch((thrown: unknown) => setError({ thrown }));
    if (root.ready.status === 'fulfilled') {
      // LastOut stands beside the scene's boundary, not in it: a scene that throws as it is made leaves the
      // boundary empty, and LastOut must still be there to tell when the root is gone.
      root.render(
        <>
          <SceneErrors report={(thrown) => setError({ thrown })}>
            <Suspense fallback={null}>{children}</Suspense>
          </SceneErrors>
          <LastOut tell={tellGone} />
        </>,
      );
    }
  });

  return (
    <div ref={wrap} style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', pointerEvents: 'auto' }}>
      <div ref={box} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}

/** An error thrown inside the scene is handed to the page's side, which throws it on. */
class SceneErrors extends Component<{ children: ReactNode; report(error: unknown): void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.report(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Tells when the scene beside it has been taken down. React runs a removed tree's last cleanups (those of
 * `useEffect`) in one go, after everything else of the tree is gone; this one is among them, and whoever waits
 * for the promise behind `tell` goes on right after that go.
 */
function LastOut({ tell }: { tell(): void }) {
  useEffect(() => tell, [tell]);
  return null;
}

type Bounds = NonNullable<Config['size']>;

/** The element's place and size on the screen, kept up as the screen turns or the window changes. */
function useBounds(ref: RefObject<HTMLElement | null>): Bounds | null {
  const [bounds, setBounds] = useState<Bounds | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      setBounds((old) => (old && old.width === r.width && old.height === r.height && old.top === r.top && old.left === r.left ? old : { width: r.width, height: r.height, top: r.top, left: r.left }));
    };
    read();
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(read) : null;
    watch?.observe(el);
    window.addEventListener('resize', read);
    return () => {
      watch?.disconnect();
      window.removeEventListener('resize', read);
    };
  }, [ref]);
  return bounds;
}
