/**
 * The camera's controls (three-stdlib's OrbitControls) count every finger that went down on the scene until they
 * hear its lift: a pointerup on the page, or a pointercancel on their own element. On a phone a lift is sometimes
 * never heard (a notification, a system gesture, the page hidden mid-touch), and the controls then count a finger
 * that is gone: every later one-finger slide is taken for a pinch, and zooms the camera out in place of turning it,
 * until the player leaves the level.
 *
 * The browser knows better. A finger that it reports as the primary one of its kind (`isPrimary`) is the only one
 * of that kind down: every other finger of that kind that went down and never came up has gone. Those are ended
 * for the controls, with a pointercancel of their own number on the controls' element, before the new finger
 * reaches them. A real second finger is never primary, so a pinch with two fingers is left as it is.
 */

/** A pointerdown, as this file needs it. */
export interface Press {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  /** Made by the browser, not by a script: a press handed on by the game's own code (labelTaps) is not new. */
  trusted: boolean;
  /** It went down on the controls' element, or inside it. */
  onControls: boolean;
}

/** The fingers that went down on the controls and have not come up: which of them a new press shows are gone. */
export class LostPointers {
  private readonly down = new Map<number, string>();

  /** A press began. Returns the fingers that it shows are gone: end each for the controls. */
  press(p: Press): { pointerId: number; pointerType: string }[] {
    const gone: { pointerId: number; pointerType: string }[] = [];
    if (p.trusted && p.isPrimary) {
      for (const [pointerId, pointerType] of this.down) {
        if (pointerId === p.pointerId || pointerType !== p.pointerType) continue;
        gone.push({ pointerId, pointerType });
      }
      for (const g of gone) this.down.delete(g.pointerId);
    }
    if (p.onControls) this.down.set(p.pointerId, p.pointerType);
    return gone;
  }

  /** A finger came up, or was cancelled. */
  lifted(pointerId: number) {
    this.down.delete(pointerId);
  }

  /** How many fingers are held as down: for tests. */
  get size() {
    return this.down.size;
  }
}

/**
 * Watches the page's presses and lifts, on the window and on the way down (before anything can stop them), and
 * ends for the controls on `element()` each finger that a new primary press shows is gone. Returns the way to stop.
 */
export function forgetLostPointers(element: () => HTMLElement | null | undefined, win: Window = window): () => void {
  const held = new LostPointers();
  const onDown = (e: PointerEvent) => {
    const el = element();
    if (!el) return;
    const gone = held.press({ pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, trusted: e.isTrusted, onControls: e.composedPath().includes(el) });
    for (const g of gone) end(el, g.pointerId, g.pointerType);
  };
  const onUp = (e: PointerEvent) => held.lifted(e.pointerId);
  win.addEventListener('pointerdown', onDown, true);
  win.addEventListener('pointerup', onUp, true);
  win.addEventListener('pointercancel', onUp, true);
  return () => {
    win.removeEventListener('pointerdown', onDown, true);
    win.removeEventListener('pointerup', onUp, true);
    win.removeEventListener('pointercancel', onUp, true);
  };
}

/**
 * A pointercancel of a gone finger's number, on the controls' own element, where they listen for it. It doesn't
 * bubble: only what listens on that element, or on the way down to it, hears it. The controls let go of the
 * pointer's capture once no finger is left, and the browser refuses that for a pointer it no longer knows: the
 * refusal is kept quiet while the cancel is handed out, and only then.
 */
function end(el: HTMLElement, pointerId: number, pointerType: string) {
  const release = el.releasePointerCapture;
  el.releasePointerCapture = function (this: HTMLElement, id: number) {
    try {
      release.call(this, id);
    } catch {
      // No such pointer any more: nothing is captured.
    }
  };
  try {
    el.dispatchEvent(new PointerEvent('pointercancel', { pointerId, pointerType, isPrimary: false, bubbles: false, cancelable: false }));
  } finally {
    delete (el as { releasePointerCapture?: unknown }).releasePointerCapture;
    if (el.releasePointerCapture !== release) el.releasePointerCapture = release;
  }
}
