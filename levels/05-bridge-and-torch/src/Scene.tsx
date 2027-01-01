import type { SceneProps } from '@riddle/engine';
import { Burst, Clickable, COMPACT_FROM, easeInOut, fadedOpacity, grownPx, sfx, textGrowth, TAP_PAD_DEPTH, tapPadRaycast, tapBackdropRaycast, useChangedAt, useHeldTap, useTextGrowth, type Vec3 } from '@riddle/fx';
import { Bubble, GO_BUTTON_MAIN, GO_BUTTON_WORDS, goButtonMore, HintRing, HUD_PANEL, pinGoButtonBottom, RefusalMark, hudReader, hintToastBox, TOP_BAR_GAP, topBarReader, useRefusal, type Mood } from '@riddle/props';
import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RopeBridge } from './Bridge';
import { Chasm } from './Chasm';
import { ExplorerBody, torchGrip, type Motion } from './Explorers';
import { BRIDGE_HALF, bridgehead, deckY, dipAt, groundY, sconce, sign, slot, TORCH_REST_Y } from './layout';
import { Blackout, DarkEyes } from './LightsOut';
import { Torch, type Flame } from './Torch';
import { LABEL_WRAP, LabelStem, useLabelSpread, type LabelObstacle } from './useLabelSpread';
import { crossingMinutes, EXPLORERS, MINUTES, NAMES, TORCH_MINUTES, torchTimeSpoken, type Explorer, type Move, type Side, type State } from './rules';

/** Invisible tap padding (see tapPadRaycast in @riddle/fx): a tap goes to what is drawn first, to padding only where nothing tappable is drawn. */
const walkerPad = tapPadRaycast();
/** The bridge is a backdrop for taps (see tapBackdropRaycast in @riddle/fx): a tap beside an explorer on it still picks them, not the bridge. */
const bridgeHits = tapBackdropRaycast();
const bridgePad = tapPadRaycast({ rank: 1 });

/** Walk to the bridge, cross it, step off to a waiting spot. */
const PREP_MS = 450;
const STEP_MS = 450;
/** Slower explorers take visibly longer on the bridge. */
const walkMs = (minutes: number) => 800 + minutes * 170;
/** How long one crossing is drawn: from the first step towards the bridge until the walkers have stepped off it. */
export const crossingMs = (move: Move) => PREP_MS + walkMs(crossingMinutes(move)) + STEP_MS;
/** The longest crossing, Grandpa Mo's. */
export const MOVE_MS = PREP_MS + walkMs(10) + STEP_MS;

const FONT = 'Fredoka, system-ui, sans-serif';
/**
 * The explorers' words in the dark go once a card is up: left there, they stuck out round the "Oh no!" card's edges
 * ("Who blew it out?!" half under it). Tied to the card itself, not to a timer, so a slow page can't leave them up
 * under it or take them away before they were seen. The dark and the frightened eyes stay behind the card.
 */
const DARK_WORDS_CSS = 'body:has([role="dialog"]) div:has(> [data-speech] [data-dark-words]){visibility:hidden}';
/** The name labels' stacking on the page: drei's <Html> gives each a z-index from 0 to this by its distance. */
const NAME_Z = 4;
/** The torch clock lies above every name label, so none is ever drawn over its minutes. */
const CLOCK_Z = NAME_Z + 1;
/** How far down the torch clock hangs, in pixels, unless the top bar reaches lower. */
const CLOCK_TOP = 92;

/** Head height of each explorer, for the eyes that glow in the dark. */
const EYE_HEIGHT: Record<Explorer, number> = { pip: 0.75, juno: 0.86, bram: 0.97, mo: 0.84 };
/** A figure's touchable body around its eyes, for keeping name labels' touch areas off it: head over the eyes, half a body across. */
const HEAD_TOP = 0.12;
const FIGURE_HALF = 0.22;
/**
 * Where each speech bubble would sit over its explorer's eyes when the torch dies. The heights differ, but a fixed
 * height can't keep the words apart at every screen size: the bubbles also step aside for each other on the
 * screen (`talk` in the Scene), as the name labels do.
 */
const BUBBLE_LIFT: Record<Explorer, number> = { pip: 0.45, juno: 0.75, bram: 1.0, mo: 0.55 };
/** What each explorer squeaks when the torch dies. */
const DARK_LINES: Record<Explorer, string> = { pip: 'Eek!', juno: 'Who blew it out?!', bram: 'My glasses! Oh wait…', mo: 'Is it bedtime?' };
/** Clear space kept between two speech bubbles, and between a bubble and the torch clock or the top bar's panels and buttons. */
const SPEECH_GAP = 6;
/**
 * What the speech bubbles keep off besides each other and the torch clock: the top bar's panels, and every button
 * of the bars, the bottom controls (Undo, Redo, Restart, Hint) with the glass panel they sit on included. A card's
 * own buttons (the loss card, which comes up later over the dark) are not stepped around.
 */
const SPEECH_AVOID = `${HUD_PANEL}, button`;
/** A card over the scene: what is inside it is not stepped around. */
const CARD = '[role="dialog"]';
/** The glass panel a bar's buttons sit on, kept clear as a whole. */
const BAR_PANEL = '.glass';

/** One crossing being animated. */
interface Crossing {
  start: number;
  walkers: Explorer[];
  from: Side;
  to: Side;
  t0: number;
  minutes: number;
  walk: number;
  /** Fraction of the bridge walked when the torch dies, if it does. */
  outAt: number | null;
  fromPos: Partial<Record<Explorer, THREE.Vector3>>;
  torchFrom: THREE.Vector3;
  played: { arrive: boolean; out: boolean };
}

interface Hop {
  from: THREE.Vector3;
  to: THREE.Vector3;
  start: number;
  dur: number;
}

