import { useFrame } from '@react-three/fiber';
import { easeInOut, type Vec3 } from '@riddle/fx';
import { useRef, type ReactNode } from 'react';
import * as THREE from 'three';

/**
 * Carries its children to `to` whenever `to` changes: a hop of `ms` milliseconds with an arc `hop` high, after
 * a wait of `delay`. It starts where it is first drawn, and every later change starts from where the piece is
 * at that moment, so nothing ever jumps. `quick` (an undo or a restart) goes back fast, low and at once.
 * `scale` eases the same way (a piece that is put away shrinks as it lands).
 * Timed by the wall clock, not the scene's: with Reduce Motion on a piece still goes where the move sends it.
 */
export function Glide({
  to,
  hop = 0.6,
  ms = 450,
  delay = 0,
  quick = false,
  scale = 1,
  onLand,
  children,
}: {
  to: Vec3;
  hop?: number;
  ms?: number;
  delay?: number;
  quick?: boolean;
  scale?: number;
  /** Called once when a hop that was not `quick` lands. */
  onLand?: () => void;
  children: ReactNode;
}) {
  const g = useRef<THREE.Group>(null);
  const run = useRef<{ from: THREE.Vector3; fromScale: number; to: Vec3; toScale: number; start: number; ms: number; hop: number; land?: () => void } | null>(null);
  const first = useRef({ to, scale });
  const aim = useRef({ to, scale });
  if (aim.current.to.some((v, i) => v !== to[i]) || aim.current.scale !== scale) {
    aim.current = { to, scale };
    const now = performance.now();
    const at = g.current;
    run.current = {
      from: at ? at.position.clone() : new THREE.Vector3(...to),
      fromScale: at ? at.scale.x : scale,
      to,
      toScale: scale,
      start: now + (quick ? 0 : delay),
      ms: quick ? 220 : ms,
      hop: quick ? 0.15 : hop,
      land: quick ? undefined : onLand,
    };
  }
  useFrame(() => {
    const r = run.current;
    const o = g.current;
    if (!r || !o) return;
    const e = performance.now() - r.start;
    if (e < 0) return;
    const t = Math.min(e / Math.max(r.ms, 1), 1);
    const k = easeInOut(t);
    o.position.set(r.from.x + (r.to[0] - r.from.x) * k, r.from.y + (r.to[1] - r.from.y) * k + Math.sin(Math.PI * t) * r.hop, r.from.z + (r.to[2] - r.from.z) * k);
    o.scale.setScalar(r.fromScale + (r.toScale - r.fromScale) * k);
    if (t >= 1) {
      run.current = null;
      r.land?.();
    }
  });
  return (
    <group ref={g} position={first.current.to} scale={first.current.scale}>
      {children}
    </group>
  );
}
