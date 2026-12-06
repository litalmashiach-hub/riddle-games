import { describe, expect, it } from 'vitest';
import { FRAMES_AFTER, KeptAfter, PRESS_MARGIN, pressedPlace } from './cardLeave';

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

describe('the place kept a little after the card is gone', () => {
  it('goes once the page has drawn two frames without the card', () => {
    const k = new KeptAfter();
    expect(k.frame()).toBe(false);
    expect(k.frame()).toBe(true);
    expect(FRAMES_AFTER).toBe(2);
  });

  it('is held while a finger that came down on it is down, and two frames after it lifts, for its click', () => {
    const k = new KeptAfter();
    k.pressed(7);
    for (let i = 0; i < 50; i++) expect(k.frame()).toBe(false);
    k.ended(7);
    expect(k.frame()).toBe(false);
    expect(k.frame()).toBe(true);
  });

  it('counts no frames back for the lift of a finger that came down elsewhere', () => {
    const k = new KeptAfter();
    expect(k.frame()).toBe(false);
    k.ended(3);
    expect(k.frame()).toBe(true);
  });

  it('waits for every finger on it', () => {
    const k = new KeptAfter();
    k.pressed(1);
    k.pressed(2);
    k.ended(1);
    expect(k.frame()).toBe(false);
    expect(k.frame()).toBe(false);
    k.ended(2);
    expect(k.frame()).toBe(false);
    expect(k.frame()).toBe(true);
  });
});
