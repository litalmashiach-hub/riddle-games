import { useFrame, useThree } from '@react-three/fiber';
import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, ComicWord, DizzyStars, FocusCam, Shake, ambientDt, easeInOut, fadedOpacity, grownPx, offOpacity, reducedMotion, seeded, sfx, useChangedAt, useSettings, useTextGrowth, tapPadRaycast } from '@riddle/fx';
import { Bubble, HINT_MARK, HintRing, RefusalMark, TOP_BAR_GAP, edgedBandGeometry, noHit, safeInsets, toon, topBarReader, useHintPulse, useRefusal } from '@riddle/props';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as THREE from 'three';
import { coinFaceTexture, vaultSfx } from './art';
import { Balance, PIVOT_Y, SCALE_POS, panCentre, type Beam } from './Balance';
import { COINS, MAX_WEIGHINGS, coinName, fakeLine, revealFake, type Know, type Move, type State, type Tilt, type Weighing } from './rules';
import { DOOR_POS, TABLE_Y, TABLE_Z, Vault } from './Vault';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): a tap goes to what is drawn first, to padding only where nothing tappable is drawn. */
const coinPad = tapPadRaycast();

export const MOVE_MS = 3000;
/** Weighing timeline (ms after Weigh is pressed). */
const T_RELEASE = 200;
const T_RESULT = 1500;
const T_RETURN = 2300;
/** One coin's hop from a pan back to its place on the table. */
const RETURN_MS = 420;
/** The weighed coins set off for the table one after another, at most this far apart. */
const RETURN_GAP_MS = 45;
/**
 * Every weighed coin is back in its place by then: a frame's time before the game takes taps again (MOVE_MS), so a tap
 * on a coin's place finds the coin there. The coins used to set off by their number (coin 12 last, 2.8 s in) and the
 * last ones were still in the air for up to 0.2 s after the lock lifted, with nothing at the place a player taps.
 */
const RETURN_END = MOVE_MS - 100;

/** When, after Weigh is pressed, weighed coin `i` sets off back to the table: in turn among the weighed coins, all back by RETURN_END. */
function returnAt(w: Pick<Weighing, 'left' | 'right'>, i: number): number {
  const weighed = [...w.left, ...w.right].sort((a, b) => a - b);
  const k = Math.max(0, weighed.indexOf(i));
  const gap = weighed.length > 1 ? Math.min(RETURN_GAP_MS, (RETURN_END - RETURN_MS - T_RETURN) / (weighed.length - 1)) : 0;
  return T_RETURN + k * gap;
}
/** Accusation timeline. */
const T_DOOR = 900;
const T_PARTY = 1400;
const T_DROP = 950;
const T_FAKE = 1250;
const T_CUCKOO = 1700;
const T_WAH = 2300;

const COIN_R = 0.24;
const COIN_H = 0.07;
const TRAY_RX = 0.55;
const SHOWCASE = new THREE.Vector3(0, 2.45, 0.55);
const SHOW_SCALE = 2.3;

const TILT_ANGLE: Record<Tilt, number> = { left: 0.24, right: -0.24, even: 0 };
const TILT_TEXT: Record<Tilt, string> = { left: 'Left side is heavier!', right: 'Right side is heavier!', even: 'Perfect balance!' };

function traySlot(i: number, out = new THREE.Vector3()) {
  const col = i % 6;
  const row = Math.floor(i / 6);
  return out.set((col - 2.5) * 0.8, TABLE_Y + 0.13, TABLE_Z - 0.35 + row * 0.72);
}

function panSlot(side: 'L' | 'R', index: number, count: number, angle: number, out = new THREE.Vector3()) {
  panCentre(side, angle, out);
  if (count <= 1) return out;
  const r = count <= 3 ? 0.3 : count <= 5 ? 0.42 : 0.48;
  const a = (index / count) * Math.PI * 2 + Math.PI / 2;
  return out.set(out.x + Math.cos(a) * r, out.y, out.z + Math.sin(a) * r);
}

type Anim =
  | { kind: 'weigh'; start: number; w: Weighing }
  | { kind: 'win'; start: number; coin: number }
  | { kind: 'lose'; start: number; coin: number; fake: number; heavy: boolean };

