/**
 * A page button is pressed only by a touch (or a mouse press) that began on it, or beside it.
 *
 * A browser sends a tap's click to whatever lies under the finger when it lifts. If the page changes under a finger
 * that is held down, the click can land on a button that was nowhere near where the finger went down, and press it.
 * The window check of the launch version found one: on level 20, a finger held on the board at the iPad Pro's full
 * size, while the window shrank to the largest iPhone's size held sideways (Split View, Stage Manager, a turn of the
 * device), lifted over the Hint button that the short layout puts in that corner. Chromium sent the tap's click to
 * Hint, the hint was counted, and the win gave 2 stars. A card that opens under a held finger is the same case.
 *
 * So a finger's or a mouse's click on a page control (a button, a switch, a tab, a link) is stopped, before any part
 * of the game hears it, when the press that it ends began somewhere else, and that control was not beside the press
 * when it began. "Beside" is within `NEAR` points of where the finger went down, as the page was drawn then: iOS
 * moves a tap's click onto a button near the finger ("touch adjustment", see packages/fx/src/pressOnLift.ts), and
 * Chromium does the same, and those taps are the player's own aim at a small button. A control that was not drawn
 * at all when the press began (the short layout's Hint, before the window shrank) was beside nothing.
 *
 * Everything else is let through as before:
 * - a click that the browser counted no press for (`detail` 0): Enter or Space, VoiceOver, Switch Control, a script;
 * - a click whose press is not known (no press seen, or one already spent by its own click);
 * - a click that comes long after its press lifted (`STALE_MS`): no browser sends a tap's click that late unless it
 *   is very busy, and then it is better to let it be than to stop somebody's own press that came with no pointer
 *   events (VoiceOver on iOS may send none);
 * - a click whose press went down on something that has since left the page: what was pressed can't be told;
 * - a click with no pointer number (iOS 16.4 to 18.1, whose clicks carry none) on a control that an earlier press,
 *   lifted within `STALE_MS` and not yet spent by its own click, began on or beside: it is that press's late click,
 *   overtaken by a newer touch, and not the newer touch's. Of several such presses, the one that lifted first is
 *   taken, since clicks come in the order fingers lift. Only with no such press is it judged by the latest press.
 *
 * Nothing changes for touches on the 3D scene: their clicks land on no page control. The level's own name labels
 * (levels 5, 9 and 11) are buttons, and a tap beside them, moved onto them by the browser, is still theirs to judge.
 */

/** The page controls that a stray click could press. */
export const CONTROLS = 'button, [role="button"], [role="switch"], [role="tab"], [role="link"], a[href], input, select, summary, label';

/** How far (CSS pixels) from where the finger went down a control counts as beside it: its touch pad, and the browser's touch adjustment. */
export const NEAR = 32;

/** How long after its lift (ms) a click is still taken for that press's own. */
export const STALE_MS = 1500;

/** How many presses are remembered by their pointer's number: more than there are fingers. */
const KEPT = 8;

/** A drawn box, as getBoundingClientRect gives it. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far a point lies from a box: 0 inside it. */
export function distanceToBox(x: number, y: number, b: Box): number {
  const dx = Math.max(b.left - x, 0, x - b.right);
  const dy = Math.max(b.top - y, 0, y - b.bottom);
  return Math.hypot(dx, dy);
}

/** A box that is drawn: one with no size is a control that is hidden (display: none), and lies beside nothing. */
export function isDrawn(b: Box): boolean {
  return b.right - b.left > 0 || b.bottom - b.top > 0;
}

interface Held<C> {
  id: number | undefined;
  /** The controls that the press began on or beside. */
  near: ReadonlySet<C>;
  /** Whether what it went down on is still in the page. */
  present: () => boolean;
  /** When it lifted (ms), or null while it is held. */
  up: number | null;
}

/** A click, as this file needs it. */
export interface ClickSeen {
  /** The pointer's number, where the click carries one (Chromium, iOS 18.2 and later). */
  pointerId: number | undefined;
  /** How many presses the browser counted: 0 for a key, a screen reader, a switch or a script. */
  detail: number;
  /** Made by the browser, not by a script. */
  trusted: boolean;
}

/** The presses that began on the page, and whether each may press the control that its click lands on. */
export class PressOrigins<C> {
  private readonly byId = new Map<number, Held<C>>();
  private latest: Held<C> | null = null;

  /** A pointer went down. `near`: the controls it went down on or beside, as the page is drawn now. */
  press(id: number | undefined, near: ReadonlySet<C>, present: () => boolean = () => true) {
    const held: Held<C> = { id, near, present, up: null };
    this.latest = held;
    if (id === undefined) return;
    this.byId.delete(id);
    this.byId.set(id, held);
    if (this.byId.size > KEPT) this.byId.delete(this.byId.keys().next().value!);
  }

  /** The pointer lifted: its click may come now. */
  lift(id: number | undefined, now: number) {
    const held = id !== undefined ? this.byId.get(id) : this.latest;
    if (held && held.up === null) held.up = now;
  }