const v = (p: Vec3) => new THREE.Vector3(...p);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** Height of someone standing at (x, z), on the bridge or on the ground. */
const standY = (x: number, z: number) => (Math.abs(x) < BRIDGE_HALF ? deckY(x) - dipAt(x, x) : groundY(x, z));
/** The torch bearer (the faster walker) takes the lane nearer the camera, so the flame stays in view. */
const laneOf = (walkers: Explorer[], e: Explorer) => (walkers.length === 1 ? 0 : walkers.indexOf(e) === 0 ? 1 : -1);

interface ScreenBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Each standing figure's box on the screen: from the feet to just over the head, a body's width across. */
function figureBoxes(groups: Partial<Record<Explorer, THREE.Group>>, camera: THREE.Camera, c: DOMRect, point: THREE.Vector3) {
  const toScreen = (g: THREE.Group, x: number, y: number) => {
    point.set(x, y, 0);
    g.localToWorld(point).project(camera);
    return [c.left + ((point.x + 1) / 2) * c.width, c.top + ((1 - point.y) / 2) * c.height];
  };
  const out: Partial<Record<Explorer, ScreenBox>> = {};
  for (const k of EXPLORERS) {
    const g = groups[k];
    if (!g || !g.visible) continue;
    const pts = [toScreen(g, -FIGURE_HALF, 0), toScreen(g, FIGURE_HALF, 0), toScreen(g, -FIGURE_HALF, EYE_HEIGHT[k] + HEAD_TOP), toScreen(g, FIGURE_HALF, EYE_HEIGHT[k] + HEAD_TOP)];
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    out[k] = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }
  return out;
}

