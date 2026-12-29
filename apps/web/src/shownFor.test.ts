import { describe, expect, it } from 'vitest';
import { shownFor, type Frames } from './shownFor';

/** Frames drawn by hand, each at the time given. */
function byHand() {
  let time = 0;
  let next: (() => void) | null = null;
  const finger = { down: false };
  const frames: Frames = {
    now: () => time,
    request: (fn) => {
      next = fn;
      return 1;
    },
    cancel: () => {
      next = null;
    },
    touched: () => finger.down,
  };
  const draw = (after: number) => {
    time += after;
    const fn = next;
    next = null;
    fn?.();
  };
  return { frames, draw, finger, waiting: () => next != null };
}

describe('shownFor', () => {
  it('is over once the page has drawn for that long, and then asks for no more frames', () => {
    const page = byHand();
    let over = 0;
    shownFor(500, () => over++, page.frames);
    page.draw(16); // the first frame shows the thing: the count begins
    for (let i = 0; i < 31; i++) page.draw(16);
    expect(over).toBe(0);
    page.draw(16);
    expect(over).toBe(1);
    expect(page.waiting()).toBe(false);
  });

  it('does not count a standstill, before the first frame or between two', () => {
    const page = byHand();
    let over = 0;
    shownFor(500, () => over++, page.frames);
    page.draw(30_000);
    expect(over).toBe(0);
    page.draw(30_000);
    page.draw(30_000);
    expect(over).toBe(0);
    for (let i = 0; i < 3; i++) page.draw(100);
    expect(over).toBe(1);
  });

  it('is not over while a finger is down, nor before its click has had time to come', () => {
    const page = byHand();
    let over = 0;
    shownFor(500, () => over++, page.frames);
    page.draw(50);
    for (let i = 0; i < 9; i++) page.draw(50);
    page.finger.down = true; // at 450 ms
    for (let i = 0; i < 6; i++) page.draw(50);
    page.finger.down = false; // last seen down at 750 ms
    page.draw(50);
    expect(over).toBe(0);
    page.draw(50);
    expect(over).toBe(1);
    expect(page.waiting()).toBe(false);
  });

  it('does not wait past twice its time for a finger that stays down', () => {
    const page = byHand();
    let over = 0;
    page.finger.down = true;
    shownFor(500, () => over++, page.frames);
    page.draw(50);
    for (let i = 0; i < 19; i++) page.draw(50);
    expect(over).toBe(0);
    page.draw(50);
    expect(over).toBe(1);
  });

  it('stops when told to', () => {
    const page = byHand();
    let over = 0;
    const stop = shownFor(100, () => over++, page.frames);
    page.draw(16);
    stop();
    for (let i = 0; i < 20; i++) page.draw(16);
    expect(over).toBe(0);
  });
});
