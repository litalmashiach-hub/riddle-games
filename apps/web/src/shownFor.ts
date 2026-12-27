/**
 * Calls `done` once the page has been drawing for `ms` after now. Time in which it drew nothing does not count: a gap
 * between two frames counts as MAX_FRAME_MS at most. So a page that stands still, or is away, for some seconds has
 * shown nothing in them, and does not come out of them with the wait over.
 *
 * It is for what comes up over other things and has buttons of its own (SceneGuard's card). A finger that came down
 * while the page stood still was aimed at what the screen showed then, and the page only gets that touch afterwards,
 * when the new thing may lie there already.
 *
 * Nor is the wait over in the middle of a touch: one that began under the new thing would end on it. It goes on until
 * the finger has lifted and its click has had time to come (CLICK_COMES_MS), but never past twice `ms`, for a thumb
 * may rest on the glass, and a phone does not always tell of a lift (lostPointers.ts).
 *
 * Returns a function that stops the wait.
 */
export const MAX_FRAME_MS = 100;

/** How long after a finger's lift its click may still be on its way. */
export const CLICK_COMES_MS = 100;

export interface Frames {
  now(): number;
  request(fn: () => void): number;
  cancel(id: number): void;
  /** Whether a finger is down, or one came down or lifted since this was last asked. */
  touched(): boolean;
}

// Heard from the start, not from the start of a wait: the finger may be down before the new thing comes.
let down = false;
let touchedSince = false;
if (typeof window !== 'undefined') {
  const hear = (type: string, isDown: boolean) => window.addEventListener(type, (e) => {
    // The cancel that lostPointers.ts sends for a finger long gone says nothing of the one that is down.
    if (!e.isTrusted) return;
    down = isDown;
    touchedSince = true;
  }, true);
  hear('pointerdown', true);
  hear('pointerup', false);
  hear('pointercancel', false);
}

const realFrames: Frames = {
  now: () => performance.now(),
  request: (fn) => requestAnimationFrame(fn),
  cancel: (id) => cancelAnimationFrame(id),
  touched: () => {
    const was = down || touchedSince;
    touchedSince = false;
    return was;
  },
};

export function shownFor(ms: number, done: () => void, frames: Frames = realFrames): () => void {
  let shown = 0;
  let clickBy = 0;
  let last: number | null = null;
  const frame = () => {
    const now = frames.now();
    if (last != null) shown += Math.min(now - last, MAX_FRAME_MS);
    last = now;
    if (frames.touched()) clickBy = shown + CLICK_COMES_MS;
    if (shown >= Math.min(Math.max(ms, clickBy), 2 * ms)) done();
    else id = frames.request(frame);
  };
  let id = frames.request(frame);
  return () => frames.cancel(id);
}