export function Scene({ state, previous, lastMove, status, play, busy, hint, resetCount, moveCount, movedAt: sessionMovedAt }: SceneProps<State, Move>) {
  const high = useSettings((s) => s.quality) === 'high';
  const [left, setLeft] = useState<number[]>([]);
  const [right, setRight] = useState<number[]>([]);
  const [accusing, setAccusing] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [clues, setClues] = useState(true);
  const [revealed, setRevealed] = useState(moveCount);
  const [bubble, setBubble] = useState<{ text: string; pos: [number, number, number]; tone: 'gold' | 'red' | 'white' } | null>(null);
  /** How far the wrong-answer gag has got (drives the shared cartoon pieces). */
  const [gag, setGag] = useState(0);
  const [shake, setShake] = useState(0);
  const [burst, setBurst] = useState(0);
  const [rain, setRain] = useState(0);

  const anim = useRef<Anim | null>(null);
  // When this move was made, read in the drawing that brought it: the weighing's choreography counts from then, as the
  // game's lock does, however late the first frame after it is drawn. And counted from when the session made the move
  // (SceneProps.movedAt), not from that drawing: the 3D scene is drawn in a task of its own after the move is made, and
  // one slow task before that drawing put the whole weighing that much later all the same.
  const movedAt = useChangedAt(`${moveCount}|${resetCount}`, sessionMovedAt);
  const beam = useRef<Beam>({ angle: 0, vel: 0, target: 0, locked: true });
  const doorOpen = useRef(0);
  const blast = useRef(0);
  const lastCount = useRef(moveCount);
  const ui = useRef({ left, right, picked, accusing });
  ui.current = { left, right, picked, accusing };

  const over = status.kind !== 'playing';
  const pending = moveCount > revealed && lastMove?.kind === 'weigh';
  // Until the beam has settled, show what we knew before this weighing.
  const shown = pending && previous ? previous : state;
  const used = shown.log.length;

  // ---- React to moves, undo and restart ----
  useEffect(() => {
    const forward = moveCount > lastCount.current;
    lastCount.current = moveCount;
    setLeft([]);
    setRight([]);
    setAccusing(false);
    setPicked(null);
    setBubble(null);
    setGag(0);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
    const now = performance.now();

    if (forward && lastMove?.kind === 'weigh') {
      const w = state.log[state.log.length - 1];
      anim.current = { kind: 'weigh', start: Math.min(now, movedAt), w };
      at(T_RELEASE, () => {
        vaultSfx.clank();
        beam.current.locked = false;
        beam.current.target = TILT_ANGLE[w.tilt];
        if (w.tilt !== 'even') vaultSfx.creak();
        else beam.current.vel = 0.25;
      });
      at(T_RESULT, () => {
        setRevealed(moveCount);
        setBubble({ text: TILT_TEXT[w.tilt], pos: [SCALE_POS[0], PIVOT_Y + 1.05, SCALE_POS[2]], tone: w.tilt === 'even' ? 'white' : 'gold' });
        if (w.tilt === 'even') vaultSfx.chime();
        else vaultSfx.thud();
      });
      at(T_RETURN, () => {
        beam.current.locked = true;
        beam.current.target = 0;
        vaultSfx.clank();
      });
      at(MOVE_MS - 100, () => setBubble(null));
    } else if (forward && lastMove?.kind === 'accuse') {
      setRevealed(moveCount);
      if (status.kind === 'won') {
        anim.current = { kind: 'win', start: now, coin: lastMove.coin };
        sfx.select();
        at(T_DOOR - 300, () => setBubble({ text: `Coin ${coinName(lastMove.coin)}: ${lastMove.heavy ? 'heavier' : 'lighter'}!`, pos: [SHOWCASE.x, SHOWCASE.y + 1.2, SHOWCASE.z], tone: 'gold' }));
        at(T_DOOR, vaultSfx.door);
        at(T_PARTY, () => {
          setBurst((b) => b + 1);
          setRain((r) => r + 1);
        });
      } else {
        const fake = revealFake(state)!;
        anim.current = { kind: 'lose', start: now, coin: lastMove.coin, fake: fake.coin, heavy: fake.heavy };
        sfx.select();
        sfx.squeak();
        at(T_DROP, () => {
          vaultSfx.thud();
          setGag(1);
          setShake((n) => n + 1);
        });
        at(T_FAKE, () => {
          sfx.poof();
          vaultSfx.steam();
          vaultSfx.giggle();
          setGag(2);
          setBubble({ text: fakeLine(state)!, pos: [SHOWCASE.x, SHOWCASE.y + 1.2, SHOWCASE.z], tone: 'red' });
        });
        at(T_CUCKOO, () => {
          sfx.boing();
          vaultSfx.cuckoo(0.15);
          vaultSfx.cuckoo(0.75);
          setGag(3);
        });
        at(T_WAH, sfx.sadTrombone);
      }
    } else {
      // Undo or restart: everything goes back quickly.
      anim.current = null;
      beam.current.locked = true;
      beam.current.target = 0;
      setRevealed(moveCount);
      setRain(0);
    }
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveCount, resetCount]);

  // ---- Coin input ----
  const canAct = !busy && !over && !pending;
  const nope = useRefusal();
  const refuseCoin = (i: number, say: string) => {
    sfx.denied();
    const p = outer.current[i]?.getWorldPosition(new THREE.Vector3()) ?? traySlot(i);
    nope.refuse([p.x, p.y + 0.75, p.z], say);
  };
  const onCoin = (i: number) => {
    if (!canAct) return;
    if (accusing) {
      sfx.select();
      setPicked(i);
      return;
    }
    if (used >= MAX_WEIGHINGS) {
      refuseCoin(i, 'No weighings left');
      return;
    }
    if (left.includes(i)) {
      setLeft(left.filter((c) => c !== i));
      if (right.length < 6) setRight([...right, i]);
      sfx.hop();
    } else if (right.includes(i)) {
      setRight(right.filter((c) => c !== i));
      sfx.deselect();
    } else if (left.length < 6) {
      setLeft([...left, i]);
      sfx.hop();
    } else if (right.length < 6) {
      setRight([...right, i]);
      sfx.hop();
    } else refuseCoin(i, 'Both pans are full');
  };
  const canWeigh = canAct && used < MAX_WEIGHINGS && left.length > 0 && left.length === right.length;
  const weigh = () => {
    if (!canWeigh) return sfx.denied();
    play({ kind: 'weigh', left, right });
  };
  const accuse = (heavy: boolean) => {
    if (!canAct || picked == null) return;
    play({ kind: 'accuse', coin: picked, heavy });
  };

  // ---- Coin materials (one engraved face per coin) ----
  const faces = useMemo(
    () =>
      Array.from({ length: COINS }, (_, i) => {
        const map = coinFaceTexture(coinName(i));
        return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0, metalness: 0.2, roughness: 0.45 });
      }),
    [],
  );
  const edge = useMemo(() => new THREE.MeshStandardMaterial({ color: '#d29b32', metalness: 0.9, roughness: 0.35 }), []);
  const coinGeo = useMemo(() => new THREE.CylinderGeometry(COIN_R, COIN_R, COIN_H, 36), []);
  useEffect(() => () => faces.forEach((m) => (m.map?.dispose(), m.dispose())), [faces]);

  // ---- Per-frame choreography of the coins, door, steam and alarm ----
  const outer = useRef<(THREE.Group | null)[]>([]);
  const tilt = useRef<(THREE.Group | null)[]>([]);
  const hops = useMemo(
    () => Array.from({ length: COINS }, () => ({ key: '', from: new THREE.Vector3(), start: 0, dur: 1, h: 0, flip: 0, rx0: 0, landed: true })),
    [],
  );
  const alarm = useRef<THREE.PointLight>(null);
  const tgt = useMemo(() => new THREE.Vector3(), []);
  const knowRef = useRef<Know[]>(shown.know);
  knowRef.current = shown.know;
  const cluesRef = useRef(clues);
  cluesRef.current = clues;

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const now = performance.now();
    const a = anim.current;
    const el = a ? now - a.start : Infinity;
    const u = ui.current;
    const ang = beam.current.angle;

    // Door and steam.
    const doorTarget = a?.kind === 'win' ? THREE.MathUtils.clamp((el - T_DOOR) / 2300, 0, 1) : 0;
    doorOpen.current = a?.kind === 'win' ? doorTarget : Math.max(0, doorOpen.current - dt * 1.5);
    const blastTarget = a?.kind === 'lose' && el > T_FAKE && el < T_FAKE + 1800 ? 1 : 0;
    blast.current = THREE.MathUtils.lerp(blast.current, blastTarget, dt * 4);
    // With Reduce Motion on, the alarm light glows a steady red instead of flashing.
    const alarmOn = a?.kind === 'lose' && el > T_DROP;
    if (alarm.current) alarm.current.intensity = !alarmOn ? 0 : reducedMotion() ? 5 : (0.5 + 0.5 * Math.sin(clock.elapsedTime * 9)) * 14;

    for (let i = 0; i < COINS; i++) {
      const g = outer.current[i];
      const t = tilt.current[i];
      if (!g || !t) continue;
      // Where should this coin be?
      let key = 'tray';
      let rx = TRAY_RX;
      let spin = false;
      let dur = RETURN_MS;
      traySlot(i, tgt);
      const wl = a?.kind === 'weigh' && el < returnAt(a.w, i) ? a.w : null;
      if (wl && (wl.left.includes(i) || wl.right.includes(i))) {
        const side = wl.left.includes(i) ? 'L' : 'R';
        const list = side === 'L' ? wl.left : wl.right;
        panSlot(side, list.indexOf(i), list.length, ang, tgt);
        key = `${side}${list.indexOf(i)}`;
        rx = 0;
      } else if (a?.kind === 'win' && a.coin === i) {
        tgt.copy(SHOWCASE);
        tgt.y += Math.sin(clock.elapsedTime * 2) * 0.06;
        key = 'show';
        rx = Math.PI / 2;
        spin = true;
        dur = 800;
      } else if (a?.kind === 'lose' && a.coin === i && el < T_DROP) {
        tgt.set(SHOWCASE.x - 0.9, SHOWCASE.y - 0.2, SHOWCASE.z);
        key = 'accused';
        rx = Math.PI / 2;
        dur = 650;
      } else if (a?.kind === 'lose' && a.fake === i && el > T_FAKE) {
        tgt.copy(SHOWCASE);
        key = 'show';
        rx = Math.PI / 2;
        dur = 600;
      } else if (!a || a.kind === 'weigh') {
        if (u.accusing && u.picked === i) {
          tgt.y += 0.28;
          key = 'picked';
          rx = 1.0;
          dur = 260;
        } else if (u.left.includes(i) || u.right.includes(i)) {
          const side = u.left.includes(i) ? 'L' : 'R';
          const list = side === 'L' ? u.left : u.right;
          panSlot(side, list.indexOf(i), list.length, ang, tgt);
          key = `${side}${list.indexOf(i)}:${list.length}`;
          rx = 0;
        }
      }

      const hp = hops[i];
      if (hp.key === '') {
        g.position.copy(tgt);
        t.rotation.x = rx;
        hp.key = key;
      } else if (hp.key !== key) {
        const fromTray = hp.key === 'tray' || hp.key === 'picked';
        const toPan = key[0] === 'L' || key[0] === 'R';
        const samePan = toPan && hp.key[0] === key[0];
        hp.from.copy(g.position);
        // A weighed coin's way back keeps to the move's clock: it counts from when it was due to set off, so one late
        // frame (a phone can hold one for half a second) does not move its landing past the lock.
        hp.start = a?.kind === 'weigh' && key === 'tray' && (hp.key[0] === 'L' || hp.key[0] === 'R') ? Math.min(now, a.start + returnAt(a.w, i)) : now;
        hp.dur = samePan ? 220 : dur;
        hp.h = samePan ? 0.08 : hp.from.distanceTo(tgt) > 1 ? 0.9 : 0.3;
        hp.flip = fromTray && toPan ? 1 : 0;
        hp.rx0 = t.rotation.x % (Math.PI * 2);
        hp.key = key;
        hp.landed = false;
      }
      const p = Math.min((now - hp.start) / hp.dur, 1);
      const e = easeInOut(p);
      g.position.lerpVectors(hp.from, tgt, e);
      g.position.y += Math.sin(Math.PI * p) * hp.h;
      t.rotation.x = THREE.MathUtils.lerp(hp.rx0, rx, e) + hp.flip * Math.PI * 2 * e;
      if (p >= 1 && !hp.landed) {
        hp.landed = true;
        if (key[0] === 'L' || key[0] === 'R' || key === 'tray') vaultSfx.clink();
      }
      // Party: everyone hops on the table.
      if (a?.kind === 'win' && el > T_PARTY && key === 'tray') g.position.y += Math.abs(Math.sin(clock.elapsedTime * 7 + i * 0.9)) * 0.22;
      const sc = THREE.MathUtils.lerp(g.scale.x, key === 'show' ? SHOW_SCALE : key === 'accused' ? 1.6 : 1, Math.min(1, dt * 5));
      g.scale.setScalar(sc);
      // Lose: the fake does a cheeky victory wiggle; the wrongly accused coin wobbles, dizzy.
      let roll = 0;
      if (a?.kind === 'lose' && key === 'show') {
        const ct = clock.elapsedTime;
        g.position.y += Math.abs(Math.sin(ct * 6)) * 0.22;
        g.position.x += Math.sin(ct * 3) * 0.25;
        roll = Math.sin(ct * 6) * 0.28;
      } else if (a?.kind === 'lose' && i === a.coin && el > T_DROP) roll = Math.sin(clock.elapsedTime * 4) * 0.18;
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, roll, Math.min(1, dt * 10));
      // With Reduce Motion on, the showcased coin does not spin.
      if (spin) g.rotation.y += ambientDt(dt) * 2.6;
      else g.rotation.y = THREE.MathUtils.lerp(Math.atan2(Math.sin(g.rotation.y), Math.cos(g.rotation.y)), 0, Math.min(1, dt * 8));

      // Glow and dimming.
      const m = faces[i];
      const glowing = key === 'show' && a ? (a.kind === 'win' ? 1.1 : 0.9) : key === 'picked' ? 0.35 : 0;
      m.emissiveIntensity = THREE.MathUtils.lerp(m.emissiveIntensity, glowing, dt * 4);
      m.emissive.set(a?.kind === 'lose' && key === 'show' ? '#7dff6b' : '#ffcf6b');
      const dim = cluesRef.current && knowRef.current[i] === 'G' && key === 'tray' && a?.kind !== 'win' ? 0.38 : 1;
      const c = THREE.MathUtils.lerp(m.color.r, dim, dt * 5);
      m.color.setRGB(c, c, c);
    }
  });

  // ---- Hint rings ----
  // The two groups of a weighing differ in shape as well as in colour: round rings for one pan, squares for the other.
  const hintRings: { coin: number; color: string; square?: boolean }[] = [];
  if (hint && !busy && !pending) {
    if (hint.kind === 'weigh') {
      hint.left.forEach((c) => hintRings.push({ coin: c, color: '#ffd166' }));
      hint.right.forEach((c) => hintRings.push({ coin: c, color: '#7dd3fc', square: true }));
    } else hintRings.push({ coin: hint.coin, color: '#ff7b9c' });
  }

  const loseInfo = status.kind === 'lost' && lastMove?.kind === 'accuse' ? { coin: lastMove.coin, fake: revealFake(state)?.coin ?? -1 } : null;
  const showMarkers = clues && !over && !(anim.current && anim.current.kind !== 'weigh');
  const onPan = (i: number) =>
    left.includes(i) || right.includes(i) || (busy && lastMove?.kind === 'weigh' && (lastMove.left.includes(i) || lastMove.right.includes(i)));

  // Grown to the accessibility text sizes, or in a small window, the panels take another layout (GROWN_CSS): the buttons
  // alone in the right column, the words above the ledger in the left one.
  const columns = useColumns();
  const controlsProps: ControlsProps = {
    used,
    left,
    right,
    accusing,
    picked,
    clues,
    canWeigh,
    onWeigh: weigh,
    onClear: () => {
      sfx.deselect();
      setLeft([]);
      setRight([]);
    },
    onAccuse: () => {
      sfx.click();
      setLeft([]);
      setRight([]);
      setPicked(null);
      setAccusing(true);
    },
    onCancel: () => {
      sfx.deselect();
      setAccusing(false);
      setPicked(null);
    },
    onVerdict: accuse,
    onClues: () => setClues((c) => !c),
  };
  return (
    <Shake trigger={shake}>
      <ClearOfBorders />
      <Vault high={high} doorOpen={doorOpen} blast={blast} />
      <Balance beam={beam} used={used} high={high} />
      <RefusalMark refusal={nope.refusal} />
      <pointLight ref={alarm} position={[0, 4.5, -1]} color="#ff3b3b" intensity={0} distance={14} decay={1.4} />

      {Array.from({ length: COINS }, (_, i) => (
        <group key={i} ref={(g) => void (outer.current[i] = g)}>
          <group ref={(g) => void (tilt.current[i] = g)}>
            <Clickable onClick={() => onCoin(i)} disabled={!canAct} hoverScale={1.12}>
              <mesh geometry={coinGeo} material={[edge, faces[i], faces[i]]} rotation-y={Math.PI / 2} castShadow receiveShadow />
              <mesh visible={false} raycast={coinPad}>
                <cylinderGeometry args={[0.4, 0.4, 0.34, 10]} />
              </mesh>
            </Clickable>
            {loseInfo && (i === loseInfo.fake || i === loseInfo.coin) && <CoinFace anim={anim} cheeky={i === loseInfo.fake} />}
          </group>
          {loseInfo && i === loseInfo.coin && gag >= 1 && <DizzyStars position={[0, 0.42, 0]} radius={0.34} />}
          {showMarkers && !onPan(i) && (shown.know[i] === 'H' || shown.know[i] === 'L') && <Marker heavy={shown.know[i] === 'H'} seed={i} />}
        </group>
      ))}

      {/* A coin's place on the table still answers while the coin is on a pan: "tap again" works where the
          player tapped the first time, as well as on the coin itself. */}
      {canAct &&
        !accusing &&
        Array.from({ length: COINS }, (_, i) => i)
          .filter((i) => left.includes(i) || right.includes(i))
          .map((i) => <EmptySpot key={i} coin={i} onTap={() => onCoin(i)} />)}

      {hintRings.map(({ coin, color, square }) => {
        const p = traySlot(coin);
        return square ? (
          <HintSquare key={`${coin}${color}`} position={[p.x, TABLE_Y + 0.012, p.z]} color={color} />
        ) : (
          <HintRing key={`${coin}${color}`} position={[p.x, TABLE_Y + 0.012, p.z]} radius={0.4} color={color} hint />
        );
      })}
      {accusing && picked != null && (
        <HintRing position={[traySlot(picked).x, TABLE_Y + 0.012, traySlot(picked).z]} radius={0.42} color="#ff7b9c" />
      )}

      <Cuckoo anim={anim} />
      {loseInfo && gag >= 1 && gag < 3 && <ComicWord position={[traySlot(loseInfo.coin).x, TABLE_Y + 0.9, traySlot(loseInfo.coin).z]} text="CLONK!" />}
      {/* Kept whole, off the top bar (the HD switch) and the giggle, and beside the "Oh no!" card: the zoom carries the bird up to the screen's top edge. */}
      {gag >= 3 && <ComicWord position={[DOOR_POS[0] + 2.7, DOOR_POS[1] + 0.9, DOOR_POS[2] + 3.4]} text="CUCKOO!" color="#ff8fb1" size={40} tilt={8} keepOnScreen besideCard clearOfBar />}
      <FocusCam target={[0.4, 1.9, -0.2]} active={gag >= 2} closer={0.85} />
      {bubble && (
        // The fake coin's giggle in the loss, and the gold bubble that names the fake coin in the win ("Coin 9: lighter!"),
        // keep whole and clear of the "Oh no!" or "Solved!" card, or step away while it is up. The weighing's bubbles
        // never meet a card: the level ends only on a naming.
        <Bubble key={bubble.text} position={bubble.pos} tone={bubble.tone} clearOfBars besideCard>
          {bubble.text}
        </Bubble>
      )}
      <Burst trigger={burst} position={[SHOWCASE.x, SHOWCASE.y, SHOWCASE.z]} count={high ? 260 : 120} />
      <CoinRain trigger={rain} count={high ? 80 : 30} />

      {!over && (
        <Overlay>
          <style>{CONTROLS_CSS}</style>
          {columns && <style>{GROWN_CSS}</style>}
          {columns ? (
            <LeftColumn>
              {canAct && <CluesToggle {...controlsProps} />}
              {canAct && <Status {...controlsProps} />}
              <Ledger log={shown.log} inColumn />
              {canAct && <Legend {...controlsProps} />}
            </LeftColumn>
          ) : (
            <Ledger log={shown.log} />
          )}
          {canAct && <Controls {...controlsProps} grown={columns} />}
        </Overlay>
      )}
    </Shake>
  );
}