export function Scene({ state, previous, lastMove, status, play, busy, hint, resetCount, moveCount, movedAt: sessionMovedAt }: SceneProps<State, Move>) {
  /** Explorers picked for the next crossing (UI only, not a move yet). */
  const [picked, setPicked] = useState<Explorer[]>([]);
  const [burst, setBurst] = useState(0);
  // The run (moves and restarts) in which the torch died. The dark, and the explorers' words in it, belong to that
  // run alone: they end in the very drawing in which an Undo or a Restart takes its move away, not one drawing later
  // when the effect below has caught up. Left up for that drawing, the words were drawn where the camera, gliding
  // home, had already carried them, and met ("My glasses! Oh wait…" on "Is it bedtime?" after a Restart from the dark).
  const run = `${moveCount}|${resetCount}`;
  // When this move was made, read in the drawing that brought it: the crossing counts from then, as the game's lock does
  // (moveMsFor in index.ts lifts it as the walkers step off the bridge). Counted from the effect below, one slow frame
  // between that drawing and the effect (a phone can hold one for half a second) put the whole crossing that much later,
  // and the walkers were still on the bridge when the game took taps again. And counted from when the session made the
  // move (SceneProps.movedAt), not from that drawing: the 3D scene is drawn in a task of its own after the move is made,
  // and one slow task before that drawing (a held tap released by a timer, or a slow page) put the crossing that much
  // later all the same.
  const movedAt = useChangedAt(run, sessionMovedAt);
  const [darkIn, setDarkIn] = useState<string | null>(null);
  const dark = darkIn === run;
  const over = status.kind !== 'playing';
  const won = status.kind === 'won';

  const groups = useRef<Partial<Record<Explorer, THREE.Group>>>({});
  const motions = useMemo(() => Object.fromEntries(EXPLORERS.map((e) => [e, { speed: 0, carrying: false }])) as Record<Explorer, Motion>, []);
  const hops = useRef<Partial<Record<Explorer, Hop>>>({});
  const cross = useRef<Crossing | null>(null);
  const torch = useRef<THREE.Group>(null);
  const flame = useMemo<Flame>(() => ({ fuel: 1, outAt: null }), []);
  const onBridge = useRef<number[]>([]);
  const clockText = useRef<HTMLSpanElement>(null);
  const clockBar = useRef<HTMLDivElement>(null);
  const clockPanel = useRef<HTMLDivElement>(null);
  // The clock hangs from 92 pixels down, or lower where the top bar has grown lower (the largest text size on an
  // iPad, where the move counter reached 3 points over it): it keeps TOP_BAR_GAP under the bar.
  const canvasEl = useThree((st) => st.gl.domElement);
  const clockPlace = useMemo(() => {
    const barBottom = topBarReader(canvasEl);
    return (_el: THREE.Object3D, _cam: THREE.Camera, size: { width: number; height: number }) => [size.width / 2, Math.max(CLOCK_TOP, barBottom() + TOP_BAR_GAP)];
  }, [canvasEl]);
  const lastCount = useRef(moveCount);
  // The sound that follows the torch's splash when it burns out. An undo, a restart or leaving the level cancels it.
  const fizzle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(fizzle.current), []);
  // The name labels step aside for each other when explorers stand close together, and stand clear of the other
  // explorers' figures: a label drawn over a figure would take the touches meant for that explorer. They also keep
  // off the torch clock: mid-bridge, the walkers' labels would otherwise pass over the minutes the player watches.
  const getState = useThree((st) => st.get);
  const figurePoint = useMemo(() => new THREE.Vector3(), []);
  const hud = useMemo(() => hudReader(canvasEl), [canvasEl]);
  const compactClock = useTextGrowth() > COMPACT_FROM;
  const crossButtonEl = useRef<HTMLButtonElement>(null);
  const spread = useLabelSpread(() => {
    const { camera, gl } = getState();
    const boxes = figureBoxes(groups.current, camera, gl.domElement.getBoundingClientRect(), figurePoint);
    const out: LabelObstacle[] = Object.entries(boxes).map(([id, f]) => ({ id, box: { x: f.left, y: f.top, w: f.right - f.left, h: f.bottom - f.top } }));
    const clock = clockPanel.current?.getBoundingClientRect();
    if (clock && clock.width > 0) out.push({ box: { x: clock.left, y: clock.top, w: clock.width, h: clock.height } });
    // And off the shell's bars and buttons, and the Cross button: grown with the player's text size, the labels of
    // the four on a bank reached under the undo buttons on a small iPhone held sideways.
    // Those take touches: where a label finds no room clear of everything, it keeps off them before the figures.
    // At the standard size nothing reaches them, and the labels are placed as before.
    for (const box of textGrowth() > 1 ? hud() : []) out.push({ box, hard: true });
    const toast = hintToastBox();
    if (toast) out.push({ box: toast, hard: true });
    const go = textGrowth() > 1 ? crossButtonEl.current?.getBoundingClientRect() : undefined;
    if (go && go.width > 0) out.push({ box: { x: go.left, y: go.top, w: go.width, h: go.height }, hard: true });
    return out;
  });
  // When the torch dies every explorer says something. Each bubble sits over its explorer's eyes, but where they
  // stand close (a pair on the bridge side by side, a group on a bank) the bubbles would lie over each other: on an
  // iPad the walker's "Pfft… uh-oh!" sat on Grandpa Mo's "Is it bedtime?". They step aside for each other as the
  // name labels do, and keep off the torch clock and the bars' panels and buttons, which the stepping could otherwise reach.
  const talk = useLabelSpread(() => {
    if (!dark || !clockPanel.current) return [];
    const clock = clockPanel.current.getBoundingClientRect();
    const out: LabelObstacle[] = [{ box: { x: clock.left, y: clock.top, w: clock.width, h: clock.height } }];
    const seen = new Set<Element>();
    for (const found of document.querySelectorAll<HTMLElement>(SPEECH_AVOID)) {
      if (found.closest(CARD)) continue;
      const el = (found.tagName === 'BUTTON' && found.parentElement?.closest<HTMLElement>(BAR_PANEL)) || found;
      if (seen.has(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      // Not a screen reader's list, drawn at a pixel's size. The bars are kept clear also while the loss card hides
      // them: else the bubbles would hop into their place as the card comes.
      if (r.width < 8 || r.height < 8) continue;
      out.push({ box: { x: r.left, y: r.top, w: r.width, h: r.height } });
    }
    return out;
  }, SPEECH_GAP, SPEECH_GAP);
  // drei's <Html> can come up empty if it mounts before the canvas has wired up its events,
  // so the 3D labels wait one frame.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // Start a crossing when a move is made; otherwise (undo, restart) everyone hops back into place.
  useEffect(() => {
    const forward = moveCount > lastCount.current;
    lastCount.current = moveCount;
    setPicked([]);
    setDarkIn(null);
    flame.outAt = null;
    cross.current = null;
    // The torch's last fizzle, if it is still to come, belongs to the crossing that just ended.
    clearTimeout(fizzle.current);
    if (!forward || !lastMove || !previous) return;
    const minutes = crossingMinutes(lastMove);
    const walk = walkMs(minutes);
    const outAt = state.time > TORCH_MINUTES ? (TORCH_MINUTES - previous.time) / minutes : null;
    const fromPos: Crossing['fromPos'] = {};
    for (const w of lastMove.walkers) fromPos[w] = groups.current[w]?.position.clone() ?? v(slot(w, previous[w]));
    cross.current = {
      start: movedAt,
      walkers: lastMove.walkers,
      from: previous.torch,
      to: state.torch,
      t0: previous.time,
      minutes,
      walk,
      outAt,
      fromPos,
      torchFrom: torch.current?.position.clone() ?? v(sconce(previous.torch)),
      played: { arrive: false, out: false },
    };
    sfx.row();
    if (outAt != null) {
      const t = setTimeout(() => setDarkIn(run), Math.max(0, PREP_MS + outAt * walk - (performance.now() - movedAt)));
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveCount, resetCount]);

  useEffect(() => {
    if (!won) return;
    const t = setTimeout(() => setBurst((b) => b + 1), MOVE_MS - 200);
    return () => clearTimeout(t);
  }, [won]);

  const rest = (e: Explorer): Vec3 => {
    const i = picked.indexOf(e);
    if (i >= 0) return bridgehead(state.torch, laneOf(picked, e));
    return slot(e, state[e]);
  };

  /** Position of a walker during a crossing, or null once they've finished it. */
  const walkerPos = (c: Crossing, e: Explorer, now: number): THREE.Vector3 | null => {
    const el = now - c.start;
    const lane = laneOf(c.walkers, e);
    const a = v(bridgehead(c.from, lane));
    const b = v(bridgehead(c.to, lane));
    if (el < PREP_MS) {
      const t = easeInOut(clamp01(el / PREP_MS));
      const p = c.fromPos[e]!.clone().lerp(a, t);
      p.y = lerp(c.fromPos[e]!.y, a.y, t) + Math.sin(Math.PI * t) * 0.12;
      return p;
    }
    let u = clamp01((el - PREP_MS) / c.walk);
    if (c.outAt != null) u = Math.min(u, c.outAt);
    if (el < PREP_MS + c.walk || c.outAt != null) {
      const ue = 0.8 * u + 0.2 * easeInOut(u);
      const x = lerp(a.x, b.x, ue);
      const z = a.z;
      return new THREE.Vector3(x, standY(x, z), z);
    }
    const t = clamp01((el - PREP_MS - c.walk) / STEP_MS);
    if (t >= 1) return null;
    const end = v(slot(e, c.to));
    const te = easeInOut(t);
    const p = b.clone().lerp(end, te);
    p.y += Math.sin(Math.PI * te) * 0.3;
    return p;
  };

  const prevPos = useMemo(() => Object.fromEntries(EXPLORERS.map((e) => [e, new THREE.Vector3()])) as Record<Explorer, THREE.Vector3>, []);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, dtRaw) => {
    const now = performance.now();
    const dt = Math.max(dtRaw, 1e-3);
    const c = cross.current;
    const bridgeXs: number[] = [];

    for (const e of EXPLORERS) {
      const g = groups.current[e];
      if (!g) continue;
      const target = v(rest(e));
      let pos: THREE.Vector3 | null = null;
      if (c && c.walkers.includes(e)) {
        pos = walkerPos(c, e, now);
        // Where the walk ends. The game takes taps again as the walkers step off the bridge (moveMsFor in index.ts),
        // and on a slow page the drawing can be a frame or two behind: a walker picked in that moment hops on from
        // there to the bridgehead, as any picked explorer does, instead of jumping.
        if (pos) {
          const end = v(slot(e, c.to));
          hops.current[e] = { from: end, to: end.clone(), start: 0, dur: 1 };
        }
      }
      if (!pos) {
        let h = hops.current[e];
        if (!h) {
          h = hops.current[e] = { from: target.clone(), to: target.clone(), start: 0, dur: 1 };
          g.position.copy(target);
          prevPos[e].copy(target);
        }
        if (h.to.distanceTo(target) > 0.01) {
          const dist = g.position.distanceTo(target);
          hops.current[e] = h = { from: g.position.clone(), to: target, start: now, dur: Math.min(900, 280 + dist * 110) };
        }
        const t = easeInOut(clamp01((now - h.start) / h.dur));
        pos = h.from.clone().lerp(h.to, t);
        pos.y += Math.sin(Math.PI * t) * Math.min(0.5, 0.15 + h.from.distanceTo(h.to) * 0.08);
      }
      g.position.copy(pos);
      if (Math.abs(pos.x) < BRIDGE_HALF) bridgeXs.push(pos.x);

      // Speed drives the walk cycle; direction of travel drives facing.
      tmp.subVectors(pos, prevPos[e]);
      tmp.y = 0;
      const speed = tmp.length() / dt;
      motions[e].speed += (speed - motions[e].speed) * Math.min(1, dt * 12);
      prevPos[e].copy(pos);
      const side = state[e];
      let yaw = won && !busy ? 0 : picked.includes(e) ? (side === 'L' ? Math.PI / 2 : -Math.PI / 2) : side === 'L' ? Math.PI / 2 - 0.55 : -Math.PI / 2 + 0.55;
      if (speed > 0.4) yaw = Math.atan2(tmp.x, tmp.z);
      if (c && c.outAt != null && c.walkers.includes(e) && now - c.start > PREP_MS) yaw = Math.atan2(sign(c.to), 0);
      let d = yaw - g.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      g.rotation.y += d * Math.min(1, dt * 9);
    }
    onBridge.current = bridgeXs;

    // ---- Torch: picked up, carried over, put back in its stand ----
    const tg = torch.current;
    let minutes = state.time;
    for (const e of EXPLORERS) motions[e].carrying = false;
    if (c) {
      const el = now - c.start;
      const u = clamp01((el - PREP_MS) / c.walk);
      minutes = c.t0 + c.minutes * (c.outAt != null ? Math.min(u, c.outAt) : u);
      if (c.outAt != null && u >= c.outAt && flame.outAt == null) {
        flame.outAt = now;
        if (!c.played.out) {
          c.played.out = true;
          sfx.splash();
          fizzle.current = setTimeout(() => sfx.deselect(), 350);
        }
      }
      if (!c.played.arrive && c.outAt == null && el > PREP_MS + c.walk) {
        c.played.arrive = true;
        sfx.hop();
      }
      const carrier = c.walkers[0];
      const cg = groups.current[carrier];
      if (tg && cg) {
        const [gx, gy, gz] = torchGrip(carrier);
        const yaw = cg.rotation.y;
        const hand = new THREE.Vector3(gx * Math.cos(yaw) + gz * Math.sin(yaw), gy, -gx * Math.sin(yaw) + gz * Math.cos(yaw)).add(cg.position);
        const restAt = v(sconce(c.to));
        restAt.y = groundY(restAt.x, restAt.z) + TORCH_REST_Y;
        if (el < PREP_MS) tg.position.copy(c.torchFrom).lerp(hand, easeInOut(clamp01(el / PREP_MS)));
        else if (el < PREP_MS + c.walk || c.outAt != null) tg.position.copy(hand);
        else tg.position.copy(hand).lerp(restAt, easeInOut(clamp01((el - PREP_MS - c.walk) / STEP_MS)));
        motions[carrier].carrying = el > PREP_MS * 0.5 && (el < PREP_MS + c.walk + STEP_MS * 0.5 || c.outAt != null);
      }
    } else if (tg) {
      const restAt = v(sconce(state.torch));
      restAt.y = groundY(restAt.x, restAt.z) + TORCH_REST_Y;
      if (tg.position.lengthSq() === 0) tg.position.copy(restAt);
      tg.position.lerp(restAt, Math.min(1, dt * 8));
    }
    if (tg) tg.rotation.z = Math.sin(now * 0.004) * 0.05;
    flame.fuel = clamp01(1 - minutes / TORCH_MINUTES);

    // ---- Torch clock ----
    const shown = Math.min(minutes, TORCH_MINUTES);
    const whole = Math.floor(shown + 1e-6);
    if (clockText.current) clockText.current.textContent = String(whole);
    // The panel's spoken name keeps step with the number it shows.
    const spoken = torchTimeSpoken(whole);
    if (clockPanel.current && clockPanel.current.getAttribute('aria-label') !== spoken) clockPanel.current.setAttribute('aria-label', spoken);
    if (clockBar.current) {
      const left = 1 - shown / TORCH_MINUTES;
      clockBar.current.style.width = `${left * 100}%`;
      clockBar.current.style.background = left < 0.2 ? 'linear-gradient(90deg,#ef476f,#ff8a5c)' : 'linear-gradient(90deg,#ff8a2a,#ffd166)';
    }
  });

  // ---- Input ----
  const lastToggle = useRef<Partial<Record<Explorer, number>>>({});
  const nope = useRefusal();
  const above = (e: Explorer, say: string) => {
    const p = slot(e, state[e]);
    nope.refuse([p[0], p[1] + EYE_HEIGHT[e] + 0.75, p[2]], say);
  };
  const toggle = (e: Explorer) => {
    if (busy || over) return;
    if (state[e] !== state.torch) {
      sfx.denied();
      above(e, 'The torch is on the other side');
      return;
    }
    // Ignore a second tap on the same explorer right after the first, so a double tap doesn't pick
    // them and then send them straight back.
    const now = performance.now();
    if (now - (lastToggle.current[e] ?? -1e9) < 450) return;
    if (picked.includes(e)) {
      lastToggle.current[e] = now;
      sfx.deselect();
      setPicked(picked.filter((p) => p !== e));
    } else if (picked.length >= 2) {
      // The bridge only holds two: refuse instead of quietly sending the first one back.
      sfx.denied();
      above(e, 'Only two fit on the bridge');
    } else {
      lastToggle.current[e] = now;
      sfx.select();
      const next = [...picked, e];
      setPicked(EXPLORERS.filter((x) => next.includes(x)));
    }
  };
  // A tap on a name label picks that explorer, the same as a tap on the body: the label is what people aim at,
  // and from the phone's camera Bram stands behind Juno. Each label takes touches over 44 points high; where two
  // labels' touch areas meet, the label nearest the finger takes the tap, and no touch area covers another label.
  const labelEls = useRef<Partial<Record<Explorer, HTMLElement>>>({});
  // Where a finger last came down on each label: its pointer's number, whom it is meant for, and when. Each label
  // keeps its own, so a quick tap on one label can't take the place of another label's touch whose click is late.
  const downAt = useRef<Partial<Record<Explorer, { id: number; who: Explorer; t: number }>>>({});
  // The pointers of touches that the browser moved onto a label from the scene beside it (see `sceneAt`): the scene
  // has had each, so its click, which the browser moves to the label too, is let be, however late. Known by the
  // touch's own number, which the click carries (Chromium, and iOS 18.2 on); a click with no number is never one.
  const movedIds = useRef(new Set<number>());
  // The labels take touches for as long as the level is played, also while a crossing is drawn, as the explorers'
  // figures do (Clickable): who was tapped is told as the finger comes down, by what is drawn under it then (a label
  // that walks on before the finger lifts can't hand the tap to the label beside it), and the tap is
  // held and acted on when the crossing is over (heldTaps.tsx). Up to the first update after launch the labels let
  // every touch through to the scene while the game was busy, and each label is its own little page root, switched
  // back on in its own turn after the lock: a tap on a label that already stood still, before its walk's lock was
  // over or in the moment after, reached the scene behind it and picked nobody.
  const heldToggle = useHeldTap(toggle, busy || over);
  /** The explorer a touch on `e`'s label at (x, y) is meant for. */
  const labelPick = (e: Explorer, x: number, y: number): Explorer => {
    let best = e;
    let bestD = Infinity;
    for (const k of EXPLORERS) {
      const el = labelEls.current[k];
      if (!el || !el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    // Off every label's drawing, a touch on an explorer's drawn figure picks that explorer. The touch areas are cut
    // back off the figures, but a browser may still hand a touch beside a label to that label.
    if (bestD > 0) best = figureAt(x, y) ?? best;
    return best;
  };
  /** The explorer whose drawn figure (not its invisible tap padding) is nearest under the screen point, if any. */
  const getThree = useThree((s) => s.get);
  /**
   * For a touch at (x, y) that came to a label: the scene's canvas, if the touch is the scene's, or null if it is the
   * label's. The browser can move a touch that lands on the scene beside a label onto that label ("touch adjustment":
   * Chromium moves the press too, not only the click), and the label then picked its owner on open ground (small
   * iPhone held sideways, 8 such touches in 8). Where the finger is on no label's drawing and on no label's touch area,
   * the scene is under it, and the scene takes the touch as if the label weren't there. Level 11's labels do the same.
   */
  const sceneAt = (x: number, y: number): HTMLElement | null => {
    // On a label's drawing the finger aims at that label: `labelPick` sorts out which.
    for (const k of EXPLORERS) {
      const el = labelEls.current[k];
      if (!el || !el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return null;
    }
    // On a label's touch area (its unseen pad, as cut back each frame), the page's own hit test finds that label's
    // button. Only where it finds the canvas is the touch the scene's.
    const canvas = getThree().gl.domElement;
    return document.elementFromPoint(x, y) === canvas ? canvas : null;
  };
  const figureRay = useMemo(() => new THREE.Raycaster(), []);
  const figureAt = (x: number, y: number): Explorer | undefined => {
    const { camera, gl } = getThree();
    const c = gl.domElement.getBoundingClientRect();
    figureRay.setFromCamera(new THREE.Vector2(((x - c.left) / c.width) * 2 - 1, -((y - c.top) / c.height) * 2 + 1), camera);
    let found: Explorer | undefined;
    let near = TAP_PAD_DEPTH;
    for (const k of EXPLORERS) {
      const g = groups.current[k];
      if (!g || !g.visible) continue;
      for (const hit of figureRay.intersectObject(g, true)) {
        if (hit.distance < near) {
          near = hit.distance;
          found = k;
        }
      }
    }
    return found;
  };
  // Where labels stand close, a label's touch area is cut back so it never covers another label's drawing:
  // a touch on a label's own drawing always reaches that label. Nor does it cover an explorer's figure, its
  // own included (on a small phone a 44-point pad reaches down over Pip's head): a touch on a figure always
  // reaches the scene.
  const padEls = useRef<Partial<Record<Explorer, HTMLElement>>>({});
  useFrame(({ camera, gl }) => {
    const c = gl.domElement.getBoundingClientRect();
    const figures = Object.values(figureBoxes(groups.current, camera, c, figurePoint));
    for (const e of EXPLORERS) {
      const pad = padEls.current[e];
      const own = labelEls.current[e];
      if (!pad || !own || !pad.isConnected) continue;
      const p = pad.getBoundingClientRect();
      const r = own.getBoundingClientRect();
      // How far each side may be cut: never into the label's own drawing.
      const room = { top: Math.max(0, r.top - p.top), bottom: Math.max(0, p.bottom - r.bottom), left: Math.max(0, r.left - p.left), right: Math.max(0, p.right - r.right) };
      const cut = { top: 0, bottom: 0, left: 0, right: 0 };
      // A figure is often partly behind the label itself: the pad gives up all it can on the figure's side.
      for (const o of figures) {
        if (o.right <= p.left || o.left >= p.right || o.bottom <= p.top || o.top >= p.bottom) continue;
        if (o.top + o.bottom < r.top + r.bottom) cut.top = Math.max(cut.top, Math.min(room.top, o.bottom - p.top + 1));
        else cut.bottom = Math.max(cut.bottom, Math.min(room.bottom, p.bottom - o.top + 1));
      }
      for (const k of EXPLORERS) {
        const other = k === e ? undefined : labelEls.current[k];
        if (!other || !other.isConnected) continue;
        const o = other.getBoundingClientRect();
        if (o.width === 0 || o.right <= p.left || o.left >= p.right || o.bottom <= p.top || o.top >= p.bottom) continue;
        const up = o.top + o.height / 2 < r.top + r.height / 2;
        const leftOf = o.left + o.width / 2 < r.left + r.width / 2;
        const v = up ? o.bottom - p.top : p.bottom - o.top;
        const h = leftOf ? o.right - p.left : p.right - o.left;
        const vFits = v <= (up ? room.top : room.bottom) + 0.5;
        const hFits = h <= (leftOf ? room.left : room.right) + 0.5;
        if (vFits && (!hFits || v * p.width <= h * p.height)) {
          if (up) cut.top = Math.max(cut.top, v + 1);
          else cut.bottom = Math.max(cut.bottom, v + 1);
        } else if (hFits) {
          if (leftOf) cut.left = Math.max(cut.left, h + 1);
          else cut.right = Math.max(cut.right, h + 1);
        }
      }
      const clip = cut.top || cut.bottom || cut.left || cut.right ? `inset(${cut.top}px ${cut.right}px ${cut.bottom}px ${cut.left}px)` : '';
      if (pad.style.clipPath !== clip) pad.style.clipPath = clip;
    }
  });
  const go = () => {
    if (busy || over) return;
    if (picked.length === 0) {
      sfx.denied();
      // Just over the Cross button, in the open air of the chasm: it covers no explorer and no label.
      nope.refuse([0, -0.9, 1.4], 'Pick who crosses first');
      return;
    }
    play({ walkers: picked });
  };

  const hinted = hint?.walkers ?? [];
  const hintMatches = hint != null && hinted.length === picked.length && hinted.every((h) => picked.includes(h));
  const pickedMinutes = picked.length ? Math.max(...picked.map((p) => MINUTES[p])) : 0;
  // The picked crossing needs more minutes than the torch has left: the Cross button says so before it is pressed,
  // as level 9's does. It read "Cross, 2 min" with the torch spent, and pressing it lost the game.
  const tooLong = picked.length > 0 && state.time + pickedMinutes > TORCH_MINUTES;
  const s = sign(state.torch);

  return (
    <group>
      <Chasm won={won && !busy} />
      <RefusalMark refusal={nope.refusal} />
      <Clickable onClick={go} disabled={busy || over || picked.length === 0} hoverScale={1}>
        <group raycast={bridgeHits}>
          <RopeBridge walkers={onBridge} />
        </group>
        {/* The rope bridge is a thin target on a phone: an invisible padding along it, behind every explorer's. */}
        <mesh position-y={-0.05} visible={false} raycast={bridgePad}>
          <boxGeometry args={[BRIDGE_HALF * 2, 1.0, 1.3]} />
        </mesh>
      </Clickable>
      <Torch ref={torch} flame={flame} />
      <Blackout flame={flame} />

      {EXPLORERS.map((e, i) => {
        const mood: Mood = won && !busy ? 'happy' : dark ? 'scared' : 'idle';
        const active = !busy && !over && state[e] === state.torch;
        return (
          <group key={e} ref={(g) => void (groups.current[e] = g ?? undefined)}>
            <Clickable onClick={() => toggle(e)} disabled={busy || over}>
              <ExplorerBody kind={e} mood={mood} motion={motions[e]} seed={i} />
              <mesh position-y={0.5} visible={false} raycast={walkerPad}>
                <sphereGeometry args={[0.5, 8, 8]} />
              </mesh>
            </Clickable>
            {ready && !dark && <Html position={[0, e === 'pip' ? 1.0 : e === 'bram' ? 1.3 : 1.18, 0]} center zIndexRange={[NAME_Z, 0]} style={{ pointerEvents: 'none' }}>
              <div ref={spread.ref(e)} style={LABEL_WRAP}>
              <button
                type="button"
                aria-label={`${NAMES[e]}, ${MINUTES[e]} ${MINUTES[e] === 1 ? 'minute' : 'minutes'}`}
                aria-pressed={picked.includes(e)}
                disabled={over}
                // The scene's own tap handling listens on the canvas's parent: a tap here is the label's alone.
                onPointerDown={(ev) => {
                  ev.stopPropagation();
                  const id = ev.pointerId;
                  const to = sceneAt(ev.clientX, ev.clientY);
                  if (to) {
                    // Not a label's touch: the scene gets it where the finger is, and its lift (see `handOn`). Its
                    // click, which the browser also moves here, is the scene's to hold off once it has taken the lift
                    // (pressOnLift.ts); else it is let be below.
                    delete downAt.current[e];
                    movedIds.current.add(id);
                    if (movedIds.current.size > 8) movedIds.current.delete(movedIds.current.values().next().value!);
                    handOn(ev.nativeEvent, to);
                    return;
                  }
                  // This pointer presses again: a click it still owed from a moved touch is not coming any more.
                  movedIds.current.delete(id);
                  downAt.current[e] = { id, who: labelPick(e, ev.clientX, ev.clientY), t: performance.now() };
                }}
                onPointerUp={(ev) => ev.stopPropagation()}
                // A touch that the browser took over (a scroll, a slide off): no click will follow, so it is forgotten.
                onPointerCancel={(ev) => {
                  if (downAt.current[e]?.id === ev.pointerId) delete downAt.current[e];
                }}
                onClick={(ev) => {
                  ev.stopPropagation();
                  // The touch's own number, where the click carries one (-1 is kept for a click that no pointer made).
                  const n = (ev.nativeEvent as Partial<PointerEvent>).pointerId;
                  const id = typeof n === 'number' && n !== -1 ? n : undefined;
                  // The click of a touch that was the scene's, moved here from beside the label: the scene has had
                  // that touch, so the label lets it be, however late the click comes.
                  if (ev.detail !== 0 && id !== undefined && movedIds.current.delete(id)) return;
                  // Where the finger came down, not where the browser moved the tap to: a browser may hand a touch
                  // beside a label to the label (a touch on a figure next to it included), and the click's point with it.
                  const d = downAt.current[e];
                  delete downAt.current[e];
                  // A click with no finger or pointer behind it (Enter or Space on the focused label, or an assistive
                  // tool that clicks the button itself) carries no real point: it picks this label's own explorer. So
                  // does a click of another pointer than the one that came down here, or one long after it.
                  if (ev.detail === 0 || !d || (id !== undefined && id !== d.id) || performance.now() - d.t >= 1500) {
                    heldToggle(e);
                    return;
                  }
                  heldToggle(d.who);
                }}
                style={{
                  position: 'relative',
                  display: 'block',
                  margin: 0,
                  padding: 0,
                  border: 0,
                  background: 'none',
                  font: 'inherit',
                  color: 'inherit',
                  pointerEvents: over ? 'none' : 'auto',
                  cursor: active ? 'pointer' : 'default',
                  touchAction: 'manipulation',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
              {/* The touch area: 44 points high (and wide) around the drawn label, without moving it. */}
              <span aria-hidden ref={(el) => void (padEls.current[e] = el ?? undefined)} style={{ position: 'absolute', left: '50%', top: '50%', width: 'max(100%, 44px)', height: 44, transform: 'translate(-50%, -50%)' }} />
              <div
                ref={(el) => void (labelEls.current[e] = el ?? undefined)}
                style={{
                  fontFamily: FONT,
                  fontWeight: 700,
                  // Grows with the player's text size setting (docs/larger-text.md): the minutes are what the level is solved by.
                  fontSize: grownPx(12),
                  padding: '1px 8px',
                  borderRadius: 999,
                  whiteSpace: 'nowrap',
                  background: picked.includes(e) ? '#ffd166' : 'rgba(20,12,28,.8)',
                  color: picked.includes(e) ? '#3b2300' : '#fff',
                  border: '1.5px solid rgba(255,255,255,.35)',
                  opacity: active || picked.includes(e) || over ? 1 : fadedOpacity(0.82),
                  transition: 'background .2s, opacity .2s',
                }}
              >
                {NAMES[e]} · {MINUTES[e]} min
              </div>
              </button>
              <LabelStem />
              </div>
            </Html>}
            <DarkEyes flame={flame} height={EYE_HEIGHT[e]} seed={i} />
            {dark && (
              <Bubble position={[0, EYE_HEIGHT[e] + BUBBLE_LIFT[e], 0]} spreadRef={talk.ref(e)} stem={<LabelStem />} tone={cross.current?.walkers[0] === e ? 'gold' : 'white'}>
                <span data-dark-words="">{cross.current?.walkers[0] === e ? 'Pfft… uh-oh!' : DARK_LINES[e]}</span>
                <style>{DARK_WORDS_CSS}</style>
              </Bubble>
            )}
          </group>
        );
      })}

      {/* hint rings */}
      {hint && !busy && !over &&
        (hintMatches ? (
          <HintRing position={[s * 3.85, 0.06, 0]} radius={0.85} />
        ) : (
          hinted
            .filter((h) => !picked.includes(h))
            .map((h) => {
              const p = slot(h, state[h]);
              return <HintRing key={h} position={[p[0], p[1] + 0.05, p[2]]} radius={0.55} />;
            })
        ))}
      {picked.length > 0 && !busy && <HintRing position={[s * 3.85, groundY(s * 3.85, 0) + 0.05, 0]} radius={0.7} color="#7ee0b0" />}

      {/* Cross button, pinned just above the game's own buttons (over the chasm), so on a phone it
          never covers the torch clock or an explorer. */}
      {ready && !busy && !over && (
        <Html calculatePosition={pinGoButtonBottom} zIndexRange={[5, 0]}>
          <button
            ref={crossButtonEl}
            onClick={go}
            // VoiceOver reads this label in place of the text, so it never says "right arrow" or "warning sign".
            // It starts with the words shown, so a Voice Control player who says them finds it, and adds after them
            // what the eye gets from the button's look. With nobody picked it does nothing yet: VoiceOver hears it
            // dimmed, and what to do first.
            aria-disabled={picked.length ? undefined : true}
            aria-label={
              picked.length
                ? `${state.torch === 'L' ? 'Cross' : 'Cross back'}, ${pickedMinutes} ${pickedMinutes === 1 ? 'minute' : 'minutes'}${tooLong ? ', too long: more than the torch has left' : ''}`
                : 'Pick 1 or 2 explorers first, then cross'
            }
            style={{
              // Its words grow with the player's text size setting; pinned by its bottom edge, it grows up over the chasm.
              ...GO_BUTTON_WORDS,
              fontFamily: FONT,
              borderRadius: 999,
              border: '2px solid rgba(255,255,255,.8)',
              background: picked.length ? 'linear-gradient(#ffe08a,#f4b03e)' : 'linear-gradient(#ffffff,#e8dccb)',
              color: '#1f2937',
              boxShadow: '0 4px 0 rgba(0,0,0,.2), 0 10px 20px rgba(0,0,0,.25)',
              cursor: picked.length ? 'pointer' : 'default',
              opacity: picked.length ? 1 : fadedOpacity(0.85),
            }}
          >
            {picked.length ? (
              <>
                <span style={GO_BUTTON_MAIN}>{state.torch === 'L' ? 'Cross ➜' : '⬅ Cross back'}</span>
                <span style={goButtonMore(0.75)}>
                  {`${pickedMinutes} min${tooLong ? ' ⚠ too long' : ''}`}
                </span>
              </>
            ) : (
              <span style={{ ...GO_BUTTON_MAIN, fontSize: grownPx(14) }}>Pick 1 or 2 explorers</span>
            )}
          </button>
        </Html>
      )}

      {/* Torch clock, pinned under the top bar, and drawn over the name labels: they keep off it (useLabelSpread's
          obstacles), and where one finds no room elsewhere it passes under the clock, never over its minutes.
          To a screen reader it is one picture with a spoken name, in the
          moves list's own words ("Torch time: 0 of 17 minutes"), like the move counter in the top bar: not the
          pieces "0", "/", "17", "min" one by one, and no bar without a name (Apple's accessibility audit
          reported one element with no description in this level). */}
      {ready && (
      <Html calculatePosition={clockPlace} zIndexRange={[CLOCK_Z, CLOCK_Z]} style={{ pointerEvents: 'none' }}>
        {/* The hint toast keeps clear of the clock where it can (apps/web/src/hintPlace.ts), and the website's
            turn-your-phone tip steps down below it (data-under-bar, apps/web/src/tipPlace.ts). */}
        <div
          ref={clockPanel}
          data-hint-avoid
          data-under-bar
          role="img"
          aria-label={torchTimeSpoken(0)}
          data-testid="torch-clock"
          style={{
            transform: 'translateX(-50%)',
            fontFamily: FONT,
            color: '#fff',
            background: 'rgba(30,14,24,.8)',
            border: '1.5px solid rgba(255,210,150,.35)',
            borderRadius: 18,
            padding: '6px 14px 8px',
            minWidth: 190,
            // Its own width: grown with the player's text size, its words are wider than the room drei's wrapper gives it.
            width: 'max-content',
            textAlign: 'center',
            backdropFilter: 'blur(6px)',
            boxShadow: '0 8px 24px rgba(0,0,0,.3)',
          }}
        >
          {/* Grown to the accessibility sizes, the clock gives up its heading and keeps the flame beside the minutes:
              two lines of it took the middle of a small iPhone's sky, and the explorers' name labels found no room
              above them. Its spoken name is the same. */}
          {!compactClock && <div style={{ fontSize: grownPx(12), fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase' }}>🔥 Torch time</div>}
          <div style={{ fontSize: grownPx(22), fontWeight: 700, lineHeight: 1.1 }}>
            {compactClock && <span style={{ fontSize: grownPx(15) }}>🔥 </span>}
            <span ref={clockText}>0</span>
            <span style={{ opacity: fadedOpacity(0.85), fontSize: grownPx(15) }}> / {TORCH_MINUTES} min</span>
          </div>
          <div style={{ marginTop: 4, height: 7, borderRadius: 9, background: 'rgba(255,255,255,.18)', overflow: 'hidden' }}>
            <div ref={clockBar} style={{ height: '100%', width: '100%', borderRadius: 9 }} />
          </div>
        </div>
      </Html>
      )}

      <Burst trigger={burst} position={[6.8, 1.8, -1.8]} />
    </group>
  );
}

/** Each finger whose touch was handed on to the scene, while it is down: how to stop waiting for its lift. */
const handedOn = new Map<number, () => void>();

/**
 * Hands a press that came to a label but is the scene's on to the scene's canvas `to`, and then the lift (or cancel)
 * of that same finger, by its pointer's number, wherever it lands. The label stops its own pointer events before the
 * scene's handlers see them, and the camera, which has the press now, waits for that finger's lift: a lift handed on
 * by any other rule (the label's last moved touch, say) can belong to another finger, and the camera then zoomed on
 * every later one-finger drag (two thumbs, one just beside a label, the other on a label). Watched on the window, on
 * the way down, so a label that goes away, or is switched off, while the finger is down can't keep the lift.
 */
function handOn(press: PointerEvent, to: HTMLElement) {
  const id = press.pointerId;
  const win = to.ownerDocument.defaultView ?? window;
  handedOn.get(id)?.();
  const stop = () => {
    win.removeEventListener('pointerup', lift, true);
    win.removeEventListener('pointercancel', lift, true);
    if (handedOn.get(id) === stop) handedOn.delete(id);
  };
  const lift = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    stop();
    // A lift on the canvas itself reaches the scene as it is.
    if (e.target !== to) to.dispatchEvent(copyPointer(e));
  };
  handedOn.set(id, stop);
  win.addEventListener('pointerup', lift, true);
  win.addEventListener('pointercancel', lift, true);
  to.dispatchEvent(copyPointer(press));
}

/** The same pointer event, to send on to another element at the same place on the screen. */
function copyPointer(e: PointerEvent): PointerEvent {
  return new PointerEvent(e.type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: e.clientX,
    clientY: e.clientY,
    screenX: e.screenX,
    screenY: e.screenY,
    pointerId: e.pointerId,
    pointerType: e.pointerType,
    isPrimary: e.isPrimary,
    width: e.width,
    height: e.height,
    pressure: e.pressure,
    button: e.button,
    buttons: e.buttons,
  });
}
