import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import * as THREE from 'three';
import { madeAt, type SceneTap } from '@riddle/fx';

/**
 * Name labels that take taps, as level 5's do (see levels/05-bridge-and-torch/src/Scene.tsx; level 9 has the same file).
 *
 * The labels are what a player reads, so they are what a player taps. The label spreader moves a label away from
 * its owner, often over someone else, so a tap that went through the label to the scene picked whoever stood under
 * it. Here each label is a button that picks its own owner. An unseen pad makes each label at least 44 points high
 * and wide without moving the drawn label, so the label spreader sees the same boxes as before. Where two labels'
 * pads meet, the label nearest the finger takes the tap, and each frame a pad is cut back where it would cover
 * another label's drawing, so a touch on a label's own drawing always reaches that label.
 *
 * The pad is unseen, so it must not take a tap from a figure that the player can see: a touch on a pad, off every
 * label's drawing, that lands on a drawn figure (one of `figures`) picks that figure, as a touch on the scene would.
 */
export interface LabelTaps<K extends string> {
  /** Ref for the drawn label of `id`. */
  label(id: K): (el: HTMLElement | null) => void;
  /** Ref for the unseen touch pad of `id`. */
  pad(id: K): (el: HTMLElement | null) => void;
  /** A press on the label of `id` with no finger (VoiceOver, a switch, a key): picks `id`. */
  press(id: K): void;
  /**
   * A tap at (x, y) on the label of `id`: picks the owner of the label under the finger, also of one drawn but
   * still switched off; off every label's drawing, the figure drawn under the finger, or else the owner of the label
   * nearest the finger. `at` is when the finger lifted (the event's time stamp), passed on with the pick.
   */
  tap(id: K, x: number, y: number, at?: number): void;
  /**
   * For a touch at (x, y) that came to a label: the scene's canvas, if the touch is the scene's, or null if it is
   * the label's. The browser can move a touch that lands on the scene beside a label onto that label ("touch
   * adjustment": Chromium moves the press too, not only the click). Where the finger is on no label's drawing and
   * on no label's touch area, the scene is under it, and the scene takes the touch as if the label weren't there.
   */
  scene(x: number, y: number): HTMLElement | null;
}