// ---------------- Slapstick for a wrong answer ----------------

type AnimRef = React.MutableRefObject<Anim | null>;
const loseTime = (anim: AnimRef) => (anim.current?.kind === 'lose' ? performance.now() - anim.current.start : -1);
/** 0 → 1 with a springy overshoot. */
const popIn = (x: number) => {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

/**
 * A cartoon face on a coin's top side (coin-local: +y is the face, -z is "up" on the number).
 * The fake gets a cheeky grin and a tongue; the wrongly accused coin gets shocked eyes, then X eyes.
 */
function CoinFace({ anim, cheeky }: { anim: AnimRef; cheeky: boolean }) {
  const root = useRef<THREE.Group>(null);
  const pupils = useRef<THREE.Group>(null);
  const tongue = useRef<THREE.Mesh>(null);
  const shocked = useRef<THREE.Group>(null);
  const dizzy = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const el = loseTime(anim);
    const r = root.current;
    if (!r) return;
    const from = cheeky ? T_FAKE + 150 : 120;
    r.scale.setScalar(el < 0 ? 0 : Math.max(0, popIn((el - from) / 350)));
    const t = clock.elapsedTime;
    if (pupils.current) pupils.current.position.x = Math.sin(t * 2.5) * 0.018;
    if (tongue.current) tongue.current.rotation.y = Math.sin(t * 14) * 0.5;
    if (!cheeky) {
      const knocked = el > T_DROP;
      if (shocked.current) shocked.current.visible = !knocked;
      if (dizzy.current) {
        dizzy.current.visible = knocked;
        dizzy.current.rotation.y = t * 9;
      }
    }
  });
  const white = toon('#ffffff', { rough: 0.4, flat: false });
  const ink = toon('#1d1010', { rough: 0.3, flat: false });
  const pink = toon('#ff6f91', { rough: 0.5, flat: false });
  const h = COIN_H / 2 + 0.006;
  const eye = (x: number, r = 0.058) => (
    <mesh key={x} position={[x, h, -0.06]} scale={[1, 0.35, 1]} material={white}>
      <sphereGeometry args={[r, 14, 10]} />
    </mesh>
  );
  return (
    <group ref={root} scale={0}>
      {cheeky ? (
        <>
          {eye(-0.085)}
          {eye(0.085)}
          <group ref={pupils}>
            {[-0.085, 0.085].map((x) => (
              <mesh key={x} position={[x, h + 0.02, -0.075]} scale={[1, 0.4, 1]} material={ink}>
                <sphereGeometry args={[0.028, 10, 8]} />
              </mesh>
            ))}
          </group>
          {/* sly eyebrows */}
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.085, h + 0.01, -0.135]} rotation-y={s * 0.45} material={ink}>
              <boxGeometry args={[0.09, 0.012, 0.018]} />
            </mesh>
          ))}
          {/* big grin */}
          <mesh position={[0, h, 0.045]} rotation-x={Math.PI / 2} material={ink}>
            <torusGeometry args={[0.085, 0.017, 6, 20, Math.PI]} />
          </mesh>
          <mesh ref={tongue} position={[0.035, h + 0.006, 0.135]} material={pink}>
            <boxGeometry args={[0.055, 0.012, 0.075]} />
          </mesh>
        </>
      ) : (
        <>
          <group ref={shocked}>
            {eye(-0.085, 0.066)}
            {eye(0.085, 0.066)}
            {[-0.085, 0.085].map((x) => (
              <mesh key={x} position={[x, h + 0.022, -0.06]} scale={[1, 0.4, 1]} material={ink}>
                <sphereGeometry args={[0.018, 10, 8]} />
              </mesh>
            ))}
            {/* little "o" mouth */}
            <mesh position={[0, h, 0.09]} rotation-x={Math.PI / 2} material={ink}>
              <torusGeometry args={[0.032, 0.012, 6, 16]} />
            </mesh>
          </group>
          <group ref={dizzy} visible={false}>
            {[-0.085, 0.085].map((x) =>
              [1, -1].map((s) => (
                <mesh key={`${x}${s}`} position={[x, h, -0.06]} rotation-y={s * Math.PI / 4} material={ink}>
                  <boxGeometry args={[0.1, 0.012, 0.02]} />
                </mesh>
              )),
            )}
            {/* wobbly mouth */}
            <mesh position={[0, h, 0.11]} rotation-x={-Math.PI / 2} material={ink}>
              <torusGeometry args={[0.05, 0.012, 6, 16, Math.PI]} />
            </mesh>
          </group>
        </>
      )}
    </group>
  );
}

