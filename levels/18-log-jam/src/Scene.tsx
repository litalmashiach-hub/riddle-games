import type { SceneProps } from '@riddle/engine';
import { Html } from '@react-three/drei';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Burst, ComicWord, DizzyStars, FocusCam, LiftPress, PRESS_SLOP, Shake, clickGuard, liftTapped, reducedMotion, sfx, useChangedAt, useHeldTap, usePath, usePhases, type PathSegment, type Vec3, grownPx } from '@riddle/fx';
import { HintRing, HintSpare, PlaceLabels, RefusalMark, toon, useRefusal, useHudClear } from '@riddle/props';
import { useCursor } from '@react-three/drei';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { pond } from './audio';
import { Dottie, Duckling, type DuckMood } from './Duck';
import { BOB, CELL_SPARES, EXIT_Z, FLOAT_Y, GRID_LABELS, HALF, LAGOON, LOG_R, MOVE_MS, PICK_LIFT, RAFT_HOME, SAIL_MS, SLIDE_MS, cellX, cellZ, pieceCenter } from './layout';
import { Frog, LogFlowers, LogModel, LogMushrooms, RaftModel, Snail } from './Logs';
import { Pond } from './Pond';
import { useJam } from './context';
import { EXIT_ROW, SIZE, type Move, type Piece, type State } from './rules';

export { MOVE_MS };

type Phase = 'huff' | 'hop' | 'slip' | 'splash' | 'after';
const PHASES: [Phase, number][] = [
  ['huff', 900],
  ['hop', 1500],
  ['slip', 650],
  ['splash', 1300],
  ['after', 60000],
];
/** Dottie's hops along the logs share this much of the 'hop' beat, each after a short crouch. */
const HOPS_MS = 1400;
const hopMs = (hops: number) => HOPS_MS / Math.max(1, hops);
const HOP_CROUCH = 0.15;

/** The grid cell a piece's leading end moves into when it slides to `to`. */
function leadCell(pc: Piece, from: number, to: number): [number, number] {
  const k = to > from ? to + pc.len - 1 : to;
  return pc.axis === 'h' ? [pc.line, k] : [k, pc.line];
}

const DUCKLING_HOME: Vec3[] = [
  [LAGOON.x + 0.9, 0.02, LAGOON.z - 0.9],
  [LAGOON.x + 1.25, 0.02, LAGOON.z - 0.4],
  [LAGOON.x + 0.95, 0.02, LAGOON.z + 0.15],
];
const DUCKLING_PARTY: Vec3[] = [
  [RAFT_HOME[0] + 1.05, 0.02, RAFT_HOME[2] - 0.45],
  [RAFT_HOME[0] + 1.15, 0.02, RAFT_HOME[2] + 0.15],
  [RAFT_HOME[0] + 0.6, 0.02, RAFT_HOME[2] + 0.62],
];

