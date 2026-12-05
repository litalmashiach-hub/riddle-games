import { describe, expect, it } from 'vitest';
import { PRESS_MARGIN, pressedPlace } from './cardLeave';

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
