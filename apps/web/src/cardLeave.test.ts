import { describe, expect, it } from 'vitest';
import { AfterCard, FRAMES_AFTER, PRESS_MARGIN, pressedPlace } from './cardLeave';

describe('the place a leaving card keeps', () => {
  const cover = { left: 0, top: 0, width: 667, height: 375 };
  const button = { left: 400, top: 250, width: 200, height: 48 };

  it('is the pressed button with a margin all round', () => {
    expect(pressedPlace(button, cover)).toEqual({ left: 400 - PRESS_MARGIN, top: 250 - PRESS_MARGIN, width: 200 + 2 * PRESS_MARGIN, height: 48 + 2 * PRESS_MARGIN });
  });

  it('is counted from the cover, wherever the cover lies on the screen', () => {
    const p = pressedPlace(button, { ...cover, left: 44, top: 10 }, 0);
    expect(p).toEqual({ left: 356, top: 240, width: 200, height: 48 });
  });

  it('is small beside the screen: the rest of the scene is free at once', () => {
    const p = pressedPlace(button, cover);
    expect((p.width * p.height) / (cover.width * cover.height)).toBeLessThan(0.1);
  });
});

describe('the place kept after the card is gone', () => {
  const box = { left: 100, top: 200, width: 120, height: 60 };
  const on = { x: 150, y: 230 };
  const off = { x: 500, y: 100 };
  /** The card is taken out at 1000; frames begin at 1010 and, after a stall, at 2600 and 2700. */
  function afterStall() {
    const k = new AfterCard(box);
    k.frame(2600);
    k.frame(2700);
    return k;
  }

  it('keeps a touch made during a stall, however late the page gets it and however many frames ran before', () => {
    const k = afterStall();
    expect(k.shown).toBe(true);
    expect(k.down({ pointerId: 5, ...on, made: 1400, now: 2900 })).toBe(true);
    expect(k.keeps(5)).toBe(true);
    expect(k.lifted(5, false)).toBe(true);
    expect(k.click({ pointerId: 5, ...on, detail: 1 })).toBe(true);
  });

  it('lets a touch made during the stall elsewhere through at once', () => {
    const k = afterStall();
    expect(k.down({ pointerId: 6, ...off, made: 1400, now: 2900 })).toBe(false);
    expect(k.keeps(6)).toBe(false);
    expect(k.lifted(6, false)).toBe(false);
    expect(k.click({ pointerId: 6, ...off, detail: 1 })).toBe(false);
  });

  it('lets a touch on the place through once the screen showed the scene, and then lets go', () => {
    const k = afterStall();
    expect(k.down({ pointerId: 7, ...on, made: 2750, now: 2760 })).toBe(false);
    expect(k.done).toBe(true);
  });

  it('keeps every touch on the place until the second frame has begun, whatever time it carries', () => {
    const k = new AfterCard(box);
    k.frame(1010);
    expect(k.down({ pointerId: 8, ...on, made: 1500, now: 1500 })).toBe(true);
    expect(k.done).toBe(false);
  });

  it('goes by the frames alone where a touch carries a time from another clock', () => {
    const k = afterStall();
    // Later than the page's own now: not the page's clock. Come after the scene was shown, so it counts.
    expect(k.down({ pointerId: 9, ...on, made: 1.7e12, now: 2900 })).toBe(false);
    expect(k.done).toBe(true);
  });

  it('a touch made before the scene showed but handed over after one made later is still kept', () => {
    const k = afterStall();
    expect(k.down({ pointerId: 10, ...off, made: 1300, now: 2900 })).toBe(false);
    expect(k.done).toBe(false);
    expect(k.down({ pointerId: 11, ...on, made: 1400, now: 2905 })).toBe(true);
  });

  it('keeps the click of a kept touch that carries no pointer number, on the place only', () => {
    const k = afterStall();
    k.down({ pointerId: 12, ...on, made: 1400, now: 2900 });
    k.lifted(12, false);
    expect(k.click({ ...off, detail: 1 })).toBe(false);
    expect(k.click({ ...on, detail: 0 })).toBe(false);
    expect(k.click({ ...on, detail: 1 })).toBe(true);
  });

  it('a cancelled touch is owed no click, and a new press of the same pointer drops its owed click', () => {
    const k = afterStall();
    k.down({ pointerId: 1, ...on, made: 1400, now: 2900 });
    k.lifted(1, true);
    expect(k.click({ pointerId: 1, ...on, detail: 1 })).toBe(false);
    k.down({ pointerId: 2, ...on, made: 1450, now: 2901 });
    k.lifted(2, false);
    k.down({ pointerId: 2, ...off, made: 2800, now: 2950 });
    expect(k.click({ pointerId: 2, ...off, detail: 1 })).toBe(false);
    expect(k.done).toBe(true);
  });

  it('counts two frames before the scene is known to show', () => {
    const k = new AfterCard(box);
    expect(FRAMES_AFTER).toBe(2);
    k.frame(1010);
    expect(k.shown).toBe(false);
    k.frame(1030);
    expect(k.shown).toBe(true);
  });
});
