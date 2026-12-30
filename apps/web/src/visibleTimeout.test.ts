import { describe, expect, it } from 'vitest';
import { visibleTimeout, type VisibleClock, type VisiblePage } from './visibleTimeout';

/**
 * A page and a clock by hand. The clock's timers are held while `frozen`, as an iPhone holds a hidden app's: on
 * `thaw` every timer whose time has passed runs at once, before or after the page hears that it is shown.
 */
function world(startHidden = false) {
  let t = 0;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let frozen = false;
  const listeners = new Set<() => void>();
  let state: 'visible' | 'hidden' = startHidden ? 'hidden' : 'visible';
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
  return {
    page,
    clock,
    listeners,
    timers,
    /** Time goes on; timers run as they fall due, unless frozen. */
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
    hide(freeze = true) {
      state = 'hidden';
      tell();
      frozen = freeze;
    },
    /** Back: `eventFirst` tells the page it is shown before its late timers run, else after. */
    show(eventFirst = false) {
      state = 'visible';
      if (eventFirst) tell();
      frozen = false;
      runDue();
      if (!eventFirst) tell();
    },
    get now() {
      return t;
    },
  };
}

describe('a wait that counts only the time on screen', () => {
  it('runs out after its time when the page stays shown', () => {
    const w = world();
    let fired = 0;
    visibleTimeout(() => fired++, 30_000, w.page, w.clock);
    w.pass(29_999);
    expect(fired).toBe(0);
    w.pass(1);
    expect(fired).toBe(1);
    w.pass(60_000);
    expect(fired, 'once only').toBe(1);
    expect(w.listeners.size, 'it lets go of the page').toBe(0);
  });

  for (const eventFirst of [false, true]) {
    it(`does not run out on the return from 35 s away during a load (${eventFirst ? 'shown event first' : 'late timers first'})`, () => {
      const w = world();
      let fired = 0;
      visibleTimeout(() => fired++, 30_000, w.page, w.clock);
      w.pass(2_000);
      w.hide();
      w.pass(35_000);
      w.show(eventFirst);
      expect(fired, 'nothing on the return').toBe(0);
      // 2 s were spent on screen before leaving: 28 s are left.
      w.pass(27_900);
      expect(fired).toBe(0);
      w.pass(100);
      expect(fired).toBe(1);
    });
  }

  it('does not run out while the page is hidden, when its timers still run', () => {
    // A desktop browser keeps timers going in a hidden tab.
    const w = world();
    let fired = 0;
    visibleTimeout(() => fired++, 30_000, w.page, w.clock);
    w.pass(10_000);
    w.hide(false);
    w.pass(300_000);
    expect(fired).toBe(0);
    w.show();
    w.pass(19_999);
    expect(fired).toBe(0);
    w.pass(1);
    expect(fired).toBe(1);
  });

  it('adds up the time on screen across several trips away', () => {
    const w = world();
    const at: number[] = [];
    visibleTimeout(() => at.push(w.now), 30_000, w.page, w.clock);
    let shown = 0;
    for (const [on, off] of [[5_000, 40_000], [12_000, 3_000], [8_000, 600_000]]) {
      w.pass(on);
      shown += on;
      w.hide();
      w.pass(off);
      w.show();
    }
    expect(at).toEqual([]);
    expect(shown).toBe(25_000);
    w.pass(5_000);
    expect(at).toEqual([w.now]);
  });

  it('starts counting only once shown, when made on a hidden page', () => {
    const w = world(true);
    let fired = 0;
    visibleTimeout(() => fired++, 30_000, w.page, w.clock);
    expect(w.timers.size, 'no timer while hidden').toBe(0);
    w.pass(100_000);
    w.show();
    w.pass(29_999);
    expect(fired).toBe(0);
    w.pass(1);
    expect(fired).toBe(1);
  });

  it('can be cancelled, also while away', () => {
    const w = world();
    let fired = 0;
    const cancel = visibleTimeout(() => fired++, 30_000, w.page, w.clock);
    w.pass(10_000);
    w.hide();
    cancel();
    w.show();
    w.pass(100_000);
    expect(fired).toBe(0);
    expect(w.listeners.size).toBe(0);
    expect(w.timers.size).toBe(0);
  });
});