export function Scene({ state, lastMove, status, play, busy, hint, resetCount, moveCount, movedAt }: SceneProps<State, Move>) {
  const { pieces: PIECES, patience: PATIENCE, grid, reach } = useJam();
  // Grown with the player's text size, a readout over the scene keeps clear of the shell's bars and buttons (useHudClear).
  const grumpClear = useHudClear<HTMLDivElement>();
  const [selected, setSelected] = useState<number | null>(null);
  const [snap, setSnap] = useState(0);
  const [burst, setBurst] = useState(0);
  const [splashBurst, setSplashBurst] = useState(0);
  const [shake, setShake] = useState(0);

  // Is the latest change a new move (animate it) or an undo / restart (glide back fast)?
  // Worked out during render so the first frame of the move already knows.
  const dir = useRef({ count: moveCount, reset: resetCount, forward: false });
  if (dir.current.count !== moveCount || dir.current.reset !== resetCount) {
    dir.current = { count: moveCount, reset: resetCount, forward: resetCount === dir.current.reset && moveCount > dir.current.count };
    if (selected !== null) setSelected(null);
  }
  const forward = dir.current.forward;

  const won = status.kind === 'won';
  const lost = status.kind === 'lost';
  const over = won || lost;
  const locked = busy || over;
  // The fail scene lives only while the loss stands. An undo or a restart ends it in the very draw that takes
  // the loss back, not one draw later when the timed phase has caught up, and with it the sounds still to come.
  const failing = lost && !busy;
  const timedPhase = usePhases(failing, PHASES);
  const phase = failing ? timedPhase : null;
  // What the splash asks at the moment it is due: does the loss still stand? Set as the scene is drawn.
  const stillFailing = useRef(failing);
  stillFailing.current = failing;

  useEffect(() => {
    if (!won) return;
    const t = setTimeout(() => {
      setBurst((b) => b + 1);
      pond.sparkle();
      pond.quack(0, 1);
      pond.peep(0.15);
      pond.peep(0.3);
      pond.peep(0.42);
    }, forward ? SLIDE_MS + SAIL_MS - 200 : 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won]);

  // The fail beats: sounds and the screen shake. (The boing of each hop comes from FailDuck, with the hop.)
  // A layout effect, so that an undo, a restart or leaving the level takes the splash back in the same step
  // that takes the fail scene away. A plain effect's cleanup waits for the next drawn frame, and on a slow
  // device a sound that falls due during that frame would still play.
  useLayoutEffect(() => {
    if (phase === 'huff') {
      pond.quack(0, 0.8);
      pond.quack(0.18, 0.75);
      pond.quack(0.36, 0.7);
    } else if (phase === 'slip') sfx.squeak();
    else if (phase === 'splash') {
      const t = setTimeout(() => {
        if (!stillFailing.current) return;
        pond.bigSplash();
        setSplashBurst((b) => b + 1);
        setShake((s) => s + 1);
      }, 380);
      return () => clearTimeout(t);
    } else if (phase === 'after') {
      sfx.sadTrombone();
      pond.peep(0.6);
      pond.peep(0.75);
      pond.croak(1.0);
    }
  }, [phase]);

  // ---- Dragging ----
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const pieceRefs = useMemo(() => PIECES.map(() => ({ current: null as THREE.Group | null })), []);
  const drag = useRef<{
    i: number;
    start: THREE.Vector3;
    base: number;
    min: number;
    max: number;
    off: number;
    moved: boolean;
    /** The touch began on this log's unseen box over a glowing ring: a tap there is the ring's, a drag the log's. */
    ring: boolean;
    /** The finger that holds this drag: only its own moves and lift count. */
    id: number;
    /** Another finger came down meanwhile: a press that did not slide is then no tap (a two-finger gesture). */
    two: boolean;
    /** Ends this drag with no move: its listeners off, the camera free again, and the log back in its place. */
    drop(): void;
    /** Ends this drag silently, for a log nearer the eye that takes the same touch over: it has not moved yet. */
    release(): void;
  } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const groundHit = (clientX: number, clientY: number) => {
    const rect = gl.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hit = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOAT_Y), hit) ? hit : null;
  };

  const nope = useRefusal();
  /** A log that has nowhere to slide: the blip, and the mark over the log. */
  const stuck = (i: number, at: number) => {
    sfx.denied();
    const c = pieceCenter(i, at, PIECES);
    nope.refuse([c[0], c[1] + 0.85, c[2]], "This log can't move");
  };
  // A tap on a log while another is still sliding is held, and picks it once the slide is over
  // (heldTaps.tsx in @riddle/fx). A drag then still gets the "no" sound: a slide can't wait.
  const pickLater = useHeldTap((i: number) => {
    if (locked) return;
    if (selected === i) {
      sfx.deselect();
      setSelected(null);
      return;
    }
    const s = stateRef.current;
    const r = reach(s.pos, i);
    const base = s.pos[i];
    if (Math.min(base, ...r) === Math.max(base, ...r)) stuck(i, base);
    else pond.select();
    setSelected(i);
  }, locked);
  const onPieceDown = (i: number, e: ThreeEvent<PointerEvent>) => {
    // A glowing ring beats a log's invisible padding and its glow (both marked `pad`). Seen from the camera,
    // those of a log (often the picked one) reach over the ring next to it, and would take the tap meant
    // for the ring. Only where the log itself is drawn in front of the ring is the touch the log's.
    // Where bark is drawn over a ring's unseen box, the touch is the log's (see barkWins). Where the ring wins,
    // the ring still gets the touch (no stopPropagation), but the log keeps the drag: a finger that slides
    // from there slides the log, as it always did, and the camera stays put.
    const ringTakes = !!ringUnder(e) && !barkWins(e, e.eventObject);
    if (!ringTakes) e.stopPropagation();
    // A second finger on the screen is half of a two-finger camera gesture, as everywhere in the scenes
    // (pressOnLift.ts): it neither picks a log nor slides one, and a drag already held keeps its own finger.
    if (e.nativeEvent.isPrimary === false) return;
    const held = drag.current;
    if (held && held.id === e.pointerId) {
      // Another log's box nearer the eye, also over that ring, already holds this touch's drag.
      if (ringTakes) return;
      // Bark drawn here takes the touch from it, as before.
      held.release();
    } else if (held) {
      // A new first finger, whose press means the held drag's lift never came, has already dropped it (see `others`).
      held.drop();
    }
    if (locked) {
      if (over) return;
      const x = e.nativeEvent.clientX;
      const y = e.nativeEvent.clientY;
      const id = e.pointerId;
      const lift = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        window.removeEventListener('pointerup', lift);
        window.removeEventListener('pointercancel', lift);
        if (ev.type === 'pointerup' && Math.hypot(ev.clientX - x, ev.clientY - y) <= PRESS_SLOP) pickLater(i);
        else sfx.denied();
      };
      window.addEventListener('pointerup', lift);
      window.addEventListener('pointercancel', lift);
      return;
    }
    const start = groundHit(e.nativeEvent.clientX, e.nativeEvent.clientY);
    if (!start) return;
    const s = stateRef.current;
    const r = reach(s.pos, i);
    const base = s.pos[i];
    const id = e.pointerId;
    const off = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('pointerdown', others, true);
      if (drag.current === d) drag.current = null;
      if (controls) controls.enabled = true;
    };
    const d: NonNullable<typeof drag.current> = {
      i,
      start,
      base,
      min: Math.min(base, ...r),
      max: Math.max(base, ...r),
      off: 0,
      moved: false,
      ring: ringTakes,
      id,
      two: false,
      release: off,
      drop: () => {
        off();
        // Drawn where the finger last was: put it back where the state has it.
        if (d.moved) setSnap((n) => n + 1);
      },
    };
    drag.current = d;
    if (controls) controls.enabled = false;

    // Only this drag's own finger slides the log and ends the drag. A phone can cut a touch off before it ends
    // (a banner or Control Center pulled down, a call, a second finger): another finger's moves or lift must not
    // move this log, nor end this drag with another log's tap.
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id || drag.current !== d) return;
      const p = groundHit(ev.clientX, ev.clientY);
      if (!p) return;
      const delta = PIECES[d.i].axis === 'h' ? p.x - d.start.x : p.z - d.start.z;
      if (Math.abs(delta) > 0.18) {
        d.moved = true;
        if (d.ring) touch.slid = true;
      }
      if (!d.moved) return;
      // A little rubber band past the ends, so a blocked log still feels alive.
      let at = d.base + delta;
      if (at < d.min) at = d.min - Math.min(0.12, (d.min - at) * 0.25);
      if (at > d.max) at = d.max + Math.min(0.12, (at - d.max) * 0.25);
      d.off = at - d.base;
      const g = pieceRefs[d.i].current;
      if (g) g.position.set(...pieceCenter(d.i, at, PIECES));
    };
    // A new first finger anywhere, while this drag is still held by another: this drag's lift never came. It
    // ends here, with no move, and the log goes back to its place. (A second finger is not primary: it changes nothing.)
    const others = (ev: PointerEvent) => {
      if (ev.pointerId === id) return;
      if (ev.isPrimary !== false) d.drop();
      else d.two = true;
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const mine = drag.current === d;
      off();
      if (!mine) return;
      if (!d.moved) {
        // A touch the system cancelled is no tap, nor is one that a second finger joined.
        if (ev.type === 'pointercancel' || d.two) return;
        // A tap over a glowing ring is the ring's: its click slides the log there.
        if (d.ring) return;
        // A tap: pick this log (or drop it).
        if (selected === d.i) {
          sfx.deselect();
          setSelected(null);
        } else {
          if (d.min === d.max) stuck(d.i, d.base);
          else pond.select();
          setSelected(d.i);
        }
        return;
      }
      // A slide that the system cut off lands where the finger had brought the log, as a lift there would.
      const to = Math.max(d.min, Math.min(d.max, Math.round(d.base + d.off)));
      setSelected(null);
      if (to !== d.base) play({ piece: d.i, to });
      else {
        if (d.min === d.max) stuck(d.i, d.base);
        setSnap((n) => n + 1);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('pointerdown', others, true);
  };

  // Never leave the orbit camera switched off.
  useEffect(
    () => () => {
      if (controls) controls.enabled = true;
    },
    [controls],
  );

  const targets = useMemo(() => {
    if (selected === null || locked) return [];
    const from = state.pos[selected];
    return reach(state.pos, selected).map((to) => ({ to, cell: leadCell(PIECES[selected], from, to) }));
  }, [selected, locked, state.pos]);

  const left = PATIENCE - state.moves;
  const grump = Math.max(0, Math.min(1, 1 - left / 20));

  // ---- The fail: Dottie hops along her row towards the gap, slips, and splashes. ----
  const failPlan = useMemo(() => {
    const g = grid(state.pos);
    const raft = pieceCenter(0, state.pos[0], PIECES);
    const start: Vec3 = [raft[0] + 0.15, FLOAT_Y + 0.12, raft[2]];
    const hops: Vec3[] = [];
    let splash: Vec3 | null = null;
    for (let c = state.pos[0] + 2; c < SIZE; c++) {
      if (g[EXIT_ROW * SIZE + c] === -1) {
        splash = [cellX(c), -0.1, EXIT_Z];
        break;
      }
      hops.push([cellX(c), FLOAT_Y + LOG_R + 0.02, EXIT_Z]);
      if (hops.length >= 3) break;
    }
    if (!splash) {
      const last = hops[hops.length - 1] ?? start;
      splash = [last[0] + 0.15, -0.1, last[2] + 0.75];
    }
    const perch = hops[hops.length - 1] ?? start;
    return { start, hops, perch, splash };
  }, [state.pos]);

  const raftHidden = phase !== null && phase !== 'huff';
  const hintTarget = hint && !busy ? leadCell(PIECES[hint.piece], state.pos[hint.piece], hint.to) : null;

  return (
    <Shake trigger={shake} intensity={0.18}>
      <Pond />
      {/* The row and column numbers that the hint and the moves list count by: the hint's words keep off them all. */}
      <PlaceLabels labels={GRID_LABELS} size={0.62} spare />
      {/* Each of the pond's cells, for the words to keep off too, the logs they don't name with them (HintSpare). */}
      {CELL_SPARES.map(({ key, position, size }) => (
        <HintSpare key={key} position={position} size={size} />
      ))}
      <RefusalMark refusal={nope.refusal} />

      {PIECES.map((pc, i) => (
        <PieceActor
          key={i}
          index={i}
          groupRef={pieceRefs[i]}
          to={state.pos[i]}
          moved={forward && lastMove?.piece === i}
          forward={forward}
          animKey={`${moveCount}|${resetCount}|${snap}`}
          movedAt={movedAt}
          won={won && i === 0}
          selected={selected === i}
          hinted={hint?.piece === i && !busy}
          disabled={locked}
          onDown={(e) => onPieceDown(i, e)}
        >
          {i === 0 && (
            <group position={[0.15, 0.23, 0]} rotation-y={Math.PI / 2} visible={!raftHidden}>
              <Dottie mood={won && !busy ? 'happy' : phase === 'huff' ? 'huff' : 'idle'} grump={over ? 0 : grump} scale={1.35} />
              {!over && left <= 12 && left > 0 && (
                <Html position={[0, 1.45, 0]} calculatePosition={grumpClear.place} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
                  <div ref={grumpClear.ref} style={pill(left <= 5)}>
                    {/* The huffing face is a picture only: VoiceOver reads the words alone. */}
                    {left <= 5 ? <><span aria-hidden="true">{'😤 '}</span><span>{`${left} slide${left > 1 ? 's' : ''} left!`}</span></> : `Dottie is getting grumpy… ${left} left`}
                  </div>
                  <style>{`@keyframes lj-throb{0%,100%{transform:scale(1)}50%{transform:scale(1.12)}}`}</style>
                </Html>
              )}
            </group>
          )}
          {pc.rider === 'frog' && <FrogRider index={i} moveCount={moveCount} movedAt={movedAt} lastMove={lastMove} forward={forward} />}
          {pc.rider === 'snail' && <Snail />}
          {pc.rider === 'mushrooms' && <LogMushrooms seed={i} />}
          {pc.rider === 'flowers' && <LogFlowers />}
        </PieceActor>
      ))}

      {targets.map(({ to, cell: [r, c] }) => (
        <TargetMarker key={`${to}`} position={[cellX(c), 0.03, cellZ(r)]} onClick={() => play({ piece: selected!, to })} />
      ))}
      {hintTarget && <HintRing position={[cellX(hintTarget[1]), 0.04, cellZ(hintTarget[0])]} radius={0.45} />}

      <Ducklings won={won && !busy} giggle={phase === 'after'} />

      {phase && <FailDuck phase={phase} plan={failPlan} />}
      {phase === 'huff' && <ComicWord position={[failPlan.start[0], 1.5, failPlan.start[2]]} text="QUACK!!" color="#fff36b" />}
      {phase === 'slip' && <ComicWord position={[failPlan.perch[0], 1.4, failPlan.perch[2]]} text="WHOOPS!" color="#7ef0ff" tilt={8} />}
      {(phase === 'splash' || phase === 'after') && <ComicWord position={[failPlan.splash[0], 1.5, failPlan.splash[2]]} text="SPLOOSH!" color="#9be7ff" />}
      {phase === 'after' && <ComicWord position={[DUCKLING_HOME[1][0], 0.9, DUCKLING_HOME[1][2]]} text="hee hee!" color="#ffe14d" size={28} tilt={-4} keepOnScreen besideCard />}
      <FocusCam target={[failPlan.splash[0] * 0.6, 0.2, EXIT_Z + 0.4]} active={phase !== null} closer={0.72} />

      <Burst trigger={splashBurst} position={[failPlan.splash[0], 0.1, failPlan.splash[2]]} colors={['#bfefff', '#7fd8ff', '#ffffff', '#5fb24f']} power={0.55} size={0.8} count={120} />
      <Burst trigger={burst} position={[RAFT_HOME[0], 0.8, RAFT_HOME[2]]} colors={['#e4ff8a', '#ffd36b', '#ff8fd8', '#7ef0ff', '#ffffff']} />
    </Shake>
  );
}

