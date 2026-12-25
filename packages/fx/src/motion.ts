import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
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

/** A path being played: where usePath keeps its place between frames. */
export interface PathRun {
  segs: PathSegment[];
  /** When the current leg counts from (its delay is waited out from here). */
  start: number;
  /** Where the current leg starts. */
  from: THREE.Vector3;
  /** The current leg. `segs.length` once the path is over. */
  index: number;
  /** Whether the current leg's `onStart` has been called. */
  started: boolean;
  /** Kept to the clock (usePath's `startedAt` was given). */
  clocked: boolean;
}

/**
 * One frame of a path, drawn at `now`: moves `obj` along the current leg and closes it once its time is up.
 * A path kept to the clock closes in this one frame every leg that is already due, in order, each one's
 * `onStart` and `onEnd` called once, and leaves the object where the clock says it is: so after a few long
 * frames in a row no leg (like a rider's hop off the boat) is still running when the move's busy time is over.
 * A path that is not kept to the clock closes at most one leg a frame and starts the next in the frame after,
 * as it always has. usePath calls this from its frame loop; it is exported for tests.
 */
export function advancePath(r: PathRun, obj: THREE.Object3D, now: number, face = true, faceOffset = 0): void {
  while (r.index < r.segs.length) {
    const seg = r.segs[r.index];
    const elapsed = now - r.start - (seg.delayMs ?? 0);
    if (elapsed < 0) return;
    if (!r.started) {
      r.started = true;
      seg.onStart?.();
    }
    const t = Math.min(elapsed / Math.max(seg.durationMs, 1), 1);
    let to: THREE.Vector3;
    if (seg.follow?.current) {
      const [ox, oy, oz] = seg.offset ?? [0, 0, 0];
      obj.position.copy(seg.follow.current.position).add(new THREE.Vector3(ox, oy, oz));
      to = obj.position.clone();
    } else {
      to = new THREE.Vector3(...seg.to);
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
    }
    if (t < 1) return;
    seg.onEnd?.();
    r.from = to;
    r.start = legEnd(r.clocked, r.start, seg, now);
    r.index += 1;
    r.started = false;
    if (!r.clocked) return;
  }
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
  const run = useRef<PathRun | null>(null);
  const segsRef = useRef(segments);
  segsRef.current = segments;
  const first = useRef(true);

  const start = () => {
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
  };
  // A path kept to the clock starts in the commit of the drawing that brought the change (a layout effect), so no frame
  // is drawn with the change made and the path not yet started. A drawing that is not a touch's own is followed by its
  // passive effects a task later, and a frame drawn in between showed a stone that the game had already slid, still in
  // its old place, with taps open again. A path not kept to the clock starts in a passive effect, as it always has.
  useLayoutEffect(() => {
    if (startedAt.current != null) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (startedAt.current == null) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useFrame(() => {
    const r = run.current;
    const obj = ref.current;
    if (!r || !obj) return;
    advancePath(r, obj, performance.now(), face, faceOffset);
  });
}

/**
 * When a key that has just changed counts from (useChangedAt). `seen` is the session's stamp as it stood when the key
 * last changed (undefined: never, this is the first drawing), `movedAt` the stamp now (SceneProps.movedAt), `now` the
 * clock in the drawing that brings the change. If the stamp has moved on since the key last changed, the session has
 * made a change since, and that change is what changed the key: it counts from when the session made it (never from a
 * moment still to come). Otherwise (a pick) it counts from now.
 *
 * The stamp is compared, not the time of the key's last change: a scene can draw a change of its own (a pick let go as
 * the move is made) after the session has made the move but before it draws the move, and that drawing is later than
 * the stamp.
 */
export function changedAtFor(seen: number | undefined, movedAt: number | undefined, now: number): number {
  if (seen == null || movedAt == null || movedAt === seen) return now;
  return Math.min(movedAt, now);
}

/**
 * When `key` last changed: what usePath's `startedAt` wants. The first drawing counts as a change.
 *
 * Without `movedAt`, a change counts from the drawing that brought it (`performance.now()` read then). That drawing
 * comes at once after a touch, but a task later after a move made from a held tap or a timer, and a slow frame or task
 * in between put the whole animation that much later than the game's lock: a piece was still moving when the game
 * took taps again.
 *
 * With `movedAt` (the scene's SceneProps.movedAt), a change that the session made counts from when the session made
 * it, as the lock does. Give it only for a key that every move, Undo, Redo and Restart changes (one with the move count
 * and the restart count in it), or that nothing else changes: a change of the key by anything else (a pick) counts
 * from its own drawing, as long as the session has made no change since the key last changed.
 */
export function useChangedAt(key: string, movedAt?: number): number {
  const at = useRef<{ key: string; t: number; seen: number | undefined } | null>(null);
  if (at.current?.key !== key) {
    const now = performance.now();
    at.current = { key, t: at.current ? changedAtFor(at.current.seen, movedAt, now) : now, seen: movedAt };
  }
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
