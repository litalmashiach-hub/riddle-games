import { useFrame, useThree } from '@react-three/fiber';
import { grownPx } from '@riddle/fx';
import type { Vec3 } from '@riddle/fx';
import { clearOfHud, hudReader, safeInsets } from '@riddle/props';
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as THREE from 'three';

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
  clearOfBars = false,
}: {
  position?: Vec3;
  /** Pin to this object (plus `position` as an offset) instead of a fixed point. */
  follow?: RefObject<THREE.Object3D | null>;
  children: ReactNode;
  zIndex?: number;
  interactive?: boolean;
  /** 'bottom' puts the point under the HTML instead of at its middle. */
  anchor?: 'center' | 'bottom';
  /** Scale down on narrow (phone) screens. */
  shrink?: boolean;
  /**
   * Keep it whole on the screen and clear of the shell's bars and buttons, at every text size: where it would run off
   * the screen or under the top bar it steps the least it takes (clearOfHud), else it stays on its point. Grown with
   * the player's text size, the jar cheer over the end jars of level 25 ran off a small iPhone held sideways
   * (667 by 375) and over the top bar's round buttons. Only for `anchor="center"`.
   */
  clearOfBars?: boolean;
}) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const el = useRef<HTMLDivElement | null>(null);
  const root = useRef<Root | null>(null);
  const v = useMemo(() => new THREE.Vector3(), []);
  const hud = useMemo(() => (clearOfBars ? hudReader(gl.domElement, true) : null), [clearOfBars, gl]);

  useEffect(() => {
    const parent = gl.domElement.parentNode as HTMLElement | null;
    if (!parent) return;
    const div = document.createElement('div');
    div.style.cssText = `position:absolute;top:0;left:0;z-index:${zIndex};pointer-events:${interactive ? 'auto' : 'none'};will-change:transform;visibility:hidden;`;
    parent.appendChild(div);
    const r = createRoot(div);
    el.current = div;
    root.current = r;
    return () => {
      el.current = null;
      root.current = null;
      div.remove();
      // Unmount after React finishes the current render.
      setTimeout(() => r.unmount(), 0);
    };
  }, [gl, zIndex, interactive]);

  useEffect(() => {
    root.current?.render(<div style={{ transform: `${anchor === 'bottom' ? 'translate(-50%,-100%)' : 'translate(-50%,-50%)'}${shrink ? ` scale(${Math.min(1, Math.max(0.62, size.width / 760))})` : ''}`, transformOrigin: anchor === 'bottom' ? '50% 100%' : '50% 50%' }}>{children}</div>);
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
    const box = div.firstElementChild as HTMLElement | null;
    if (hud && box && box.offsetWidth > 0) [x, y] = clearPlace(gl.domElement, [x, y], box, size, hud());
    div.style.transform = `translate3d(${x}px,${y}px,0)`;
  });

  return null;
}

/**
 * A pill pops in from nothing and overshoots its size on the way (Pill's `ff-pop`, about a tenth larger at its
 * height), so it is kept clear at that size: whole on the screen through its pop-in too.
 */
const POP_OVERSHOOT = 1.1;

/**
 * Where an Overlay drawn with its middle at `at` (the canvas's pixels) goes to be whole on the screen, inside its safe
 * area, and clear of the shell's bars and buttons (`hud`, page boxes): as packages/props' hudClearAt, at every text size.
 */
function clearPlace(canvas: HTMLCanvasElement, at: [number, number], box: HTMLElement, view: { width: number; height: number }, hud: { x: number; y: number; w: number; h: number }[]) {
  const origin = canvas.getBoundingClientRect();
  const boxes = hud.map((r) => ({ x: r.x - origin.left, y: r.y - origin.top, w: r.w, h: r.h }));
  const safe = safeInsets();
  const edges = {
    left: Math.max(0, safe.left - origin.left),
    top: Math.max(0, safe.top - origin.top),
    right: Math.max(0, origin.left + view.width - (innerWidth - safe.right)),
    bottom: Math.max(0, origin.top + view.height - (innerHeight - safe.bottom)),
  };
  return clearOfHud(at, { w: box.offsetWidth * POP_OVERSHOOT, h: box.offsetHeight * POP_OVERSHOOT }, [0.5, 0.5], view, boxes, 6, edges);
}

/** A pill bubble, same look as the shared props Bubble. */
export function Pill({ children, tone = 'white' }: { children: ReactNode; tone?: 'white' | 'gold' | 'red' }) {
  return (
    <div
      style={{
        background: tone === 'gold' ? '#ffd166' : tone === 'red' ? '#ef476f' : '#ffffff',
        color: tone === 'red' ? '#ffffff' : '#1f2937',
        padding: '4px 14px',
        borderRadius: 999,
        fontFamily: 'Fredoka, system-ui, sans-serif',
        fontWeight: 700,
        // Grows with the player's text size setting, as the shared speech bubbles do (docs/larger-text.md).
        fontSize: grownPx(22),
        boxShadow: '0 6px 16px rgba(0,0,0,.3)',
        whiteSpace: 'nowrap',
        animation: 'ff-pop .35s cubic-bezier(.34,1.56,.64,1)',
      }}
    >
      <style>{`@keyframes ff-pop{from{transform:scale(0)}to{transform:scale(1)}}`}</style>
      {children}
    </div>
  );
}