const pill = (hot: boolean): React.CSSProperties => ({
  fontFamily: 'Fredoka, system-ui, sans-serif',
  fontWeight: 700,
  // Grows with the player's text size setting (docs/larger-text.md): the slides left are what loses the level.
  fontSize: grownPx(14),
  padding: '4px 12px',
  borderRadius: 999,
  background: hot ? '#c8203f' : 'rgba(255,255,255,.92)',
  color: hot ? '#fff' : '#3b2a55',
  boxShadow: '0 4px 12px rgba(0,0,0,.35)',
  whiteSpace: 'nowrap',
  animation: hot ? 'lj-throb .6s ease-in-out infinite' : undefined,
});

// ---------------------------------------------------------------------------

interface ActorProps {
  index: number;
  groupRef: RefObject<THREE.Group | null>;
  to: number;
  moved: boolean;
  forward: boolean;
  animKey: string;
  /** When the session made the last move (SceneProps.movedAt). */
  movedAt?: number;
  won: boolean;
  selected: boolean;
  hinted: boolean;
  disabled: boolean;
  onDown(e: ThreeEvent<PointerEvent>): void;
  children?: React.ReactNode;
}

function PieceActor({ index, groupRef, to, moved, forward, animKey, movedAt, won, selected, hinted, disabled, onDown, children }: ActorProps) {
  const { pieces: PIECES } = useJam();
  const pc = PIECES[index];
  const inner = useRef<THREE.Group>(null);
  const ripple = useRef<THREE.Mesh>(null);
  const bumpAt = useRef(-1e9);
  const [hover, setHover] = useState(false);
  useCursor(hover && !disabled);

  const target = pieceCenter(index, to, PIECES);
  const segs: PathSegment[] = useMemo(() => {
    if (moved) {
      const slide: PathSegment = {
        to: target,
        durationMs: SLIDE_MS,
        onStart: pond.slide,
        onEnd: () => {
          bumpAt.current = performance.now();
          if (!won) pond.thunk();
        },
      };
      // The winning slide carries on through the gap and out into the lagoon.
      return won ? [slide, { to: [HALF + 1.4, FLOAT_Y, EXIT_Z], durationMs: SAIL_MS * 0.4 }, { to: RAFT_HOME, durationMs: SAIL_MS * 0.6 }] : [slide];
    }
    return [{ to: won ? RAFT_HOME : target, durationMs: forward ? 10 : 260 }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animKey, won]);
  // The slide counts from when the move was made, read in the drawing that brought it, as the game's lock does. Counted
  // from the effect, one slow frame between that drawing and the effect (a phone can hold one for half a second) put the
  // whole slide that much later, and the log was still sliding when the game took taps again. And counted from when the
  // session made the move (`movedAt`), not from that drawing: the 3D scene is drawn in a task of its own after the move
  // is made, and one slow task before that drawing put the whole slide that much later all the same. A snap back after
  // a drag (`snap`, in `animKey`) is no move: useChangedAt counts it from its own drawing, as the session has not
  // changed since the key last changed.
  const pathKey = `${animKey}|${won}`;
  usePath(groupRef, segs, pathKey, { face: false, startedAt: useChangedAt(pathKey, movedAt) });

  useFrame(({ clock }) => {
    const g = inner.current;
    if (!g) return;
    const t = clock.elapsedTime + index * 0.9;
    const since = (performance.now() - bumpAt.current) / 1000;
    // Gentle bobbing, plus a wobble when the log bumps to a stop.
    const wob = since < 1.2 ? Math.sin(since * 16) * Math.exp(-since * 4) : 0;
    g.position.y = Math.sin(t * 1.4) * BOB + (selected ? PICK_LIFT : 0) - Math.abs(wob) * 0.04;
    const roll = Math.sin(t * 0.9) * 0.025 + wob * 0.08;
    if (pc.axis === 'h') g.rotation.set(roll, 0, 0);
    else g.rotation.set(0, Math.PI / 2, roll);
    const rp = ripple.current;
    if (rp) {
      const k = Math.min(since / 1.1, 1);
      rp.visible = k < 1;
      rp.scale.set(pc.len * 0.6 + k * 0.9, 0.65 + k * 0.9, 1);
      (rp.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.55;
    }
  });

  const glow = selected ? '#fff59a' : hinted ? '#ffd166' : null;
  return (
    <group ref={groupRef}>
      <group
        ref={inner}
        userData={PIECE}
        onPointerDown={onDown}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
        }}
        onPointerOut={() => setHover(false)}
        scale={hover && !disabled ? 1.03 : 1}
      >
        {index === 0 ? <RaftModel glow={glow} /> : <LogModel piece={pc} seed={index} glow={glow} />}
        {/* A generous invisible hit box, so logs are easy to grab on phones. */}
        <mesh visible={false} userData={{ pad: true }}>
          <boxGeometry args={[pc.len - 0.05, 0.9, 0.95]} />
        </mesh>
        {children}
      </group>
      <mesh ref={ripple} position-y={-FLOAT_Y + 0.025} rotation={[-Math.PI / 2, 0, pc.axis === 'h' ? 0 : Math.PI / 2]} visible={false}>
        <ringGeometry args={[0.5, 0.56, 32]} />
        <meshBasicMaterial color="#d8fbff" transparent opacity={0} toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  );
}