/** A clockwork cuckoo bird that springs out of the vault door to announce a wrong answer. */
function Cuckoo({ anim }: { anim: AnimRef }) {
  const root = useRef<THREE.Group>(null);
  const bird = useRef<THREE.Group>(null);
  const beak = useRef<THREE.Group>(null);
  const wings = useRef<THREE.Group[]>([]);
  const coils = useRef<THREE.Group>(null);
  const COILS = 7;
  /** Where the bird ends up, relative to the door hub: out, to the side, clear of the balance. */
  const END = new THREE.Vector3(1.5, 0.35, 3.4);
  useFrame(({ clock }) => {
    const r = root.current;
    if (!r) return;
    const el = loseTime(anim);
    const ext = el > T_CUCKOO ? popIn((el - T_CUCKOO) / 450) : 0;
    r.visible = ext > 0.001;
    const t = clock.elapsedTime;
    const wobble = el > T_CUCKOO + 450 ? Math.sin(t * 7) * 0.06 : 0;
    if (bird.current) {
      bird.current.position.set(END.x * ext, END.y * ext, 0.2 + (END.z - 0.2) * ext + wobble);
      bird.current.rotation.z = Math.sin(t * 5) * 0.15;
      bird.current.rotation.x = -0.15 + Math.sin(t * 9) * 0.06;
    }
    // Beak opens on each "cuck-oo".
    const since = el - T_CUCKOO - 150;
    // With Reduce Motion on, the beak stays shut instead of clacking.
    const call = !reducedMotion() && since > 0 && since % 600 < 420 ? Math.abs(Math.sin((since % 600) / 420 * Math.PI * 2)) : 0;
    if (beak.current) beak.current.rotation.x = call * 0.6;
    wings.current.forEach((w, k) => w && (w.rotation.z = (k ? -1 : 1) * (0.3 + Math.abs(Math.sin(t * 16)) * 0.7)));
    if (coils.current)
      coils.current.children.forEach((c, k) => {
        const f = ((k + 0.5) / COILS) * ext;
        c.position.set(END.x * f, END.y * f - 0.25 * (k / COILS) * ext, 0.2 + (END.z - 0.2) * f + wobble * (k / COILS));
        c.lookAt(END.x, END.y, END.z + 5);
      });
  });
  const red = toon('#e94b3c', { rough: 0.6 });
  const cream = toon('#ffe9c2', { rough: 0.7 });
  const yellow = toon('#ffc23a', { rough: 0.5 });
  const brassMat = toon('#d9a441', { metal: 0.85, rough: 0.32, flat: false });
  const ink = toon('#1d1010', { flat: false });
  const white = toon('#ffffff', { flat: false });
  return (
    <group ref={root} position={DOOR_POS} visible={false}>
      <group ref={coils}>
        {Array.from({ length: COILS }, (_, k) => (
          <mesh key={k} material={brassMat} castShadow>
            <torusGeometry args={[0.11, 0.025, 6, 14]} />
          </mesh>
        ))}
      </group>
      <group ref={bird} scale={1.7}>
        {/* body */}
        <mesh position-y={0.05} scale={[1, 0.95, 1.15]} material={red} castShadow>
          <icosahedronGeometry args={[0.26, 1]} />
        </mesh>
        <mesh position={[0, 0.0, 0.17]} scale={[0.8, 0.8, 0.5]} material={cream}>
          <icosahedronGeometry args={[0.2, 1]} />
        </mesh>
        {/* head */}
        <group position={[0, 0.36, 0.08]}>
          <mesh material={red} castShadow>
            <icosahedronGeometry args={[0.19, 1]} />
          </mesh>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.08, 0.04, 0.15]}>
              <mesh material={white}>
                <sphereGeometry args={[0.055, 12, 10]} />
              </mesh>
              <mesh position-z={0.04} material={ink}>
                <sphereGeometry args={[0.026, 10, 8]} />
              </mesh>
            </group>
          ))}
          {/* crest */}
          {[-0.05, 0, 0.05].map((x, k) => (
            <mesh key={x} position={[x, 0.2, -0.02 - k * 0.02]} rotation-z={-x * 4} material={yellow}>
              <coneGeometry args={[0.03, 0.14, 5]} />
            </mesh>
          ))}
          {/* beak: top fixed, bottom opens */}
          <mesh position={[0, -0.01, 0.2]} rotation-x={Math.PI / 2} material={yellow}>
            <coneGeometry args={[0.06, 0.16, 6]} />
          </mesh>
          <group ref={beak} position={[0, -0.05, 0.14]}>
            <mesh position={[0, 0, 0.06]} rotation-x={Math.PI / 2} scale={[1, 1, 0.5]} material={toon('#e89a1c')}>
              <coneGeometry args={[0.05, 0.13, 6]} />
            </mesh>
          </group>
        </group>
        {/* wings */}
        {[-1, 1].map((s, k) => (
          <group key={s} position={[s * 0.22, 0.1, 0]} ref={(g) => void (g && (wings.current[k] = g))}>
            <mesh position={[s * 0.12, 0, 0]} scale={[1, 0.35, 0.8]} material={red} castShadow>
              <icosahedronGeometry args={[0.15, 0]} />
            </mesh>
          </group>
        ))}
        {/* tail */}
        <mesh position={[0, 0.12, -0.3]} rotation-x={-0.9} material={yellow}>
          <coneGeometry args={[0.1, 0.25, 5]} />
        </mesh>
      </group>
    </group>
  );
}

/** A small glowing arrow over a coin: up = "if fake, it is heavy", down = "if fake, it is light". */
function Marker({ heavy, seed }: { heavy: boolean; seed: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.position.y = 0.42 + Math.sin(clock.elapsedTime * 3 + seed) * 0.05;
      ref.current.rotation.y = clock.elapsedTime * 1.5;
    }
  });
  const mat = heavy ? toon('#ff8a5c', { emissive: '#ff5a2a', emissiveIntensity: 2.6 }) : toon('#7cc8ff', { emissive: '#3aa0ff', emissiveIntensity: 2.6 });
  return (
    <group ref={ref}>
      <mesh rotation-x={heavy ? 0 : Math.PI} material={mat}>
        <coneGeometry args={[0.09, 0.18, 4]} />
      </mesh>
      <mesh position-y={heavy ? -0.13 : 0.13} material={mat}>
        <boxGeometry args={[0.05, 0.1, 0.05]} />
      </mesh>
    </group>
  );
}

