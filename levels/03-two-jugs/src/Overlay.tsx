import { useFrame, useThree } from '@react-three/fiber';
import { grownPx } from '@riddle/fx';
import type { Vec3 } from '@riddle/fx';
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as THREE from 'three';

/** How close to the screen's edge a `keepOnScreen` overlay may come, in pixels. */
const EDGE = 8;

/**
 * Listens for nothing: it only marks the canvas as a thing that takes a tap. A browser that moves a finger's touch
 * onto the nearest button (Chromium does, for touches and for the click after them) leaves out every candidate that
 * holds another one, and the 3D layer listens on a box that holds the canvas and these overlays alike: so a touch on
 * the river a few pixels under a jug's buttons went to the nearest button, a greyed "Fill at pump" said "It's already
 * full!", and the jug was put down. Marked so, the canvas is a candidate of its own, holds the finger's point, and
 * wins it; a touch on a button's own face still goes to the button.
 */
const takesTaps = () => {};
/** How many interactive overlays each canvas has now: the mark goes with the last of them. */
const marked = new WeakMap<HTMLCanvasElement, number>();
function markCanvas(canvas: HTMLCanvasElement, by: 1 | -1) {
  const n = (marked.get(canvas) ?? 0) + by;
  marked.set(canvas, n);
  if (n === 1 && by === 1) canvas.addEventListener('click', takesTaps);
  if (n === 0) canvas.removeEventListener('click', takesTaps);
}

/**
 * HTML pinned to a point in the 3D scene.
 * Like drei's <Html center>, but its DOM root is created in a plain effect, so it always
 * mounts under React StrictMode (drei's version sometimes never shows up there).
 */
export function Overlay({
  position = [0, 0, 0],
  follow,
  children,
  zIndex = 5,
  interactive = false,
  anchor = 'center',
  shrink = false,
  keepOnScreen = false,
}: {
  position?: Vec3;
  /** Pin to this object (plus `position` as an offset) instead of a fixed point. */
  follow?: RefObject<THREE.Object3D | null>;
  children: ReactNode;
  zIndex?: number;
  /** The HTML takes touches, where it is drawn. Without this, touches pass through it to the scene. */
  interactive?: boolean;
  /** 'bottom' puts the point under the HTML instead of at its middle. */
  anchor?: 'center' | 'bottom';
  /** Scale down on narrow (phone) screens. */
  shrink?: boolean;
  /** Nudge the HTML back inside the screen when its point would put part of it over an edge. */
  keepOnScreen?: boolean;
}) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const el = useRef<HTMLDivElement | null>(null);
  const root = useRef<Root | null>(null);
  const v = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const parent = gl.domElement.parentNode as HTMLElement | null;
    if (!parent) return;
    const div = document.createElement('div');
    // This root only carries the HTML to its point. Its own box is as large as the HTML but lies down and to the right
    // of the point (the HTML is drawn shifted up and left, to sit on the point), over the scene, where nothing is drawn:
    // so it never takes a touch. An `interactive` overlay's HTML takes them itself (below).
    div.style.cssText = `position:absolute;top:0;left:0;z-index:${zIndex};pointer-events:none;will-change:transform;visibility:hidden;`;
    parent.appendChild(div);
    const r = createRoot(div);
    if (interactive) markCanvas(gl.domElement, 1);
    el.current = div;
    root.current = r;
    return () => {
      el.current = null;
      root.current = null;
      div.remove();
      if (interactive) markCanvas(gl.domElement, -1);
      // Unmount after React finishes the current render.
      setTimeout(() => r.unmount(), 0);
    };
  }, [gl, zIndex, interactive]);

  useEffect(() => {
    // Touches go to the HTML where it is drawn, and only if it is `interactive`: everywhere else they reach the scene.
    root.current?.render(<div style={{ transform: `${anchor === 'bottom' ? 'translate(-50%,-100%)' : 'translate(-50%,-50%)'}${shrink ? ` scale(${Math.min(1, Math.max(0.62, size.width / 760))})` : ''}`, transformOrigin: anchor === 'bottom' ? '50% 100%' : '50% 50%', pointerEvents: interactive ? 'auto' : 'none' }}>{children}</div>);
  });

  useFrame(() => {
    const div = el.current;
    if (!div) return;
    v.set(...position);
    if (follow?.current) follow.current.localToWorld(v);
    v.project(camera);
    const behind = v.z > 1;
    div.style.visibility = behind ? 'hidden' : 'visible';
    let x = ((v.x + 1) / 2) * size.width;
    let y = ((1 - v.y) / 2) * size.height;
    const box = keepOnScreen ? (div.firstElementChild as HTMLElement | null) : null;
    if (box) {
      // Layout sizes, so the pop-in animation does not make the menu wander.
      const w = box.offsetWidth;
      const h = box.offsetHeight;
      const above = anchor === 'bottom' ? h : h / 2;
      const below = h - above;
      x = Math.min(Math.max(x, w / 2 + EDGE), Math.max(size.width - w / 2 - EDGE, w / 2 + EDGE));
      y = Math.min(Math.max(y, above + EDGE), Math.max(size.height - below - EDGE, above + EDGE));
    }
    div.style.transform = `translate3d(${x}px,${y}px,0)`;
  });

  return null;
}

/** A pill bubble, same look as the shared props Bubble. */
export function Pill({ children, tone = 'white' }: { children: ReactNode; tone?: 'white' | 'gold' }) {
  return (
    <div
      style={{
        background: tone === 'gold' ? '#ffd166' : '#ffffff',
        color: '#1f2937',
        padding: '4px 14px',
        borderRadius: 999,
        fontFamily: 'Fredoka, system-ui, sans-serif',
        fontWeight: 700,
        // Grows with the player's text size setting, as the shared speech bubbles do (docs/larger-text.md).
        fontSize: grownPx(22),
        boxShadow: '0 6px 16px rgba(0,0,0,.3)',
        whiteSpace: 'nowrap',
        animation: 'jugs-pop .35s cubic-bezier(.34,1.56,.64,1)',
      }}
    >
      <style>{`@keyframes jugs-pop{from{transform:scale(0)}to{transform:scale(1)}}`}</style>
      {children}
    </div>
  );
}