function FrogRider({ index, moveCount, movedAt: sessionMovedAt, lastMove, forward }: { index: number; moveCount: number; movedAt?: number; lastMove: Move | null; forward: boolean }) {
  const [at, setAt] = useState(-1e9);
  // The frog cheers as its log stops: SLIDE_MS after the move was made, on the same clock as the slide.
  const movedAt = useChangedAt(String(moveCount), sessionMovedAt);
  useEffect(() => {
    if (!forward || lastMove?.piece !== index) return;
    const t = setTimeout(() => {
      setAt(performance.now());
      pond.croak();
      pond.croak(0.25);
    }, Math.max(0, SLIDE_MS - (performance.now() - movedAt)));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveCount]);
  return <Frog excited={at} />;
}

/** Marks a log's (or the raft's) group, whose meshes but the `pad` ones are drawn wood. */
const PIECE = { piece: true };

/** How far a ring reaches as drawn, from its middle, at its largest pulse with the finger over it (0.34 x 1.19). */
const RING_DRAWN_R = 0.41;

/** Set when a touch that a ring took turned into a log's drag (see onPieceDown); cleared by every new touch. */
const touch = { slid: false };
if (typeof window !== 'undefined') window.addEventListener('pointerdown', () => (touch.slid = false), true);

/** The glowing ring whose unseen hit box is under the touch, if any. */
const ringUnder = (e: ThreeEvent<PointerEvent>) => e.intersections.find((h) => h.object.userData.ring);