/** A hint mark like the shared HintRing, but a square: it marks the coins for the other pan, so the two groups differ in shape. */
function HintSquare({ position, color }: { position: [number, number, number]; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  useHintPulse(ref);
  // Four corners make a square; turned an eighth so its sides run along the rows of coins. It wears the ring's dark edge.
  const geometry = useMemo(() => edgedBandGeometry(0.43, 0.56, 0.035, color, 4, Math.PI / 4), [color]);
  return (
    <mesh ref={ref} position={position} rotation-x={-Math.PI / 2} geometry={geometry} raycast={noHit} name={HINT_MARK}>
      <meshBasicMaterial vertexColors transparent toneMapped={false} depthWrite={false} fog={false} />
    </mesh>
  );
}

/** Gold coins pouring out of the vault on a win. */
function CoinRain({ trigger, count }: { trigger: number; count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const parts = useMemo(
    () => Array.from({ length: count }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), on: false })),
    [count],
  );
  const o = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    const rnd = seeded(trigger * 31 + 7);
    parts.forEach((pt) => {
      // With Reduce Motion on, the coins are not thrown (like the shared confetti).
      pt.on = trigger > 0 && !reducedMotion();
      // Burst out of the vault door towards the player, in a fan.
      pt.p.set((rnd() - 0.5) * 2.4, 2.3 + rnd() * 1.2, -6 + rnd() * 0.4);
      pt.v.set((rnd() - 0.5) * 6, 3 + rnd() * 4, 4 + rnd() * 4.5);
      pt.r.set(rnd() * 6, rnd() * 6, rnd() * 6);
      pt.w.set((rnd() - 0.5) * 16, (rnd() - 0.5) * 8, (rnd() - 0.5) * 16);
    });
  }, [trigger, parts]);
  useFrame((_, rawDt) => {
    const m = ref.current;
    if (!m) return;
    const dt = Math.min(rawDt, 1 / 30);
    parts.forEach((pt, i) => {
      if (pt.on) {
        pt.v.y -= 9.8 * dt;
        pt.p.addScaledVector(pt.v, dt);
        if (pt.p.y < 0.03) {
          pt.p.y = 0.03;
          pt.v.y = Math.abs(pt.v.y) * 0.35;
          pt.v.x *= 0.6;
          pt.v.z *= 0.6;
          pt.w.multiplyScalar(0.5);
          if (Math.abs(pt.v.y) < 0.4) {
            pt.v.set(0, 0, 0);
            pt.r.x = THREE.MathUtils.lerp(pt.r.x, 0, 0.2);
            pt.r.z = THREE.MathUtils.lerp(pt.r.z, 0, 0.2);
            pt.w.set(0, 0, 0);
          }
        }
        if (pt.p.z > 4) pt.v.z = -Math.abs(pt.v.z) * 0.3;
        pt.r.x += pt.w.x * dt;
        pt.r.y += pt.w.y * dt;
        pt.r.z += pt.w.z * dt;
      }
      o.position.copy(pt.p);
      o.rotation.copy(pt.r);
      o.scale.setScalar(pt.on ? 1 : 0);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false} castShadow material={toon('#f2bf45', { metal: 0.9, rough: 0.3, flat: false })}>
      <cylinderGeometry args={[0.16, 0.16, 0.04, 14]} />
    </instancedMesh>
  );
}

// ---------------- The scene and the screen's borders ----------------

/** How often the screen's borders are read again, in milliseconds: they change only with the screen. */
const BORDERS_MS = 250;
/** The least room between a side panel and the screen's edge (CONTROLS_CSS). */
const EDGE = 12;
/**
 * How much wider the buttons' panel is than the ledger (or the left column) where a border on one side narrows them, in
 * pixels: the two are as wide as each other in two columns (GROWN_CSS), and on a larger screen the ledger is
 * the wider one (CONTROLS_CSS).
 */
const wider = (grown: boolean, size: { width: number; height: number }) => (grown ? 0 : size.width >= 760 && size.height > 500 ? -30 : 12);

/**
 * Draws the scene in the middle of the room between the two side panels where the screen has a border (its safe area)
 * on one side only, as the panel there keeps off it. With the same border on both sides, as on an iPhone with a
 * Dynamic Island, or with none, the camera is left exactly as the shell sets it.
 * That is Apple's folding iPhone, once an app built with Xcode 27 fills it: tried with 84 points on one side, the
 * buttons' panel lay over coins 6 and 12 on its outer screen (678 by 466), and over coin 6 on the inner one (951 by
 * 669) at the largest text size.
 * The picture moves sideways (the camera's view offset, as in level 17); its size, its angle and the player's own
 * turning of the view stay. The panels are narrower there too (`--one-side` in CONTROLS_CSS).
 */
function ClearOfBorders() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const grown = useColumns();
  const last = useRef({ at: -Infinity, size, grown, shift: 0 });
  useFrame(() => {
    const l = last.current;
    const now = performance.now();
    const resized = l.size !== size;
    // The borders are read by the clock, not only on a new size: a phone turned end for end swaps its sides and keeps its size.
    if (!resized && l.grown === grown && now - l.at < BORDERS_MS) return;
    const { left, right } = safeInsets();
    const shift = left === right ? 0 : (Math.max(EDGE, right) - Math.max(EDGE, left) + wider(grown, size)) / 2;
    const same = shift === l.shift && (!resized || shift === 0);
    last.current = { at: now, size, grown, shift };
    if (same) return;
    if (shift === 0) camera.clearViewOffset();
    else camera.setViewOffset(size.width, size.height, shift, 0, size.width, size.height);
  });
  // The canvas and its camera stay for the next level: the view is put back as the level leaves.
  useEffect(
    () => () => {
      if (last.current.shift !== 0) camera.clearViewOffset();
      last.current = { ...last.current, at: -Infinity, shift: 0 };
    },
    [camera],
  );
  return null;
}

// ---------------- HTML overlay ----------------

/**
 * Pins its children to the screen (not to a point in 3D), in a DOM layer over the canvas.
 * Our own root rather than drei's <Html>: when the shell's Suspense hides and re-shows the scene,
 * <Html> recreates its root while the old one is still unmounting, which empties it.
 *
 * The layer carries `--bar-clear`: TOP_BAR_GAP below the top bar's lower edge, kept up to date on each drawn frame.
 * The ledger hangs no higher (CONTROLS_CSS): the bar's panels grow with the player's text size, and at the largest,
 * on an iPad held sideways, the level's name panel reached 9 points down over the ledger's fixed place.
 */
function Overlay({ children }: { children: ReactNode }) {
  const gl = useThree((s) => s.gl);
  const holder = useRef<{ el: HTMLDivElement; root: Root; kill?: ReturnType<typeof setTimeout> } | null>(null);
  const barBottom = useMemo(() => topBarReader(gl.domElement), [gl]);
  const inColumns = useRef(false);
  inColumns.current = useColumns();
  const clearBar = () => {
    const el = holder.current?.el;
    if (!el) return;
    const v = `${Math.ceil(barBottom() + TOP_BAR_GAP)}px`;
    if (el.style.getPropertyValue('--bar-clear') !== v) el.style.setProperty('--bar-clear', v);
    if (inColumns.current) clearCorners(el);
  };
  useFrame(clearBar);
  useLayoutEffect(() => {
    let h = holder.current;
    if (h?.kill) clearTimeout(h.kill);
    if (!h) {
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:5;overflow:hidden';
      h = holder.current = { el, root: createRoot(el) };
    }
    const parent = gl.domElement.parentElement;
    if (parent && h.el.parentElement !== parent) parent.appendChild(h.el);
    clearBar();
    const mine = h;
    return () => {
      mine.kill = setTimeout(() => {
        mine.root.unmount();
        mine.el.remove();
        if (holder.current === mine) holder.current = null;
      }, 0);
    };
  }, [gl]);
  useLayoutEffect(() => {
    holder.current?.root.render(
      <div style={{ position: 'relative', width: '100%', height: '100%', fontFamily: 'Fredoka, system-ui, sans-serif', color: '#fff7e0' }}>{children}</div>,
    );
  });
  return null;
}

/**
 * From any growth of the words the panels take GROWN_CSS: already at the largest size without the accessibility sizes
 * (1.35) the ledger as it stands reached down over the undo buttons on a 667 by 375 iPhone after the third weighing.
 */
const GROWN_FROM = 1;

/**
 * A small window on an iPad: iPadOS lets the player make one, down to 486 by 375, once the app is built with the iOS 27
 * SDK. The balance and the coins are drawn there by the window's width, and the two panels as they stand (CONTROLS_CSS)
 * are not: from about 640 points down they lay over the pans, and from about 570 the buttons' panel lay over coins 6
 * and 12, so that the level could be won only after turning the view. The columns of GROWN_CSS go by the width and
 * leave the middle free. A taller window holds the panels above and below the scene, as an upright phone does.
 *
 * No iPhone's screen comes under it: upright they are narrower than `from`, and sideways at least 16 by 9, longer than
 * `ratio` against their height.
 */
const SMALL_WINDOW = { from: 480, width: 645, height: 560, ratio: 1.75 };
/** Do the panels stand in GROWN_CSS's two columns? */
function useColumns(): boolean {
  const small = useThree(({ size: { width, height } }) => {
    const w = SMALL_WINDOW;
    return width >= w.from && width < w.width && height < w.height && width < height * w.ratio;
  });
  return useTextGrowth() > GROWN_FROM || small;
}

/** How often the corners' buttons are measured again, in milliseconds: they change only with the screen and the text size. */
const CORNERS_MS = 250;
let cornersAt = -Infinity;

/**
 * Grown, the left column ends above the undo buttons (`--undo-clear`, from the layer's bottom edge) and the right one
 * above Hint (`--hint-clear`), with TOP_BAR_GAP to spare: measured, as both grow with the player's text size.
 */