  /** The browser took the touch over (a scroll, a system gesture): no click of it will come. */
  cancel(id: number | undefined) {
    const held = id !== undefined ? this.byId.get(id) : this.latest;
    if (!held) return;
    this.forget(held);
  }

  /** A click landed on `control` (null: on no page control). True when it may go on; false when it is stopped. */
  click(c: ClickSeen, control: C | null, now: number): boolean {
    if (!c.trusted || c.detail === 0) return true;
    // A click with no pointer number (iOS 16.4 to 18.1) can't name its press, and a busy iPhone can send a tap's
    // click after the next touch has begun (pressOnLift.ts). So before it is judged by the latest press, it is the
    // own click of any earlier press, lifted lately and not yet spent, that began on or beside this control.
    if (c.pointerId === undefined && control !== null) {
      const own = this.unspentNear(control, now);
      if (own) {
        this.forget(own);
        return true;
      }
    }
    const held = c.pointerId !== undefined && this.byId.has(c.pointerId) ? this.byId.get(c.pointerId)! : c.pointerId === undefined ? this.latest : null;
    // Whatever happens below, a press has one click: it is spent.
    if (held) this.forget(held);
    if (!held || held.up === null || now - held.up > STALE_MS) return true;
    if (!control) return true;
    if (held.near.has(control)) return true;
    if (!held.present()) return true;
    return false;
  }

  /**
   * The remembered press that lifted first, within `STALE_MS` and not yet spent by a click, of those that began on or
   * beside `control`. A browser sends clicks in the order the fingers lift, not the order they went down: with two
   * fingers near one button, the one that lifted first is the one whose click this is.
   */
  private unspentNear(control: C, now: number): Held<C> | null {
    const kept = [...this.byId.values()];
    if (this.latest && !kept.includes(this.latest)) kept.push(this.latest);
    let first: Held<C> | null = null;
    for (const h of kept) {
      if (h.up === null || now - h.up > STALE_MS || !h.near.has(control)) continue;
      if (first === null || h.up < first.up!) first = h;
    }
    return first;
  }

  private forget(held: Held<C>) {
    if (held.id !== undefined && this.byId.get(held.id) === held) this.byId.delete(held.id);
    if (this.latest === held) this.latest = null;
  }

  /** How many presses are remembered: for tests. */
  get size() {
    return this.byId.size + (this.latest && (this.latest.id === undefined || !this.byId.has(this.latest.id)) ? 1 : 0);
  }
}

/** The number of the pointer behind an event, where it has one (-1 is no pointer's). */
function pointerOf(e: Event): number | undefined {
  const id = (e as { pointerId?: unknown }).pointerId;
  return typeof id === 'number' && Number.isInteger(id) && id !== -1 ? id : undefined;
}

/** The controls drawn within `NEAR` of a point, and the one holding `target`. */
function controlsNear(doc: Document, x: number, y: number, target: EventTarget | null): Set<Element> {
  const near = new Set<Element>();
  const on = target instanceof Element ? target.closest(CONTROLS) : null;
  if (on) near.add(on);
  for (const el of doc.querySelectorAll(CONTROLS)) {
    const b = el.getBoundingClientRect();
    if (isDrawn(b) && distanceToBox(x, y, b) <= NEAR) near.add(el);
  }
  return near;
}

let stopGuard: (() => void) | null = null;

/**
 * Watches the page's presses, and stops a click on a page control whose press began away from it (see above).
 * Presses are seen on the window, first of all; clicks on the document, on the way down: after the scene's own
 * click guard (pressOnLift.ts, on the window), before the game's buttons (React listens lower down). Returns the
 * way to stop.
 */
export function guardPressOrigin(win: Window = window, doc: Document = document): () => void {
  stopGuard?.();
  const presses = new PressOrigins<Element>();
  const onDown = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    const target = e.target;
    presses.press(pointerOf(e), controlsNear(doc, e.clientX, e.clientY, target), () => target instanceof Node && target.isConnected);
  };
  const onUp = (e: PointerEvent) => presses.lift(pointerOf(e), win.performance.now());
  const onCancel = (e: PointerEvent) => presses.cancel(pointerOf(e));
  const onClick = (e: MouseEvent) => {
    const control = e.target instanceof Element ? e.target.closest(CONTROLS) : null;
    if (presses.click({ pointerId: pointerOf(e), detail: e.detail, trusted: e.isTrusted }, control, win.performance.now())) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  };
  win.addEventListener('pointerdown', onDown, true);
  win.addEventListener('pointerup', onUp, true);
  win.addEventListener('pointercancel', onCancel, true);
  doc.addEventListener('click', onClick, true);
  const stop = () => {
    win.removeEventListener('pointerdown', onDown, true);
    win.removeEventListener('pointerup', onUp, true);
    win.removeEventListener('pointercancel', onCancel, true);
    doc.removeEventListener('click', onClick, true);
    if (stopGuard === stop) stopGuard = null;
  };
  stopGuard = stop;
  return stop;
}