/**
 * Does a log's bark (not its unseen grab box or its glow) win this touch from the ring under it? `owner`: only that
 * log's bark counts; else any log's. A ring's hit box is tall and wide, so that it is easy to hit; seen from the
 * slanted camera it reaches over the bark of a log right beside it. The eye sees the bark there, so the touch is
 * the log's, where the bark is drawn in front of the ring (nearer than the ring's flat plane on the water) or where
 * the touch meets that plane outside the ring as drawn.
 */
function barkWins(e: ThreeEvent<PointerEvent>, owner?: THREE.Object3D): boolean {
  const ring = ringUnder(e);
  if (!ring?.object.parent) return false;
  const c = ring.object.parent.getWorldPosition(new THREE.Vector3());
  const { origin, direction } = e.ray;
  const t = direction.y < 0 ? (c.y - origin.y) / direction.y : Infinity;
  const off = Number.isFinite(t) ? Math.hypot(origin.x + direction.x * t - c.x, origin.z + direction.z * t - c.z) : Infinity;
  return e.intersections.some(
    (h) =>
      (owner ? h.eventObject === owner : h.eventObject.userData.piece) &&
      !h.object.userData.pad &&
      (h.distance <= t || off > RING_DRAWN_R),
  );
}

/** A glowing lily ring on a cell the picked log can slide to. Tap it to slide there. */
function TargetMarker({ position, onClick }: { position: Vec3; onClick(): void }) {
  const ring = useRef<THREE.Mesh>(null);
  // Set when this ring took a touch's pointer-down. A click counts only then: the scene's event system sends a
  // click to everything that lay under the touch when it began, also when a log in front took that touch.
  const took = useRef(false);
  // The tap counts when the finger lifts, as a Clickable's does (see pressOnLift.ts): iOS sends no click for a
  // press held a little long. The click that may still follow for the same touch is then held off.
  const [press] = useState(() => new LiftPress());
  useEffect(() => {
    // Every new touch starts untaken; the ring's own pointer-down, which comes after this, may take it.
    const reset = () => (took.current = false);
    window.addEventListener('pointerdown', reset, true);
    return () => window.removeEventListener('pointerdown', reset, true);
  }, []);
  const [hover, setHover] = useState(false);
  useCursor(hover);
  useFrame(({ clock }) => {
    if (!ring.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 5 + position[0] + position[2]) * 0.07 + (hover ? 0.12 : 0);
    ring.current.scale.set(s, s, s);
  });
  return (
    <group position={position}>
      <mesh ref={ring} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.24, 0.34, 28]} />
        <meshBasicMaterial color={hover ? '#ffffff' : '#c8ff7a'} transparent opacity={0.9} toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.005}>
        <circleGeometry args={[0.14, 16]} />
        <meshBasicMaterial color="#e4ff8a" transparent opacity={0.5} toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh
        position-y={0.2}
        visible={false}
        userData={{ ring: true }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
        }}
        onPointerOut={() => setHover(false)}
        // Swallow the touch: a log behind the ring must not see it, or it would take the tap as its own
        // and drop the picked log before the ring's click arrives. But bark the eye sees over the ring's unseen
        // box keeps the touch (see barkWins), and so does a log drawn in front of the ring (see onPieceDown).
        onPointerDown={(e) => {
          took.current = !barkWins(e);
          if (!took.current) return;
          e.stopPropagation();
          press.press(e.nativeEvent);
          clickGuard().watch(press);
        }}
        onPointerUp={(e) => {
          const lift = e.nativeEvent;
          const was = press.lift(lift);
          if (was === 'none' || !took.current) return;
          took.current = false;
          e.stopPropagation();
          // This touch's click, if the browser sends one, is not a second tap; nor is the click after a drag.
          clickGuard().holdOffClick(lift);
          if (was !== 'tap' || touch.slid) return; // the finger slid the log instead
          liftTapped();
          onClick();
        }}
        // A click with no lift seen here (none came to this ring) still counts, as before.
        onClick={(e) => {
          if (!took.current) return;
          took.current = false;
          if (touch.slid) return; // the finger slid the log instead (a mouse sends a click after a drag)
          e.stopPropagation();
          if (e.delta <= PRESS_SLOP) onClick();
        }}
      >
        <boxGeometry args={[0.96, 0.4, 0.96]} />
      </mesh>
    </group>
  );
}