function clearCorners(layer: HTMLElement) {
  const now = performance.now();
  if (now - cornersAt < CORNERS_MS) return;
  cornersAt = now;
  const bottom = layer.getBoundingClientRect().bottom;
  const set = (name: string, button: HTMLElement | null | undefined) => {
    const r = button?.getBoundingClientRect();
    if (!r || r.width < 4) return;
    const v = `${Math.ceil(bottom - r.top + TOP_BAR_GAP)}px`;
    if (layer.style.getPropertyValue(name) !== v) layer.style.setProperty(name, v);
  };
  const undo = document.querySelector<HTMLElement>('button[aria-label="Undo"]');
  set('--undo-clear', undo?.closest<HTMLElement>('.glass') ?? undo);
  set('--hint-clear', [...document.querySelectorAll<HTMLElement>('button[aria-label="Hint"]')].find((b) => b.getBoundingClientRect().width > 4));
}

const panel: CSSProperties = {
  background: 'linear-gradient(180deg, rgba(58,38,46,.86), rgba(30,20,28,.86))',
  border: '1px solid rgba(255,206,120,.5)',
  boxShadow: '0 10px 30px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,230,170,.25)',
  borderRadius: 20,
  backdropFilter: 'blur(10px)',
  pointerEvents: 'auto',
};

function Chip({ n, tone }: { n: number; tone: 'L' | 'R' }) {
  return (
    <span
      className="tc-chip"
      style={{
        display: 'inline-grid',
        placeItems: 'center',
        borderRadius: 999,
        fontWeight: 700,
        color: '#4a2a05',
        background: tone === 'L' ? 'radial-gradient(circle at 35% 30%, #fff1b8, #e9b343)' : 'radial-gradient(circle at 35% 30%, #fff1b8, #d9a03a)',
        boxShadow: 'inset 0 -1px 0 rgba(0,0,0,.25)',
      }}
    >
      {coinName(n)}
    </span>
  );
}

