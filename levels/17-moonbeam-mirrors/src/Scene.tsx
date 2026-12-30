import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import type { SceneProps } from '@riddle/engine';
import { Burst, ComicWord, FocusCam, Shake, reducedMotion, sfx, usePhases, grownPx } from '@riddle/fx';
import { HintRing, PlaceLabels, type PlaceLabel, hudClearAt, safeInsets } from '@riddle/props';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { moonSfx, useSoundUnlock } from './audio';
import { beamChimes, quietAfter, type Counts } from './chimes';
import { BEAM_RENDER_ORDER, Beam } from './Beam';
import { TurnPreview } from './Preview';
import { Fireflies, LagoonShore, NightWater } from './Lagoon';
import { useLayout } from './context';
import { LABEL_MIN_PX, LABEL_SIZE, LABEL_TILT, PAD_Y, S, beamPath, cellLabels, cellPos, cellZ, gridLabels, sharedLength, sourcePos, type V3 } from './layout';
import { Crystal, MoonFlower, MoonLantern, MossRock, Toad, type ToadMode } from './Pieces';
import { ROWS, type Move, type State } from './rules';

export const MOVE_MS = 1900;
/** The crystal turns first, then the beam regrows from it. */
const T_TURN = 380;
/** The beam must reach its end before this, so lose/win checks see the final picture. */
const GROW_BY = 1680;
/** The opening beam shoots out this soon after the rules card is dismissed. */
const INTRO_MS = 400;

type ToadPhase = 'tickle' | 'sneeze' | 'fly' | 'after';
const TOAD_PHASES: [ToadPhase, number][] = [
  ['tickle', 1100],
  ['sneeze', 260],
  ['fly', 900],
  ['after', 60000],
];
type MoonPhase = 'sink' | 'after';
const MOON_PHASES: [MoonPhase, number][] = [
  ['sink', 1500],
  ['after', 60000],
];

const FLY_DIST = 1.7;

