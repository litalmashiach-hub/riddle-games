/**
 * A timeout that counts only the time the page is shown. While the page is hidden (another app, the lock screen,
 * a call) the wait stands still, and it goes on from where it stood when the page is shown again.
 *
 * Why: a plain `setTimeout` counts the time away too. An iPhone holds a hidden app's timers, and on its return
 * every timer whose time has passed runs at once. A wait of 30 seconds for a level's scene, begun just before the
 * player left for half a minute, then ran out the moment they came back, before the scene had a chance to draw:
 * the "can't be shown" card flashed for a second or more, and went again by itself.
 *
 * The timer is cleared while the page is hidden, so nothing is due when it comes back, whichever comes first on
 * the return, the late timers or the "shown" event. A timer that runs while the page is hidden anyway (its event
 * came late) counts the time up to then, and waits for the page to be shown.
 *
 * Returns a function that cancels the wait.
 */
export interface VisiblePage {
  readonly visibilityState: DocumentVisibilityState | string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface VisibleClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

const realClock = (): VisibleClock => ({
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
});

export function visibleTimeout(fire: () => void, ms: number, page: VisiblePage = document, clock: VisibleClock = realClock()): () => void {
  const shown = () => page.visibilityState !== 'hidden';
  /** Time shown so far, up to `since`. */
  let spent = 0;
  /** When the page was last shown, while it is; else null. */
  let since: number | null = shown() ? clock.now() : null;
  let timer: unknown = null;
  let over = false;

  const counted = () => spent + (since == null ? 0 : clock.now() - since);
  const stopCounting = () => {
    if (since != null) spent += clock.now() - since;
    since = null;
  };
  const disarm = () => {
    if (timer != null) clock.clearTimeout(timer);
    timer = null;
  };
  const arm = () => {
    if (over || timer != null || since == null) return;
    timer = clock.setTimeout(check, Math.max(0, ms - counted()));
  };
  const check = () => {
    timer = null;
    if (over) return;
    if (!shown()) return stopCounting();
    // Timers may run a little early or late: what counts is the time shown.
    if (counted() < ms - 1) return arm();
    cancel();
    fire();
  };
  const onChange = () => {
    if (over) return;
    if (shown()) {
      if (since == null) since = clock.now();
      arm();
    } else {
      stopCounting();
      disarm();
    }
  };
  const cancel = () => {
    over = true;
    disarm();
    page.removeEventListener('visibilitychange', onChange);
  };

  page.addEventListener('visibilitychange', onChange);
  arm();
  return cancel;
}