function Ledger({ log, inColumn = false }: { log: Weighing[]; inColumn?: boolean }) {
  // data-under-bar: the website's turn-your-phone tip steps down below the ledger (apps/web/src/tipPlace.ts). In the
  // left column (the words grown) the column carries it.
  return (
    <div className="tc-ledger" data-under-bar={inColumn ? undefined : true} style={{ ...panel, position: inColumn ? 'static' : 'absolute', pointerEvents: 'none' }}>
      <div style={{ fontSize: grownPx(11), fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: '#ffd27a' }}>
        {/* Each form whole, in one string: written `<span>Weighing </span>ledger`, VoiceOver stopped on "Weighing", then
            on "ledger" (Apple's accessibility audit, iPhone and iPad simulators). Only the form shown is read out. */}
        <span className="tc-title-long">Weighing ledger</span>
        <span className="tc-title-short">Ledger</span>
      </div>
      {Array.from({ length: MAX_WEIGHINGS }, (_, i) => {
        const w = log[i];
        return (
          <div key={i} className="tc-row" style={{ display: 'flex', alignItems: 'center', opacity: w ? 1 : fadedOpacity(0.72), fontSize: grownPx(13) }}>
            <span style={{ width: 9, height: 9, borderRadius: 99, flexShrink: 0, background: w ? '#4a3a34' : '#ffb84a', boxShadow: w ? 'none' : '0 0 8px #ffae2b' }} />
            {w ? (
              <>
                <span className="tc-chips">
                  {[...w.left].sort((a, b) => a - b).map((c) => (
                    <Chip key={c} n={c} tone="L" />
                  ))}
                </span>
                <span style={{ fontWeight: 700, fontSize: grownPx(15), color: '#ffd27a', minWidth: 14, textAlign: 'center' }}>{w.tilt === 'left' ? '>' : w.tilt === 'right' ? '<' : '='}</span>
                <span className="tc-chips">
                  {[...w.right].sort((a, b) => a - b).map((c) => (
                    <Chip key={c} n={c} tone="R" />
                  ))}
                </span>
              </>
            ) : (
              // One string, so one text node: written `Weighing {i + 1}`, React made two, and VoiceOver stopped on
              // "Weighing", then on "1" (Apple's accessibility audit, iPhone simulator).
              <span>{`Weighing ${i + 1}`}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

const btn = (tone: 'gold' | 'plain' | 'red' | 'blue', disabled = false): CSSProperties => ({
  fontFamily: 'inherit',
  fontWeight: 700,
  fontSize: grownPx(14),
  padding: '7px 13px',
  borderRadius: 999,
  border: '1px solid rgba(255,255,255,.55)',
  cursor: disabled ? 'default' : 'pointer',
  opacity: disabled ? offOpacity(0.45) : 1,
  whiteSpace: 'nowrap',
  color: tone === 'plain' ? '#fff7e0' : tone === 'gold' ? '#3b2405' : '#fff',
  background:
    tone === 'gold'
      ? 'linear-gradient(#ffe39a,#f0a93a)'
      : tone === 'red'
        ? 'linear-gradient(#ff8a5c,#e2482b)'
        : tone === 'blue'
          ? 'linear-gradient(#8fd3ff,#2f8be0)'
          : 'rgba(255,255,255,.12)',
  boxShadow: '0 3px 0 rgba(0,0,0,.3), 0 8px 16px rgba(0,0,0,.25)',
});

interface ControlsProps {
  used: number;
  left: number[];
  right: number[];
  accusing: boolean;
  picked: number | null;
  clues: boolean;
  canWeigh: boolean;
  onWeigh(): void;
  onClear(): void;
  onAccuse(): void;
  onCancel(): void;
  onVerdict(heavy: boolean): void;
  onClues(): void;
}

/**
 * Centred above the shell's bar on upright phones; a column on the right on wider screens, clear of the coins.
 * A phone held sideways is short: both panels lift up under the top bar, and the ledger slims down so that it
 * stays left of the left pan and above the shell's undo buttons. On a small one the controls stay a (narrower)
 * column on the right, which leaves the bottom middle free for the shell's hint sentence and the coins in view.
 *
 * Touch areas: Apple asks for 44 by 44 points, and the buttons are drawn 37 high ("Clues" 32). Each carries an
 * unseen pad (its ::before) that is as wide as the button and 44 high about its middle, so a touch just above
 * or below the drawing still reaches it. One above the other, the buttons therefore stand 44 points apart
 * from middle to middle or more: a gap of 8 between two of them, and 11 above the smaller "Clues" (the browser
 * rounds each pad to whole points, so one point is spare). Side by side on an upright phone, the rows are 11 apart.
 *
 * `--one-side` is how much wider the screen's border is on one side than on the other: 0 on every iPhone but the
 * folding one, where that much less room is left for the scene (ClearOfBorders). On a screen
 * as low as a phone's held sideways the ledger then gives up to 36 points of its width, so that it ends left of the left
 * pan: three coins to a line in place of four, and less space between its title's letters. Tried with 84 points; by its
 * sums the coins and the panels stay apart up to about 100.
 */
const CONTROLS_CSS = `
.tc-ledger,.tc-left,.tc-controls{--one-side:max(0px,env(safe-area-inset-right,0px) - env(safe-area-inset-left,0px),env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px))}
.tc-ledger{left:max(12px,env(safe-area-inset-left));top:max(84px,var(--bar-clear,0px));padding:10px 12px;width:min(250px,calc(100vw - 24px))}
.tc-row{gap:6px;margin-top:7px}
.tc-chips{display:flex;flex-wrap:wrap;gap:2px;max-width:92px}
.tc-chip{width:calc(20px * var(--text-grow,1));height:calc(20px * var(--text-grow,1));font-size:calc(11px * var(--text-grow,1))}
.tc-controls{position:absolute;left:0;right:0;bottom:92px;display:flex;justify-content:center;padding:0 12px}
.tc-buttons{display:flex;flex-wrap:wrap;gap:11px 8px;justify-content:center}
.tc-buttons button{position:relative}
.tc-buttons button::before{content:'';position:absolute;left:0;right:0;top:min(0px,50% - 22px);bottom:min(0px,50% - 22px)}
.tc-short{display:none}
.tc-title-short{display:none}
@media (min-width:760px){
  .tc-controls{left:auto;right:max(12px,env(safe-area-inset-right));bottom:auto;top:84px;width:220px;padding:0}
  .tc-controls>div{width:100%}
  .tc-buttons{flex-direction:column;align-items:stretch;gap:8px}
  .tc-buttons .tc-small{margin-top:3px}
}
@media (max-height:500px){
  .tc-ledger{top:max(60px,var(--bar-clear,0px));padding:8px;width:max(160px,196px - var(--one-side))}
  .tc-ledger>div:first-child{letter-spacing:calc(.14em - min(.05em,var(--one-side)))!important}
  .tc-row{gap:4px;margin-top:5px}
  .tc-chips{max-width:max(52px,70px - var(--one-side))}
  .tc-chip{width:calc(16px * var(--text-grow,1));height:calc(16px * var(--text-grow,1));font-size:calc(10px * var(--text-grow,1))}
}
@media (max-height:500px) and (min-width:760px){
  .tc-controls{top:60px}
}
@media (max-height:500px) and (max-width:759px){
  .tc-controls{left:auto;right:max(12px,env(safe-area-inset-right));bottom:auto;top:60px;width:172px;padding:0}
  .tc-long{display:none}
  .tc-short{display:inline}
  .tc-controls>div{width:100%}
  .tc-buttons{flex-direction:column;align-items:stretch;gap:8px}
  .tc-buttons .tc-small{margin-top:3px}
}`;

/**
 * The ledger in a narrow left column (part of GROWN_CSS): on an iPhone held upright the column is about 105 points
 * wide (30 % of 390 or 375, less the margin), and at the largest text neither "WEIGHING" (130 points), "Weighing"
 * (107) nor a weighing's two pans side by side fit; the column cut them at its edge. Where the column is under 160
 * points wide (an iPhone held sideways gives 188 or more, which stays as it was), so then:
 * - The title takes its short form, "Ledger", as on a phone held sideways, with less space between its letters. Each
 *   form is one whole string, and only the one shown is read out (`tc-title-long`, `tc-title-short`).
 * - A weighing's row puts its pans one above the other, the sign between them, beside the row's dot; each pan's coins
 *   wrap two to a line.
 * - The words and coins keep their grown size up to what the column holds ("Weighing", "LEDGER", two coins side by
 *   side), and are made smaller only past it: about 16 to 17 points for the rows, 34 to 36 for a coin, at the
 *   largest text on those iPhones (13 and 20 at the standard size). The sizes go by the column's own width (cqi), so
 *   the rule follows the column wherever its width comes from.
 * - The status panels above and below the ledger (the line on what to do, the coins on each pan, the key to the
 *   clues' marks) keep 6 points at their sides in place of 10, and their words are made smaller only where the
 *   longest of them, "balance" in "The balance is spent. Name the fake!" (3.6 times the text size) or "heavier," in
 *   the key (3.5), would not fit inside the panel: about 23.5 points at the largest text at 375 by 667, 25 at 390 by
 *   844, in place of 26. Before, the words were cut at the column's edge once the weighings were spent.
 * On the folding iPhone's outer screen the column is 166 points wide (`--one-side` in CONTROLS_CSS). Everything fits
 * there but two coins side by side on both pans, so only the coins are made smaller: 26 points at the largest text.
 * Only what is shown changes: each title form and each row's words stay one string, one VoiceOver stop.
 */
const NARROW_LEDGER_CSS = `
.tc-left{container-type:inline-size}
@media (max-height:500px){
  @container (min-width:160px) and (max-width:180px){
    .tc-left .tc-chip{--chip:min(calc(16px * var(--text-grow,1)),calc((100cqi - 62px) / 4));width:var(--chip);height:var(--chip);font-size:calc(var(--chip) * .62)}
  }
}
@container (max-width:159px){
  .tc-left .tc-ledger{padding:8px}
  .tc-left .tc-ledger>div:first-child{letter-spacing:.06em!important;font-size:min(calc(11px * var(--text-grow,1)),calc((100cqi - 18px) / 4.4))!important}
  .tc-left .tc-title-long{display:none}
  .tc-left .tc-title-short{display:inline}
  .tc-left .tc-row{display:grid!important;grid-template-columns:9px minmax(0,1fr);gap:2px 4px;font-size:min(calc(13px * var(--text-grow,1)),calc((100cqi - 31px) / 4.4))!important}
  .tc-left .tc-row>:not(:first-child){grid-column:2;justify-self:start}
  .tc-left .tc-chips{max-width:none}
  .tc-left .tc-chip{--chip:min(calc(20px * var(--text-grow,1)),calc((100cqi - 33px) / 2));width:var(--chip);height:var(--chip);font-size:calc(var(--chip) * .55)}
  .tc-left .tc-status{padding-left:6px!important;padding-right:6px!important}
  .tc-left .tc-pans,.tc-left .tc-message,.tc-left .tc-legend{font-size:min(calc(13px * var(--text-grow,1)),calc((100cqi - 14px) / 3.65))!important}
}`;

/**
 * Grown with the player's text size (GROWN_FROM, docs/larger-text.md), the ledger's and the controls' words are up to
 * twice their size, and the two panels as they stand left no room for the scene on a phone held sideways (on a 667 by
 * 375 iPhone they reached over both pans and under Hint). So then:
 * - The right column holds the buttons alone, one above the other, their words free to take two lines, and ends above
 *   Hint. "Weigh" drops its count ("3 left"): the ledger's empty rows show it, and its spoken name keeps it.
 * - The words on what to do and the coins on each pan go to the head of the left column, above the ledger ("Ledger" on
 *   a phone held sideways), in the short forms of a small phone. The column ends above the undo buttons and scrolls
 *   where its words don't fit (on the smallest iPhone, after the first weighing).
 * - Both columns are at most 30 % of the screen's width (less `--one-side`), so the balance and the coins between them
 *   stay in view. On a taller screen with a border on one side they give 14 points more: the folding iPhone's inner
 *   screen draws the coins larger, and the left column reached 6 points over coin 7.
 */
const GROWN_CSS = `
.tc-left,.tc-controls{--one-side-tall:min(14px,var(--one-side))}
.tc-left{position:absolute;left:max(12px,env(safe-area-inset-left));top:max(84px,var(--bar-clear,0px));width:min(calc((100vw - var(--one-side)) * .3 - 12px - var(--one-side-tall)),320px);max-height:calc(100% - max(84px,var(--bar-clear,0px)) - var(--undo-clear,170px));overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:8px;pointer-events:auto;scrollbar-width:none}
.tc-left .tc-ledger,.tc-status{flex-shrink:0;width:auto;box-sizing:border-box}
.tc-left.tc-more{-webkit-mask-image:linear-gradient(#000 calc(100% - 28px),transparent);mask-image:linear-gradient(#000 calc(100% - 28px),transparent)}
${NARROW_LEDGER_CSS}
.tc-chips{max-width:calc(70px * var(--text-grow,1))}
.tc-clues{flex-shrink:0;align-self:flex-start;min-height:44px;white-space:normal!important;background:linear-gradient(180deg,#3a262e,#1e141c)!important;border-color:rgba(255,206,120,.5)!important}
.tc-controls{left:auto;right:max(12px,env(safe-area-inset-right));bottom:auto;top:max(84px,var(--bar-clear,0px));width:min(calc((100vw - var(--one-side)) * .3 - 12px - var(--one-side-tall)),320px);padding:0;max-height:calc(100% - max(84px,var(--bar-clear,0px)) - var(--hint-clear,100px));overflow-y:auto;overscroll-behavior:contain;pointer-events:auto;scrollbar-width:none}
.tc-controls>div{width:100%;box-sizing:border-box}
.tc-buttons{flex-direction:column;align-items:stretch;gap:8px}
.tc-buttons button{white-space:normal!important;padding-top:4px!important;padding-bottom:4px!important}
.tc-buttons .tc-small{margin-top:3px}
.tc-count{display:none}
.tc-long{display:none}
.tc-short{display:inline}
@media (max-height:500px){
  .tc-left,.tc-controls{--one-side-tall:0px}
  .tc-left{top:max(60px,var(--bar-clear,0px));max-height:calc(100% - max(60px,var(--bar-clear,0px)) - var(--undo-clear,170px))}
  .tc-controls{top:max(60px,var(--bar-clear,0px));max-height:calc(100% - max(60px,var(--bar-clear,0px)) - var(--hint-clear,100px))}
  .tc-title-long{display:none}
  .tc-title-short{display:inline}
}`;

/**
 * A status line with a shorter form for the narrow column of a small phone held sideways (667 by 375). There the
 * pans line already names every coin on each pan, and the long form took two more lines, which pushed "Clues"
 * down under the shell's Hint button. Only one of the two is shown, and only that one is read out.
 */
const withShort = (long: ReactNode, short: ReactNode) => (
  <>
    <span className="tc-long">{long}</span>
    <span className="tc-short">{short}</span>
  </>
);

/**
 * What "Clues on" shows, in words: the arrow over a coin that can only be heavier (orange, up) or only lighter (blue,
 * down), drawn as the Heavier and Lighter buttons draw them, and the coins the weighings have proven real, faded.
 * Shown under the pans line once a weighing has left marks. A screen reader hears the same after each weighing
 * (rules.describeState), so the arrows are not read out.
 */
const CLUES_KEY = (
  <>
    Clues: <span aria-hidden="true" style={{ color: '#ffb08a' }}>⬆</span> can only be heavier, <span aria-hidden="true" style={{ color: '#9ad4ff' }}>⬇</span> only lighter, faded coins are real.
  </>
);

/** The same, for the narrow column of a small phone held sideways. */
const CLUES_SHORT = (
  <>
    Clues: <span aria-hidden="true" style={{ color: '#ffb08a' }}>⬆</span> only heavier, <span aria-hidden="true" style={{ color: '#9ad4ff' }}>⬇</span> only lighter, faded: real.
  </>
);

/** "1, 2, 5" in the order of the numbers, or "none". */
const panList = (coins: number[]) => (coins.length ? [...coins].sort((a, b) => a - b).map(coinName).join(', ') : 'none');

/**
 * The empty place on the table of a coin that is on a pan. It answers a tap as the coin does (left pan,
 * then right pan, then back), and a faint ring shows that it is there.
 */
function EmptySpot({ coin, onTap }: { coin: number; onTap(): void }) {
  const p = traySlot(coin);
  return (
    <group position={[p.x, TABLE_Y + 0.014, p.z]}>
      <Clickable onClick={onTap} hoverScale={1.08}>
        <mesh rotation-x={-Math.PI / 2} raycast={noHit}>
          <ringGeometry args={[COIN_R * 0.86, COIN_R, 36]} />
          <meshBasicMaterial color="#ffe6b0" transparent opacity={0.35} depthWrite={false} />
        </mesh>
        <mesh visible={false} raycast={coinPad} position-y={0.12}>
          <cylinderGeometry args={[0.4, 0.4, 0.34, 10]} />
        </mesh>
      </Clickable>
    </group>
  );
}

/** The line on what to do while no coin is on the pans and the balance is not spent. */
const IDLE = 'Tap coins to load the pans.';
/** A phone held sideways, as GROWN_CSS's own short layout has it. */
const shortScreen = () => typeof matchMedia === 'function' && matchMedia('(max-height: 500px)').matches;

/**
 * What the controls say and offer now: the coins on each pan, the line on what to do, and the buttons. With
 * `cluesApart` the "Clues" switch is left out of `buttons` and given alone (`clues`), for the left column.
 */
function controlsContent(p: ControlsProps, grown = false, cluesApart = false) {
  const left = MAX_WEIGHINGS - p.used;
  /** Grown, what "Clues on" shows goes below the ledger, apart from the line on what to do. */
  let legend: ReactNode = null;
  const nL = p.left.length;
  const nR = p.right.length;
  let pans: string | null = null;
  let message: ReactNode;
  let buttons: ReactNode;
  let clues: ReactNode = null;
  if (p.accusing) {
    message = p.picked == null ? 'Tap the coin you think is fake.' : `Coin ${coinName(p.picked)} is the fake, and it is…`;
    buttons = (
      <>
        {p.picked != null && (
          <>
            <button style={btn('red')} onClick={() => p.onVerdict(true)}><span aria-hidden="true">⬆</span> Heavier</button>
            <button style={btn('blue')} onClick={() => p.onVerdict(false)}><span aria-hidden="true">⬇</span> Lighter</button>
          </>
        )}
        <button style={btn('plain')} onClick={p.onCancel}>Back</button>
      </>
    );
  } else {
    message =
      left === 0
        ? 'The balance is spent. Name the fake!'
        : nL + nR === 0
          ? p.clues && p.used > 0 && !grown
            ? // The marks the weighings leave on the coins, said where "Clues on" is, once there are marks to see.
              withShort(<>Tap coins to load the pans. {CLUES_KEY}</>, CLUES_SHORT)
            : IDLE
          : nL !== nR
            ? withShort(`${nL} against ${nR}: the pans need the same number.`, 'Make the pans even.')
            : withShort(`${nL} against ${nR}: ready to weigh.`, 'Ready to weigh.');
    // Which coins lie on each pan: on the pans they lie flat in a pile, and their numbers can't be read there.
    if (left > 0 && nL + nR > 0) pans = `Left: ${panList(p.left)} · Right: ${panList(p.right)}`;
    if (grown && p.clues && p.used > 0) legend = CLUES_SHORT;
    clues = (
      <button className={cluesApart ? 'tc-small tc-clues' : 'tc-small'} style={{ ...btn('plain'), fontSize: grownPx(12), padding: '6px 10px' }} onClick={p.onClues} title="Show what the weighings prove about each coin">
        Clues {p.clues ? 'on' : 'off'}
      </button>
    );
    buttons = (
      <>
        {nL + nR > 0 && (
          <button style={btn('plain')} onClick={p.onClear}>Clear</button>
        )}
        {left > 0 && (
          // Its name keeps the weighings left also where the words are grown and the count is not shown (the ledger's
          // empty rows show it there).
          <button style={btn('gold', !p.canWeigh)} onClick={p.onWeigh} disabled={!p.canWeigh} aria-label={`Weigh (${left} left)`}>
            <span aria-hidden="true">⚖</span> Weigh <span className="tc-count" style={{ opacity: fadedOpacity(0.7), fontSize: grownPx(12) }}>({left} left)</span>
          </button>
        )}
        <button style={btn(left === 0 ? 'gold' : 'plain')} onClick={p.onAccuse}><span aria-hidden="true">🔍</span> Name the fake</button>
        {!cluesApart && clues}
      </>
    );
  }
  return { pans, message, buttons, legend, clues };
}

/** The coins on each pan and the line on what to do. */
function StatusWords({ pans, message }: { pans: string | null; message: ReactNode }) {
  return (
    <>
      {pans && (
        <div className="tc-pans" style={{ textAlign: 'center', fontSize: grownPx(13), fontWeight: 700, marginBottom: 2, color: '#fff3d6' }}>
          {pans}
        </div>
      )}
      <div className="tc-message" style={{ textAlign: 'center', fontSize: grownPx(13), marginBottom: 6, color: '#ffe6b0' }}>{message}</div>
    </>
  );
}

/**
 * The controls' panel. Grown to the accessibility text sizes (`grown`), it holds the buttons alone, and the words go to
 * the left column, above the ledger (`Status`): see GROWN_CSS.
 */
function Controls(p: ControlsProps & { grown: boolean }) {
  const { pans, message, buttons } = controlsContent(p, false, p.grown);
  return (
    <>
      {p.grown && <style>{NARROW_CONTROLS_CSS}</style>}
      <div className="tc-controls">
        <div style={{ ...panel, padding: '8px 10px', maxWidth: 560 }}>
          {!p.grown && <StatusWords pans={pans} message={message} />}
          <div className="tc-buttons">{buttons}</div>
        </div>
      </div>
    </>
  );
}

/**
 * The right column where the words are grown is at most 30 % of the screen's width: on the website on an iPhone held
 * upright, about 105 points at 390 by 844 and 100 at 375 by 667. There, at the largest text size, "Weigh" (28 points)
 * ran past the column's edge, and so did "Heavier" and "Lighter" once a coin was picked: a single word can't wrap, and
 * the panel's and the buttons' own padding left about 55 points for it. So where the column is under 160 points wide:
 * - the panel and the buttons keep 4 points of padding each, which leaves the words about 80 points;
 * - the buttons' words take the player's size, or the most at which the longest word ("Heavier", 3.54 times its size in
 *   Fredoka bold) fits that room with a few points to spare, whichever is smaller: about 22 points at 375 wide, 23 at
 *   390, still more than one and a half times the standard 14;
 * - each button is at least 44 points tall, its own touch area, as the drawn buttons there are shorter than before.
 * Held sideways (188 points and wider at 667 by 375) and at the standard text size nothing changes.
 */
const NARROW_CONTROLS_CSS = `
.tc-controls{container-type:inline-size}
@container (max-width:159px){
  .tc-controls>div{padding:4px!important}
  .tc-buttons button{font-size:min(calc(14px * var(--text-grow,1)),calc((100cqi - 20px) / 3.7))!important;padding:4px!important;min-height:44px}
}`;

/** The controls' words, in a panel of their own at the head of the left column, where the words are grown. */
function Status(p: ControlsProps) {
  const { pans, message } = controlsContent(p, true);
  // With no coin on the pans and nothing else to say, the line repeats the rules ("Tap coins to load the pans"): on a
  // phone held sideways the ledger takes its place, in view without scrolling.
  if (!pans && message === IDLE && !p.accusing && shortScreen()) return null;
  return (
    <div className="tc-status" style={{ ...panel, padding: '8px 10px' }}>
      <StatusWords pans={pans} message={message} />
    </div>
  );
}

/**
 * The "Clues" switch, at the head of the left column where the words are grown. In the right column, under the other
 * buttons, it ended below Hint on a phone held sideways (from the first accessibility size at 667 by 375, and at the
 * largest at 852 by 393, with a coin on a pan): the column scrolled, and a touch meant for it met the scene or Hint.
 * Here it heads the left column, above the ledger and the key to the marks that it shows, at least 44 points tall (a
 * pad drawn past it would be cut off by the scrolling column).
 */
function CluesToggle(p: ControlsProps) {
  return <>{controlsContent(p, true, true).clues}</>;
}

/** What "Clues on" shows, below the ledger, where the words are grown. */
function Legend(p: ControlsProps) {
  const { legend } = controlsContent(p, true);
  if (!legend) return null;
  return (
    <div className="tc-status tc-legend" style={{ ...panel, padding: '8px 10px', textAlign: 'center', fontSize: grownPx(13), color: '#ffe6b0' }}>
      {legend}
    </div>
  );
}

/**
 * The left column, where the words are grown: the line on what to do, the ledger, and what "Clues on" shows. Where they
 * don't all fit (the smallest iPhone held sideways) it scrolls, and its lower edge fades while there is more below.
 */
function LeftColumn({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const mark = () => el.classList.toggle('tc-more', el.scrollHeight - el.scrollTop - el.clientHeight > 1);
    mark();
    const watch = new ResizeObserver(mark);
    watch.observe(el);
    for (const c of el.children) watch.observe(c);
    el.addEventListener('scroll', mark, { passive: true });
    const again = new MutationObserver(() => {
      for (const c of el.children) watch.observe(c);
      mark();
    });
    again.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      again.disconnect();
      el.removeEventListener('scroll', mark);
    };
  }, []);
  return (
    <div ref={box} className="tc-left" data-under-bar>
      {children}
    </div>
  );
}