function Ducklings({ won, giggle }: { won: boolean; giggle: boolean }) {
  return (
    <>
      {DUCKLING_HOME.map((home, i) => (
        <DucklingActor key={i} seed={i} home={home} party={DUCKLING_PARTY[i]} won={won} giggle={giggle} />
      ))}
    </>
  );
}

function DucklingActor({ seed, home, party, won, giggle }: { seed: number; home: Vec3; party: Vec3; won: boolean; giggle: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const face = useRef<THREE.Group>(null);
  usePath(ref, [{ to: won ? party : home, durationMs: 900 + seed * 150, height: 0 }], `${won}`, { face: false });
  useFrame(({ clock }) => {
    // Paddle in little circles, and look at the pond.
    if (!face.current || !ref.current) return;
    const t = clock.elapsedTime + seed * 2;
    face.current.position.set(Math.cos(t * 0.6) * 0.06, 0, Math.sin(t * 0.6) * 0.06);
    const look = won ? Math.atan2(RAFT_HOME[0] - ref.current.position.x, RAFT_HOME[2] - ref.current.position.z) : -Math.PI / 2 + Math.sin(t * 0.5) * 0.4;
    face.current.rotation.y = look;
  });
  return (
    <group ref={ref}>
      <group ref={face}>
        <group scale={1.5}>
          <Duckling mood={won ? 'happy' : giggle ? 'giggle' : 'idle'} seed={seed} />
        </group>
      </group>
    </group>
  );
}

/** Dottie on foot (well, webbed foot) during the fail scene. */
function FailDuck({ phase, plan }: { phase: Phase; plan: { start: Vec3; hops: Vec3[]; perch: Vec3; splash: Vec3 } }) {
  const ref = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const [hopsBegun, setHopsBegun] = useState(0);
  const segs = useMemo<PathSegment[]>(() => {
    if (phase === 'huff') return [{ to: plan.start, durationMs: 10 }];
    if (phase === 'hop') {
      // Each hop starts in a drawn frame, and its boing goes with it: one a hop, one at a time, however slow the
      // device. The frame does not play it. It counts the hop (below), and React plays the boing with that count.
      const d = hopMs(plan.hops.length);
      const boing = () => {
        // For the play-through tests only: a test page that set this list hears of each hop as it begins, so it can
        // tell a hop with no boing from one the scene never began. A page without the list (every player's) skips it.
        (window as { __hopsBegun?: number[] }).__hopsBegun?.push(performance.now());
        setHopsBegun((n) => n + 1);
      };
      return plan.hops.length
        ? plan.hops.map((h) => ({ to: h, durationMs: d * (1 - HOP_CROUCH), delayMs: d * HOP_CROUCH, height: 0.55, onStart: boing }))
        : [{ to: plan.start, durationMs: 10 }];
    }
    if (phase === 'slip') return [{ to: [plan.perch[0] + 0.12, plan.perch[1] + 0.1, plan.perch[2]], durationMs: 600, height: 0.15 }];
    if (phase === 'splash') return [{ to: plan.splash, durationMs: 420, height: 0.7 }];
    return [{ to: [plan.splash[0], -0.13, plan.splash[2]], durationMs: 300 }];
  }, [phase, plan]);
  usePath(ref, segs, phase, { face: false });
  // The boing of a hop that has begun. It goes through React's own queue, behind any redraw of the scene that is
  // already waiting there. So when the player has taken the loss back, this duck is gone before its boing would
  // play, even if a frame was drawn in between and began a hop: no boing follows an undo or a restart. A timer
  // or the frame itself would not know of the undo until the scene's next redraw.
  useLayoutEffect(() => {
    if (hopsBegun > 0) sfx.boing();
  }, [hopsBegun]);

  useFrame(({ clock }) => {
    const s = spin.current;
    if (!s) return;
    const t = clock.elapsedTime;
    if (phase === 'slip') {
      // Feet windmill on the rolling log.
      s.rotation.set(Math.sin(t * 22) * 0.5, Math.PI / 2, Math.sin(t * 11) * 0.3);
    } else if (phase === 'splash') {
      // With Reduce Motion on, Dottie falls in without tumbling head over heels.
      if (reducedMotion()) s.rotation.set(0, Math.PI / 2, 0);
      else s.rotation.set(s.rotation.x + 0.25, Math.PI / 2, s.rotation.z + 0.12);
    } else if (phase === 'after') {
      s.rotation.set(0, Math.PI / 2 + Math.sin(t * 0.8) * 0.5, Math.sin(t * 1.6) * 0.12);
    } else s.rotation.set(0, Math.PI / 2, 0);
  });

  const mood: DuckMood = phase === 'huff' ? 'huff' : phase === 'hop' ? 'huff' : phase === 'after' ? 'soggy' : 'flail';
  return (
    <group ref={ref}>
      <group ref={spin}>
        <Dottie mood={mood} scale={1.35} />
        {phase === 'after' && (
          <>
            {/* A lily pad hat. */}
            <mesh position={[0, 0.95, 0.24]} rotation={[0.25, 0, 0.15]} material={toon('#4fae5c', { rough: 0.6 })}>
              <cylinderGeometry args={[0.24, 0.24, 0.025, 16, 1, false, 0.3, Math.PI * 2 - 0.6]} />
            </mesh>
            <mesh position={[0.05, 1.0, 0.28]} material={toon('#ffc4ee', { emissive: '#ff6fcf', emissiveIntensity: 1.4 })}>
              <sphereGeometry args={[0.05, 6, 4]} />
            </mesh>
          </>
        )}
      </group>
      {phase === 'after' && <DizzyStars position={[0, 1.25, 0]} />}
      {phase === 'after' && <SoggyRipples />}
    </group>
  );
}

function SoggyRipples() {
  const a = useRef<THREE.Mesh>(null);
  const b = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    [a.current, b.current].forEach((m, i) => {
      if (!m) return;
      const k = (clock.elapsedTime * 0.6 + i * 0.5) % 1;
      m.scale.setScalar(0.4 + k * 1.2);
      (m.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.6;
    });
  });
  return (
    <>
      {[a, b].map((r, i) => (
        <mesh key={i} ref={r} position-y={0.14} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.4, 0.46, 32]} />
          <meshBasicMaterial color="#d8fbff" transparent opacity={0.5} toneMapped={false} depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}
