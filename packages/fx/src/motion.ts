import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';

export type Vec3 = [number, number, number];

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** One leg of a path. */
export interface PathSegment {
  to: Vec3;
  /** Peak height of the arc. 0 = glide. */
  height?: number;
  durationMs: number;
  /** Wait before this leg starts. */
  delayMs?: number;
  /** Called when this leg ends (good for a sound). */
  onEnd?: () => void;
  /** Called when this leg starts. */
  onStart?: () => void;
  /**
   * Ride along with another object for this leg (e.g. a passenger in a boat): the position is
   * `follow.position + offset` every frame, so the two can never drift apart. `to` is ignored.
   */
  follow?: RefObject<THREE.Object3D | null>;
  offset?: Vec3;
}

/** When the next leg counts from: the moment this one was due to end (a path kept to the clock), or now. */
export function legEnd(clocked: boolean, start: number, seg: Pick<PathSegment, 'durationMs' | 'delayMs'>, now = performance.now()): number {
  return clocked ? Math.min(now, start + (seg.delayMs ?? 0) + Math.max(seg.durationMs, 1)) : now;
}

/**
 * Plays a sequence of hops/glides on an object whenever `key` changes.
 * On the first render the object is placed at the last segment's end, no animation.
 * Use this so that nothing teleports.
 */
export function usePath(
  ref: RefObject<THREE.Object3D | null>,
  segments: PathSegment[],
  key: string,
  opts: {
    face?: boolean;
    faceOffset?: number;
    /**
     * When the change that `key` stands for was made (`performance.now()`, read while rendering). Given, the
     * path keeps to the clock from that moment: it counts from then, and each leg starts when the one before
     * was due to end. So a path as long as a move's busy time is over when the busy time is, however late the
     * first frame after the change was drawn. Left out, the path counts from its first effect and each leg
     * from the frame the one before ended in, as it always has.
     */
    startedAt?: number;
  } = {},
) {
  const { face = true, faceOffset = 0 } = opts;
  const startedAt = useRef(opts.startedAt);
  startedAt.current = opts.startedAt;
  const run = useRef<{ segs: PathSegment[]; start: number; from: THREE.Vector3; index: number; started: boolean; clocked: boolean } | null>(null);
  const segsRef = useRef(segments);
  segsRef.current = segments;
  const first = useRef(true);

  useEffect(() => {
    const obj = ref.current;
    const segs = segsRef.current;
    if (!obj || segs.length === 0) return;
    if (first.current) {
      first.current = false;
      obj.position.set(...segs[segs.length - 1].to);
      return;
    }
    const at = startedAt.current;
    run.current = { segs, start: at ?? performance.now(), from: obj.position.clone(), index: 0, started: false, clocked: at != null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useFrame(() => {
    const r = run.current;
    const obj = ref.current;
    if (!r || !obj || r.index >= r.segs.length) return;
    const seg = r.segs[r.index];
    const elapsed = performance.now() - r.start - (seg.delayMs ?? 0);
    if (elapsed < 0) return;
    if (!r.started) {
      r.started = true;
      seg.onStart?.();
    }
    const t = Math.min(elapsed / Math.max(seg.durationMs, 1), 1);
    if (seg.follow?.current) {
      const [ox, oy, oz] = seg.offset ?? [0, 0, 0];
      obj.position.copy(seg.follow.current.position).add(new THREE.Vector3(ox, oy, oz));
      if (t >= 1) {
        seg.onEnd?.();
        r.from = obj.position.clone();
        r.start = legEnd(r.clocked, r.start, seg);
        r.index += 1;
        r.started = false;
      }
      return;
    }
    const to = new THREE.Vector3(...seg.to);
    obj.position.lerpVectors(r.from, to, easeInOut(t));
    obj.position.y += Math.sin(Math.PI * t) * (seg.height ?? 0);
    if (face) {
      const dx = to.x - r.from.x;
      const dz = to.z - r.from.z;
      if (Math.abs(dx) + Math.abs(dz) > 0.05) {
        let d = Math.atan2(dx, dz) + faceOffset - obj.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        obj.rotation.y += d * 0.15;
      }
    }
    if (t >= 1) {
      seg.onEnd?.();
      r.from = to.clone();
      r.start = legEnd(r.clocked, r.start, seg);
      r.index += 1;
      r.started = false;
    }
  });
}

/**
 * When `key` last changed, as `performance.now()` read in the drawing that brought the change: what usePath's
 * `startedAt` wants. The first drawing counts as a change.
 */
export function useChangedAt(key: string): number {
  const at = useRef<{ key: string; t: number } | null>(null);
  if (at.current?.key !== key) at.current = { key, t: performance.now() };
  return at.current.t;
}

/** Single hop to `target` whenever it changes. */
export function useHopTo(
  ref: RefObject<THREE.Object3D | null>,
  target: Vec3,
  opts: { height?: number; durationMs?: number; delayMs?: number; face?: boolean } = {},
) {
  usePath(ref, [{ to: target, height: opts.height ?? 0.8, durationMs: opts.durationMs ?? 600, delayMs: opts.delayMs }], target.join(','), {
    face: opts.face,
  });
}

/** Gently turn an object to a yaw angle each frame. */
export function useFaceYaw(ref: RefObject<THREE.Object3D | null>, yaw: number, speed = 4) {
  useFrame((_, dt) => {
    const o = ref.current;
    if (!o) return;
    let d = yaw - o.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    o.rotation.y += d * Math.min(1, dt * speed);
  });
}

/** Seeded random numbers, so scenery is the same on every load. */
export function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
