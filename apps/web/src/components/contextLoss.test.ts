import { describe, expect, it } from 'vitest';
import type { VisibleClock, VisiblePage } from '../visibleTimeout';
import { CONTEXT_LOST_GRACE_MS, waitOutLoss, watchContextLoss } from './contextLoss';

/**
 * A page, a clock and the box around the canvas, by hand. The clock's timers are held while the page is hidden, as
 * an iPhone holds a hidden app's: on the return every timer whose time has passed runs at once, before or after the
 * page hears that it is shown (`eventFirst`).
 */
function world() {
  let t = 0;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let frozen = false;
  const listeners = new Set<() => void>();
  let state: 'visible' | 'hidden' = 'visible';
  const page: VisiblePage = {
    get visibilityState() {
      return state;
    },
    addEventListener: (_t, fn) => void listeners.add(fn),
    removeEventListener: (_t, fn) => void listeners.delete(fn),
  };
  const clock: VisibleClock = {
    now: () => t,
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimeout: (id) => void timers.delete(id as number),
  };
  const runDue = () => {
    for (;;) {
      const due = [...timers.entries()].filter(([, x]) => x.at <= t).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) return;
      timers.delete(due[0]);
      due[1].fn();
    }
  };
  const tell = () => [...listeners].forEach((fn) => fn());
  const box = fakeBox();
  /** Each call of setLost, with the time it came. */
  const calls: [boolean, number][] = [];
  const stop = watchContextLoss(box, (lost) => calls.push([lost, t]), page, clock);
  return {
    page,
    clock,
    box,
    calls,
    stop,
    listeners,
    timers,
    /** The card is up: the last call said lost. */
    get cardUp() {
      return calls.length > 0 && calls[calls.length - 1][0];
    },
    pass(ms: number) {
      const end = t + ms;
      while (!frozen) {
        const nextAt = Math.min(...[...timers.values()].map((x) => x.at));
        if (!(nextAt <= end)) break;
        t = Math.max(t, nextAt);
        runDue();
      }
      t = end;
    },
    hide() {
      state = 'hidden';
      tell();
      frozen = true;
    },
    show(eventFirst = false) {
      state = 'visible';
      if (eventFirst) tell();
      frozen = false;
      runDue();
      if (!eventFirst) tell();
    },
    lose: () => box.tell('webglcontextlost'),
    restore: () => box.tell('webglcontextrestored'),
    get now() {
      return t;
    },
  };
}

/**
 * The box around the canvas. Listeners are kept apart by their capture flag, as a browser keeps them: one that is
 * added for the way down and removed without the flag stays. (Node's own EventTarget drops it either way.)
 */
function fakeBox() {
  const live = new Map<string, () => void>();
  const key = (type: string, fn: unknown, options?: boolean | EventListenerOptions) =>
    `${type}|${typeof options === 'boolean' ? options : !!options?.capture}|${fnId(fn)}`;
  const ids = new Map<unknown, number>();
  const fnId = (fn: unknown) => ids.get(fn) ?? (ids.set(fn, ids.size + 1), ids.size);
  return {
    addEventListener(type: string, fn: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
      if (fn) live.set(key(type, fn, options), () => (typeof fn === 'function' ? fn(new Event(type)) : fn.handleEvent(new Event(type))));
    },
    removeEventListener(type: string, fn: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
      live.delete(key(type, fn, options));
    },
    dispatchEvent: () => true,
    tell(type: string) {
      for (const [k, fn] of [...live]) if (k.startsWith(`${type}|`)) fn();
    },
    get size() {
      return live.size;
    },
  };
}

describe('the lost-context grace counts only time on screen', () => {
  it('tells after 2.5 s of a loss on screen, not before', () => {
    const w = world();
    w.pass(1000);
    w.lose();
    w.pass(CONTEXT_LOST_GRACE_MS - 1);
    expect(w.calls).toEqual([]);
    w.pass(1);
    expect(w.calls).toEqual([[true, 1000 + CONTEXT_LOST_GRACE_MS]]);
    // The context comes back later after all: the card goes.
    w.pass(4000);
    w.restore();
    expect(w.cardUp).toBe(false);
  });

  it('a loss that ends within the grace on screen tells nothing', () => {
    const w = world();
    w.lose();
    w.pass(1000);
    w.restore();
    w.pass(10_000);
    expect(w.calls).toEqual([[false, 1000]]);
  });

  for (const eventFirst of [false, true]) {
    const order = eventFirst ? '"shown" before the late timers' : 'late timers before "shown"';
    it(`lost while away 5 s, back 600 ms after the return: no card at any moment (${order})`, () => {
      const w = world();
      w.pass(1000);
      w.hide();
      w.lose();
      w.pass(5000);
      w.show(eventFirst);
      expect(w.calls, 'no card on the return').toEqual([]);
      w.pass(600);
      w.restore();
      w.pass(10_000);
      expect(w.calls.some(([lost]) => lost), 'no card at any moment').toBe(false);
    });

    it(`lost just before leaving, away 30 s, still lost on the return: the card after 2.5 s on screen in all (${order})`, () => {
      const w = world();
      w.lose();
      w.pass(1000);
      w.hide();
      w.pass(30_000);
      const back = w.now;
      w.show(eventFirst);
      w.pass(CONTEXT_LOST_GRACE_MS - 1000 - 1);
      expect(w.calls, 'not before 2.5 s on screen').toEqual([]);
      w.pass(1);
      expect(w.calls).toEqual([[true, back + CONTEXT_LOST_GRACE_MS - 1000]]);
    });
  }

  it('lost while away and still lost on the return: the card after 2.5 s on screen', () => {
    const w = world();
    w.hide();
    w.lose();
    w.pass(60_000);
    const back = w.now;
    w.show();
    w.pass(CONTEXT_LOST_GRACE_MS - 1);
    expect(w.calls).toEqual([]);
    w.pass(1);
    expect(w.calls).toEqual([[true, back + CONTEXT_LOST_GRACE_MS]]);
  });

  it('a second loss starts the grace again, and a restore cancels it', () => {
    const w = world();
    w.lose();
    w.pass(2000);
    w.restore();
    w.lose();
    w.pass(2000);
    expect(w.calls).toEqual([[false, 2000]]);
    w.pass(500);
    expect(w.calls).toEqual([[false, 2000], [true, 4500]]);
  });

  it('stopping drops the wait and every listener', () => {
    const w = world();
    w.lose();
    w.pass(1000);
    w.stop();
    expect(w.timers.size).toBe(0);
    expect(w.listeners.size).toBe(0);
    expect(w.box.size).toBe(0);
    w.pass(10_000);
    w.lose();
    w.restore();
    w.pass(10_000);
    expect(w.calls).toEqual([]);
  });

  it('the wait for a scene that threw on a lost context counts only time on screen too', () => {
    const w = world();
    let told = -1;
    w.hide();
    waitOutLoss(() => (told = w.now), w.page, w.clock);
    w.pass(5000);
    const back = w.now;
    w.show();
    expect(told, 'not on the return').toBe(-1);
    w.pass(CONTEXT_LOST_GRACE_MS);
    expect(told).toBe(back + CONTEXT_LOST_GRACE_MS);
  });
});
