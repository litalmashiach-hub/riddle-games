import { visibleTimeout, type VisibleClock, type VisiblePage } from '../visibleTimeout';

/**
 * How long a lost 3D context may stay lost before the player is told. The browser often hands it
 * back within a moment (iOS does so when the app returns from the background), and then nothing shows.
 *
 * Only time on screen counts toward it (visibleTimeout.ts). An iPhone takes a hidden app's 3D context away, and
 * hands it back a moment after the app is shown again. Counting the time away too, the wait ran out while the
 * player was in another app, and on the return the "can't be shown" card stood there until the context came back.
 */
export const CONTEXT_LOST_GRACE_MS = 2500;

/** Calls `fire` once the context has stayed lost for the grace, on screen. Returns a function that cancels the wait. */
export function waitOutLoss(fire: () => void, page?: VisiblePage, clock?: VisibleClock): () => void {
  return visibleTimeout(fire, CONTEXT_LOST_GRACE_MS, page, clock);
}

/**
 * Listens on `box`, on the way down to the canvas inside it (the two events do not bubble), for the 3D context
 * being lost and restored. `setLost(true)` once a loss has lasted the grace on screen; `setLost(false)` when the
 * context is back. Returns a function that stops listening and drops a running wait.
 */
export function watchContextLoss(box: EventTarget, setLost: (lost: boolean) => void, page?: VisiblePage, clock?: VisibleClock): () => void {
  let stop: (() => void) | null = null;
  const cancel = () => {
    stop?.();
    stop = null;
  };
  const onLost = () => {
    cancel();
    stop = waitOutLoss(() => setLost(true), page, clock);
  };
  const onRestored = () => {
    cancel();
    setLost(false);
  };
  box.addEventListener('webglcontextlost', onLost, true);
  box.addEventListener('webglcontextrestored', onRestored, true);
  return () => {
    cancel();
    box.removeEventListener('webglcontextlost', onLost, true);
    box.removeEventListener('webglcontextrestored', onRestored, true);
  };
}