export function useLabelTaps<K extends string>(
  ids: readonly K[],
  /** `tap`: when and where the finger made the tap, for a tap (none for a press with no finger). */
  pick: (id: K, tap?: SceneTap) => void,
  /** Each one's figure in the scene, for a touch on a pad that lands on a figure. */
  figures: { current: Partial<Record<K, THREE.Object3D>> },
): LabelTaps<K> {
  const getThree = useThree((s) => s.get);
  const labels = useRef<Partial<Record<K, HTMLElement>>>({});
  const pads = useRef<Partial<Record<K, HTMLElement>>>({});
  // Where each label that takes taps was drawn on the last frame, and since when it has stood there.
  const still = useRef<Partial<Record<K, { at: string; since: number }>>>({});
  // The newest pick, so the refs and taps below can stay the same functions from one render to the next.
  const pickNow = useRef(pick);
  pickNow.current = pick;

  useFrame(() => {
    const now = performance.now();
    for (const e of ids) {
      const el = labels.current[e];
      if (!el || !el.isConnected || !takesTaps(el)) delete still.current[e];
      else {
        const at = drawnAt(el.getBoundingClientRect());
        if (still.current[e]?.at !== at) still.current[e] = { at, since: now };
      }
    }
    for (const e of ids) {
      const pad = pads.current[e];
      const own = labels.current[e];
      if (!pad || !own || !pad.isConnected) continue;
      const p = pad.getBoundingClientRect();
      const r = own.getBoundingClientRect();
      // How far each side may be cut: never into the label's own drawing.
      const room = { top: Math.max(0, r.top - p.top), bottom: Math.max(0, p.bottom - r.bottom), left: Math.max(0, r.left - p.left), right: Math.max(0, p.right - r.right) };
      const cut = { top: 0, bottom: 0, left: 0, right: 0 };
      for (const k of ids) {
        const other = k === e ? undefined : labels.current[k];
        if (!other || !other.isConnected || !takesTaps(other)) continue;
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

  return useMemo<LabelTaps<K>>(() => {
    const labelRefs = new Map<K, (el: HTMLElement | null) => void>();
    const padRefs = new Map<K, (el: HTMLElement | null) => void>();
    const refFor = (map: Map<K, (el: HTMLElement | null) => void>, store: { current: Partial<Record<K, HTMLElement>> }, id: K) => {
      let f = map.get(id);
      if (!f) {
        // Only a new element is stored: drei can build a label again and report the new one before the old one goes.
        f = (el) => {
          if (el) store.current[id] = el;
        };
        map.set(id, f);
      }
      return f;
    };
    return {
      label: (id) => refFor(labelRefs, labels, id),
      pad: (id) => refFor(padRefs, pads, id),
      press(id) {
        pickNow.current(id);
      },
      tap(id, x, y, at) {
        // The label that took the tap keeps it when the finger is on its drawing: where two labels overlap, it is
        // the one drawn on top, the one the player sees. But a label that has only just come back, or moved, since
        // the last frame is no aim yet: where its drawing lies over one that stood still, the player aimed at that
        // one (a label coming back between frames took a tap inside Mom's label, and picked the Thief). So of the
        // drawings under the finger, the one that has stood still longest is picked.
        let best = id;
        let onDrawing = false;
        let bestD = Infinity;
        let bestSince = Infinity;
        for (const k of [id, ...ids.filter((x) => x !== id)]) {
          const el = labels.current[k];
          if (!el || !el.isConnected || !takesTaps(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0) continue;
          const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
          const seen = still.current[k];
          const since = d === 0 && seen?.at === drawnAt(r) ? seen.since : Infinity;
          if (d < bestD || (d === 0 && since < bestSince)) {
            bestD = d;
            best = k;
            bestSince = since;
          }
          if (d === 0) onDrawing = true;
        }
        // After a move the labels come back on one at a time, a frame or more apart (each is drawn by its own
        // root), and the browser moves a touch on a label still off to the nearest one that is on ("touch
        // adjustment"). The player aimed at the label under the finger, so its owner is picked: the game itself
        // refuses while a move plays or the level is over, as it does for a label that is on.
        if (!onDrawing) {
          const off = offLabelAt(labels.current, ids, x, y);
          if (off) {
            best = off;
            onDrawing = true;
          }
        }
        if (!onDrawing) {
          const { camera, gl } = getThree();
          best = figureAt(gl.domElement, camera, figures.current, x, y) ?? best;
        }
        pickNow.current(best, at === undefined ? undefined : { at, x, y });
      },
      scene(x, y) {
        // On a label's drawing, switched on or off, the finger aims at that label: `tap` sorts out which. A label
        // mostly faded (`data-faded`: its person is on the move, passing another label) is no aim.
        for (const k of ids) {
          const el = labels.current[k];
          if (!el || !el.isConnected || el.closest('[data-off],[data-faded]')) continue;
          const b = el.closest('button');
          if (!b || getComputedStyle(b).visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return null;
        }
        // On a label's touch area (its unseen pad, as cut back each frame), the page's own hit test finds that
        // label's button. Only where it finds the canvas is the touch the scene's. A faded label is looked through.
        const canvas = getThree().gl.domElement;
        const top = document.elementsFromPoint(x, y).find((e) => !e.closest('[data-faded]'));
        return top === canvas ? canvas : null;
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** A drawn label's box, to the pixel, for telling whether it moved. */
const drawnAt = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;

const ray = new THREE.Raycaster();
const hits: THREE.Intersection[] = [];

/**
 * Whose figure is drawn at screen point (x, y), nearest the camera first, or null. Only meshes that are drawn
 * count, by three.js's own mesh test: an unseen tap padding around a figure is no part of what the player sees.
 */
function figureAt<K extends string>(canvas: HTMLElement, camera: THREE.Camera, figures: Partial<Record<K, THREE.Object3D>>, x: number, y: number): K | null {
  const r = canvas.getBoundingClientRect();
  if (r.width === 0) return null;
  ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
  let best: K | null = null;
  let bestD = Infinity;
  for (const [k, root] of Object.entries(figures) as [K, THREE.Object3D | undefined][]) {
    if (!root) continue;
    root.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material | undefined;
      if (mat && (mat.visible === false || (mat.transparent && mat.opacity < 0.05))) return;
      hits.length = 0;
      THREE.Mesh.prototype.raycast.call(m, ray, hits);
      for (const h of hits)
        if (h.distance < bestD) {
          bestD = h.distance;
          best = k;
        }
    });
  }
  return best;
}

/**
 * The owner of a label that is drawn under (x, y) but switched off, or null. A hidden label (`data-off` on its
 * wrapper, or hidden by style) is not drawn, and is no aim. Where two such labels overlap under the finger, the one
 * drawn on top is the one the player sees.
 */
function offLabelAt<K extends string>(labels: Partial<Record<K, HTMLElement>>, ids: readonly K[], x: number, y: number): K | null {
  const under: K[] = [];
  for (const k of ids) {
    const el = labels[k];
    if (!el || !el.isConnected || takesTaps(el) || el.closest('[data-off],[data-faded]')) continue;
    const b = el.closest('button');
    if (!b || getComputedStyle(b).visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) under.push(k);
  }
  // The page's own hit test (elementsFromPoint) can't rank these: it skips every element that takes no pointer, and
  // a switched-off label takes none. So the order they are painted in decides.
  return under.reduce<K | null>((top, k) => (top === null || paintsAbove(labels[k]!, labels[top]!) ? k : top), null);
}

/**
 * Whether `a` is painted above `b`. Each label is drawn in its own wrapper (drei's <Html>), all side by side in one
 * parent, and drei gives each wrapper a z-index by its distance from the camera. So the two are told apart where
 * their lines of parents part: the higher z-index there is on top, and with equal ones the later in the page. That
 * is how the browser paints them, as long as no wrapper further in sets a z-index of its own, which none does here.
 */
function paintsAbove(a: Element, b: Element): boolean {
  if (a === b) return false;
  if (b.contains(a)) return true;
  if (a.contains(b)) return false;
  const up = (e: Element) => {
    const line: Element[] = [];
    for (let p: Element | null = e; p; p = p.parentElement) line.unshift(p);
    return line;
  };
  const la = up(a);
  const lb = up(b);
  let i = 0;
  while (la[i] && la[i] === lb[i]) i++;
  const [ca, cb] = [la[i], lb[i]];
  if (!ca || !cb) return false;
  const z = (e: Element) => {
    const s = getComputedStyle(e);
    const n = Number.parseInt(s.zIndex, 10);
    return s.position !== 'static' && Number.isFinite(n) ? n : 0;
  };
  if (z(ca) !== z(cb)) return z(ca) > z(cb);
  return !!(cb.compareDocumentPosition(ca) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/**
 * A label whose button is switched off, or that is hidden, takes no tap and needs no room kept for it. Nor does one
 * that is mostly faded (`data-faded`, see useLabelSpread.tsx): the player doesn't see it as a place to tap.
 */
function takesTaps(label: HTMLElement): boolean {
  const b = label.closest('button');
  return !!b && !b.disabled && !label.closest('[data-faded]') && getComputedStyle(b).pointerEvents !== 'none' && getComputedStyle(b).visibility !== 'hidden';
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
  const copy = new PointerEvent(e.type, {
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
  // When the finger made it, not when it was handed on: the scene times a quick second tap by it (seatTaps.ts in @riddle/fx).
  Object.defineProperty(copy, 'timeStamp', { value: e.timeStamp });
  return copy;
}

const BUTTON: CSSProperties = {
  position: 'relative',
  display: 'block',
  margin: 0,
  padding: 0,
  border: 0,
  background: 'none',
  font: 'inherit',
  color: 'inherit',
  touchAction: 'manipulation',
  WebkitTapHighlightColor: 'transparent',
};

/**
 * A name label as a button. `children` is the drawn label. The button stops the pointer events from reaching the
 * scene (whose own tap handling listens on the canvas's parent), so a tap on a label never also picks whoever
 * stands behind it.
 */
export function LabelButton<K extends string>({
  taps,
  id,
  name,
  pressed,
  live,
  children,
}: {
  taps: LabelTaps<K>;
  id: K;
  /** The spoken name. */
  name: string;
  pressed: boolean;
  /** False while a move plays, the level is over or the label is hidden: then it takes no tap. */
  live: boolean;
  children: ReactNode;
}) {
  // Where the finger came down on this label, and when it lifted (none yet while it is held).
  const down = useRef<{ x: number; y: number; at: number; up: number | null } | null>(null);
  return (
    <button
      type="button"
      // The spoken name comes from Scene.tsx, in plain words (no arrow or emoji).
      aria-label={`${name}`}
      aria-pressed={pressed}
      disabled={!live}
      onPointerDown={(ev) => {
        ev.stopPropagation();
        const to = taps.scene(ev.clientX, ev.clientY);
        if (to) {
          // Not this label's touch: the browser moved it here from the scene beside the label. The scene gets it
          // where the finger is, and its lift (see `handOn`). Level 11, small iPhone: a tap on the middle of the
          // empty raft, 8 points off the Son's touch pad, came here in Chromium, and boarded the Son in place of the
          // raft's warning. Its click, which the browser also moves here, is the scene's to hold off once it has
          // taken the lift (pressOnLift.ts); else it is let be below.
          down.current = null;
          handOn(ev.nativeEvent, to);
          return;
        }
        // Where the finger came down. The browser may move a tap's click towards the middle of the nearest
        // button ("touch adjustment"), so the click's own place is not where the finger was.
        down.current = { x: ev.clientX, y: ev.clientY, at: madeAt(ev.nativeEvent), up: null };
      }}
      onPointerUp={(ev) => {
        ev.stopPropagation();
        // The tap's moment is the lift, as for a tap on the scene (Clickable in @riddle/fx).
        if (down.current) Object.assign(down.current, { up: performance.now(), at: madeAt(ev.nativeEvent) });
      }}
      // A touch that the browser took over (a scroll, a slide off): no click will follow, so it is forgotten.
      onPointerCancel={() => {
        down.current = null;
      }}
      onClick={(ev) => {
        ev.stopPropagation();
        const d = down.current;
        down.current = null;
        // A tap: its click comes right after the finger lifts, however long it was held. A touch that lifted long
        // ago and brought no click is stale, and its place is not used.
        if (d && d.up != null && performance.now() - d.up < 1000) taps.tap(id, d.x, d.y, d.at);
        // A click with no fresh touch before it (VoiceOver, a switch, a key) is a press of this label.
        else if (ev.detail === 0) taps.press(id);
        // A tap's click with no finger down on this label: the browser moved a touch on the scene nearby onto
        // this label ("touch adjustment"). The scene has that touch already, so the label lets it be.

      }}
      style={{ ...BUTTON, pointerEvents: live ? 'auto' : 'none', cursor: live ? 'pointer' : 'default' }}
    >
      {/* The touch area: 44 points high (and wide) around the drawn label, without moving it. */}
      <span aria-hidden data-touch-pad="" ref={taps.pad(id)} style={{ position: 'absolute', left: '50%', top: '50%', width: 'max(100%, 44px)', height: 44, transform: 'translate(-50%, -50%)' }} />
      <span ref={taps.label(id)} style={{ display: 'block', position: 'relative' }}>
        {children}
      </span>
    </button>
  );
}