export function Scene({ state, previous, status, play, busy, hint, resetCount, moveCount }: SceneProps<State, Move>) {
  const LAYOUT = useLayout();
  const TOAD_HOME = useMemo(() => cellPos(LAYOUT.toad.c, LAYOUT.toad.r, 0), [LAYOUT]);
  const path = useMemo(() => beamPath(state, LAYOUT), [state, LAYOUT]);
  const labels = useMemo(() => gridLabels(LAYOUT), [LAYOUT]);
  const over = status.kind !== 'playing';
  const won = status.kind === 'won';
  const toadLost = status.kind === 'lost' && path.end === 'toad';
  const moonLost = status.kind === 'lost' && !toadLost;

  // ---- Beam growth ----
  const reveal = useRef(0);
  const power = useRef(1);
  const grow = useRef<{ from: number; start: number; speed: number } | null>(null);
  const lastCount = useRef(moveCount);
  const lastReset = useRef(resetCount);
  const litFlowers = useRef<boolean[]>(LAYOUT.flowers.map(() => false));
  const litMirrors = useRef<boolean[]>(LAYOUT.mirrors.map(() => false));
  // An undo puts the beam back, and the flowers and crystals on it light again without a chime: the level is as it
  // was, also after a loss, when the toad's sneeze or the setting moon put them out, and also when the beam grows
  // again from the lantern (an undo back to the first turn). A new move or a restart ends it (chimes.ts).
  // Worked out during render, so the first frame drawn after the undo already knows.
  const quietRelight = useRef(false);
  const counted = useRef<Counts>({ moves: moveCount, resets: resetCount });
  if (counted.current.moves !== moveCount || counted.current.resets !== resetCount) {
    const now = { moves: moveCount, resets: resetCount };
    quietRelight.current = quietAfter(counted.current, now, quietRelight.current);
    counted.current = now;
  }

  // The opening beam waits for the rules card to go, so its chimes follow the player's first tap and are heard.
  useSoundUnlock();
  const introDone = useRef(false);
  useEffect(() => {
    if (busy || introDone.current) return;
    introDone.current = true;
    if (moveCount === 0) grow.current = { from: 0, start: performance.now() + INTRO_MS, speed: 9 };
    // Opened on a run brought back from a save (or drawn again mid-level): the beam grows quickly into its shape,
    // as after a restart, instead of staying dark until the next turn.
    else grow.current = { from: 0, start: performance.now(), speed: 26 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  useEffect(() => {
    const forward = moveCount > lastCount.current && resetCount === lastReset.current;
    const restarted = resetCount !== lastReset.current;
    const changed = moveCount !== lastCount.current || restarted;
    lastCount.current = moveCount;
    lastReset.current = resetCount;
    if (!changed) return;
    if (forward && previous) {
      moonSfx.turn();
      const shared = sharedLength(beamPath(previous, LAYOUT), path);
      reveal.current = Math.min(reveal.current, shared);
      const left = Math.max(0, path.total - shared);
      grow.current = { from: shared, start: performance.now() + T_TURN, speed: Math.max(9, left / ((GROW_BY - T_TURN) / 1000)) };
    } else {
      // Undo or restart: the beam snaps to its new shape (quick regrow from the lantern on restart).
      grow.current = restarted || moveCount === 0 ? { from: 0, start: performance.now(), speed: 26 } : null;
      if (!grow.current) reveal.current = path.total;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveCount, resetCount]);

  // ---- Fail and win beats ----
  const toadPhase = usePhases<ToadPhase>(toadLost && !busy, TOAD_PHASES);
  const moonPhase = usePhases<MoonPhase>(moonLost && !busy, MOON_PHASES);
  const party = won && !busy;
  const [shake, setShake] = useState(0);
  const [sneezeBurst, setSneezeBurst] = useState(0);
  const [splash, setSplash] = useState(0);
  const [confetti, setConfetti] = useState(0);

  const lastSeg = path.pts.length >= 2 ? [path.pts[path.pts.length - 1][0] - path.pts[path.pts.length - 2][0], path.pts[path.pts.length - 1][1] - path.pts[path.pts.length - 2][1]] : [1, 0];
  const segLen = Math.hypot(lastSeg[0], lastSeg[1]) || 1;
  const fly: [number, number] = toadLost ? [lastSeg[0] / segLen, lastSeg[1] / segLen] : [0.7, 0.7];
  const facing = toadLost ? Math.atan2(-fly[0], -fly[1]) : -Math.PI / 4;
  const landing: V3 = [TOAD_HOME[0] + fly[0] * FLY_DIST, 0, TOAD_HOME[2] + fly[1] * FLY_DIST];

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
    if (toadPhase === 'tickle') {
      moonSfx.ah(0);
      at(520, () => moonSfx.ah(1));
    } else if (toadPhase === 'sneeze') {
      moonSfx.choo();
      setShake((n) => n + 1);
      setSneezeBurst((n) => n + 1);
    } else if (toadPhase === 'fly') {
      sfx.boing();
      at(820, () => {
        sfx.splash();
        setSplash((n) => n + 1);
        setShake((n) => n + 1);
      });
    } else if (toadPhase === 'after') {
      at(500, moonSfx.sniff);
    }
    return () => timers.forEach(clearTimeout);
  }, [toadPhase]);

  useEffect(() => {
    if (moonPhase === 'sink') {
      moonSfx.moonset();
      const t = setTimeout(moonSfx.yawn, 700);
      return () => clearTimeout(t);
    }
  }, [moonPhase]);

  useEffect(() => {
    if (!party) return;
    setConfetti((n) => n + 1);
    LAYOUT.flowers.forEach((_, i) => setTimeout(() => moonSfx.bloom(i), 150 * i));
  }, [party]);

  const blown = toadPhase === 'sneeze' || toadPhase === 'fly' || toadPhase === 'after';
  const dark = blown || moonPhase != null;

  // ---- Moon reflection: drifts away and dims as turns run out ----
  const moon = useRef<[number, number]>([-2.2, -6.6]);
  const moonGlow = useRef(1);
  const frac = state.turns / LAYOUT.maxTurns;

  // The would-be beams show once today's beam has reached its end, and hide while anything moves.
  const [settled, setSettled] = useState(false);

  useFrame((_, dt) => {
    const g = grow.current;
    const now = performance.now();
    if (g && now >= g.start) {
      reveal.current = Math.min(path.total, g.from + ((now - g.start) / 1000) * g.speed);
      if (reveal.current >= path.total) grow.current = null;
    }
    power.current = THREE.MathUtils.damp(power.current, dark ? 0 : 1, blown ? 14 : moonPhase ? 2 : 6, dt);
    const rv = reveal.current;
    const chimes = beamChimes({
      reveal: rv,
      total: path.total,
      flowerAt: path.flowerAt,
      mirrorAt: path.mirrorAt,
      litFlowers: litFlowers.current,
      litMirrors: litMirrors.current,
      over,
      dark,
      growing: !!grow.current,
      quiet: quietRelight.current,
    });
    for (const i of chimes.blooms) moonSfx.bloom(i);
    for (let n = 0; n < chimes.pings; n++) moonSfx.ping();
    quietRelight.current = chimes.quiet;
    const nowSettled = !grow.current && reveal.current >= path.total - 0.01;
    if (nowSettled !== settled) setSettled(nowSettled);
    const set = moonPhase ? 1.25 : frac;
    const tx = -2.2 - set * 2.6;
    const tz = -6.6 - set * 4.5;
    moon.current[0] = THREE.MathUtils.damp(moon.current[0], tx, 1.5, dt);
    moon.current[1] = THREE.MathUtils.damp(moon.current[1], tz, 1.5, dt);
    moonGlow.current = THREE.MathUtils.damp(moonGlow.current, moonPhase ? 0 : 1 - set * 0.55, 1.5, dt);
  });

  const onCrystal = (i: number) => {
    if (busy || over) return;
    play({ mirror: i });
  };

  const hintCell = hint ? LAYOUT.mirrors[hint.mirror] : null;
  // The numbers the hint names ("row 3, column 4") get a band of Hint's gold round their disc while Hint rings
  // their crystal.
  const hinted = hintCell && !busy && !over ? cellLabels(labels, hintCell.c, hintCell.r) : [];
  const strongLabel = (l: PlaceLabel) => hinted.includes(l);
  const turnsLeft = LAYOUT.maxTurns - state.turns;
  const toadMode: ToadMode = toadPhase ?? (moonPhase ? 'yawn' : party ? 'dream' : 'sleep');
  const toadFocus: V3 = toadPhase === 'after' ? [landing[0], 0.4, landing[2]] : [TOAD_HOME[0], 0.5, TOAD_HOME[2]];

  return (
    <Shake trigger={shake} intensity={0.18} durationMs={500}>
      <NightWater moon={moon} moonGlow={moonGlow} />
      <LagoonShore />
      <Fireflies swarm={party} />
      <MoonLantern position={sourcePos(LAYOUT)} />
      {/* The row and column numbers that the hint and the moves list count by. Drawn after the beam, and every one on
          a solid disc, at all times (`solid`), so neither the beam's glow, Hint's ring nor a lit flower's light can wash
          a number out: at full graphics on an iPad a soft disc read at under 2 to 1 by a lit flower. The two Hint names
          get a band of its gold round their disc. Leaning toward the camera, and never smaller on the screen than
          LABEL_MIN_PX, so the far rows' numbers read on a small iPhone too. */}
      <PlaceLabels labels={labels} size={LABEL_SIZE} rotation={LABEL_TILT} renderOrder={BEAM_RENDER_ORDER + 1} minPx={LABEL_MIN_PX} solid strong={strongLabel} />

      {LAYOUT.rocks.map((k, i) => (
        <MossRock key={i} c={k.c} r={k.r} />
      ))}
      {LAYOUT.flowers.map((f, i) => (
        <MoonFlower key={i} c={f.c} r={f.r} index={i} lit={litFlowers} closed={dark} party={party} />
      ))}
      {LAYOUT.mirrors.map((m, i) => (
        <Crystal key={i} c={m.c} r={m.r} index={i} tilt={state.tilts[i]} lit={litMirrors} onClick={() => onCrystal(i)} disabled={busy || over} blown={blown} party={party} />
      ))}
      <Toad c={LAYOUT.toad.c} r={LAYOUT.toad.r} mode={toadMode} facing={facing} fly={fly} labels={labels} />

      <Beam path={path} reveal={reveal} power={power} />
      <TurnPreview state={state} layout={LAYOUT} path={path} show={settled && !busy && !over} />

      {hintCell && !busy && !over && <HintRing position={cellPos(hintCell.c, hintCell.r, PAD_Y + 0.09)} radius={0.66} />}
      <TurnsBadge left={turnsLeft} labels={labels} hold={toadPhase != null} />

      {/* fail beats */}
      <FocusCam target={toadFocus} active={toadPhase != null} closer={0.55} />
      {toadPhase === 'tickle' && <ComicWord position={[TOAD_HOME[0] - 0.3, 1.6, TOAD_HOME[2]]} text="Ah... ah..." color="#e0e7ff" size={30} tilt={-4} />}
      {(toadPhase === 'sneeze' || toadPhase === 'fly') && <ComicWord position={[TOAD_HOME[0] - 0.6, 1.8, TOAD_HOME[2] - 0.3]} text="AH-CHOO!" color="#bef264" size={60} tilt={-10} />}
      {toadPhase === 'after' && <ComicWord position={[landing[0] - 0.3, 1.3, landing[2]]} text="Sniff!" color="#a5f3fc" size={32} tilt={8} />}
      {moonPhase === 'after' && <ComicWord position={[TOAD_HOME[0] - 0.4, 1.6, TOAD_HOME[2]]} text="Yaaawn!" color="#c4b5fd" size={36} tilt={6} />}
      <Burst trigger={sneezeBurst} position={[TOAD_HOME[0] - fly[0] * 0.4, 0.55, TOAD_HOME[2] - fly[1] * 0.4]} count={140} colors={['#d9f99d', '#bfdbfe', '#ffffff', '#a7f3d0', '#c4b5fd']} power={0.7} size={0.7} />
      <Burst trigger={splash} position={[landing[0], 0.1, landing[2]]} count={90} colors={['#93c5fd', '#e0f2fe', '#67e8f9', '#ffffff']} power={0.55} size={0.6} />
      <SplashRings trigger={splash} position={landing} />

      {/* win */}
      <Burst trigger={confetti} position={[0, 1.4, 0]} colors={['#f5f3ff', '#c4b5fd', '#fde68a', '#a7f3d0', '#f9a8d4']} />
      {party && <ComicWord position={[0, 2.2, cellZ(1)]} text="Bloom!" color="#fde68a" size={50} tilt={-6} />}
    </Shake>
  );
}

/** The room kept between the board's front edge (its front numbers' discs) and the screen's bottom edge, in page pixels. */
const FRONT_GAP = 6;
/** How far past a number's middle its disc reaches toward the camera, in the scene's units, with a little to spare. */
const LABEL_REACH = LABEL_SIZE * 0.5 + 0.06;

/**
 * "N turns until moonset" pill above the far edge of the lily pads. Its bottom edge, not its middle, sits at that point,
 * a little above it: with its middle there, its lower half lay over the tops of the back row's crystals (level 26's
 * back row has two, and 15 pixels of them were hidden on every screen size). Lifted so, it clears them by a few pixels
 * and still stands under the top bar's height, between its two ends.
 *
 * Grown with the player's text size, it is too wide to stand between the top bar's two ends on a small iPhone held
 * sideways (375 points wide at 667 by 375), and steps down below the bar (hudClearAt). There it lay over the board's
 * whole back row: its crystals and flowers, the sleeping toad and row number 1, which level 17's first hint names.
 * So the board steps down with it: the scene is drawn lower on the screen by as many pixels as the pill stepped down
 * (the camera's view offset, which moves the picture without changing its angle), and the pill stands above the back
 * row again, as at the standard size. The board goes no lower than leaves its front numbers whole above the screen's
 * bottom edge (and its safe area); at 667 by 375 that is room enough. Where the pill needn't step down (the standard
 * size, larger screens) the camera is left exactly as the level sets it.
 */
function TurnsBadge({ left, labels, hold }: { left: number; labels: readonly PlaceLabel[]; hold: boolean }) {
  const canvas = useThree((s) => s.gl.domElement);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const ref = useRef<HTMLDivElement>(null);
  /** How far the scene is to be drawn lower, and how far it is now (eased), in page pixels. */
  const lower = useRef({ want: 0, now: 0, applied: -1, width: 0, height: 0 });
  const holding = useRef(hold);
  holding.current = hold;
  // The front-most point of the board: its front row of numbers, or the front pads' rims where the numbers aren't there.
  const front = useMemo(() => {
    const pads = cellZ(ROWS - 1) + S / 2;
    const ahead = labels.reduce((z, l) => Math.max(z, l.position[2] + LABEL_REACH), pads);
    const at = labels.find((l) => l.position[2] + LABEL_REACH === ahead);
    return new THREE.Vector3(at ? at.position[0] : 0, at ? at.position[1] : 0, ahead);
  }, [labels]);
  const place = useMemo(() => {
    const clear = hudClearAt(canvas, ref, [0.5, 1]);
    const point = new THREE.Vector3();
    const near = new THREE.Vector3();
    return (el: THREE.Object3D, cam: THREE.Camera, view: { width: number; height: number }) => {
      const now = lower.current.now;
      point.setFromMatrixPosition(el.matrixWorld).project(cam);
      // Its point as the level's own camera puts it, before the scene is drawn lower.
      const home: [number, number] = [((point.x + 1) * view.width) / 2, ((1 - point.y) * view.height) / 2 - now];
      const placed = clear(home, view);
      // The room under the board's front edge, before it is drawn lower.
      near.copy(front).project(cam);
      const edge = ((1 - near.y) * view.height) / 2 - now;
      const origin = canvas.getBoundingClientRect();
      const bottom = Math.min(view.height, innerHeight - safeInsets().bottom - origin.top) - FRONT_GAP;
      // Held where it is while the camera swoops to the sneezing toad and back (a loss's FocusCam).
      if (!holding.current) lower.current.want = Math.max(0, Math.min(placed[1] - home[1], bottom - edge));
      return placed;
    };
  }, [canvas, front]);

  useFrame((_, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    const l = lower.current;
    l.now = reducedMotion() ? l.want : THREE.MathUtils.damp(l.now, l.want, 8, dt);
    if (Math.abs(l.now - l.want) < 0.25) l.now = l.want;
    if (l.now === l.applied && l.width === size.width && l.height === size.height) return;
    l.applied = l.now;
    l.width = size.width;
    l.height = size.height;
    if (l.now === 0) cam.clearViewOffset();
    else cam.setViewOffset(size.width, size.height, 0, -l.now, size.width, size.height);
  });
  // The canvas and its camera stay for the next level: the view is put back as the level leaves.
  useEffect(
    () => () => {
      (camera as THREE.PerspectiveCamera).clearViewOffset();
      lower.current.applied = -1;
    },
    [camera],
  );

  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 600);
    return () => clearTimeout(t);
  }, []);
  if (!ready) return null;
  const low = left <= 2;
  const words = left > 0 ? `${left} ${left === 1 ? 'turn' : 'turns'} until moonset` : 'The moon has set';
  return (
    <Html position={[0, 0.25, cellZ(-1.05)]} calculatePosition={place} zIndexRange={[4, 0]} style={{ pointerEvents: 'none', transform: 'translate(-50%, calc(-100% - 4px))' }}>
      {/* Named for VoiceOver by its words alone: not "crescent moon" before them. */}
      <div
        ref={ref}
        data-testid="moonset-badge"
        role="img"
        aria-label={words}
        style={{
          fontFamily: 'Fredoka, system-ui, sans-serif',
          fontWeight: 700,
          // Grows with the player's text size setting (docs/larger-text.md): the turns left are what loses the level.
          fontSize: grownPx(15),
          padding: '5px 14px',
          borderRadius: 999,
          whiteSpace: 'nowrap',
          color: low ? '#1e1b4b' : '#eef2ff',
          background: low ? 'linear-gradient(#fde68a,#f59e0b)' : 'rgba(30,27,75,.62)',
          border: '1.5px solid rgba(199,210,254,.7)',
          boxShadow: '0 4px 14px rgba(0,0,0,.35)',
          transition: 'background .3s',
        }}
      >
        {`🌙 ${words}`}
      </div>
    </Html>
  );
}

/** Rings spreading on the water where the toad lands. */
function SplashRings({ trigger, position }: { trigger: number; position: V3 }) {
  const rings = useRef<THREE.Group>(null);
  const start = useRef(-1);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), []);
  useEffect(() => {
    if (trigger) start.current = performance.now();
  }, [trigger]);
  useFrame(() => {
    const g = rings.current;
    if (!g) return;
    const e = start.current < 0 ? 99 : (performance.now() - start.current) / 1000;
    g.visible = e < 3;
    g.children.forEach((c, i) => {
      const k = Math.max(0, e - i * 0.25);
      c.scale.setScalar(0.3 + k * 1.4);
    });
    mat.opacity = Math.max(0, 0.8 - e * 0.3);
  });
  return (
    <group ref={rings} position={[position[0], 0.03, position[2]]} visible={false}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} material={mat}>
          <ringGeometry args={[0.42, 0.5, 32]} />
        </mesh>
      ))}
    </group>
  );
}
