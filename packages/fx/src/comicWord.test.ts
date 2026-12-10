import { describe, expect, it } from 'vitest';
import { comicWordPlace, comicWordReach } from './cartoon';

describe('comicWordReach', () => {
  it('is half the box, grown by the wobble, with the ink, for a word that is not tilted', () => {
    expect(comicWordReach(100, 40, 0, 4)).toEqual({ x: 50 * 1.08 + 4, y: 20 * 1.08 + 4 });
  });

  it('reaches further up and down, and less far across, the more the word is tilted, either way', () => {
    const flat = comicWordReach(120, 28, 0, 3);
    const tilted = comicWordReach(120, 28, -8, 3);
    expect(tilted.y).toBeGreaterThan(flat.y);
    expect(comicWordReach(120, 28, 8, 3)).toEqual(tilted);
  });
});

describe('comicWordPlace', () => {
  const whole = { width: 1024, height: 768, x: 70, down: 30 };

  it('moves a word down only as far as its top needs, before its size is known', () => {
    expect(comicWordPlace([500, 10], 40)).toEqual([500, 40]);
    expect(comicWordPlace([500, 300], 40)).toEqual([500, 300]);
  });

  it('leaves a word that lies whole on the screen where it is', () => {
    expect(comicWordPlace([500, 300], 40, whole)).toEqual([500, 300]);
    expect(comicWordPlace([76, 732], 40, whole)).toEqual([76, 732]);
  });

  it('draws a word in from the side it is near or beyond, just far enough to show it whole', () => {
    // Level 18's "hee hee!" on an iPad: its bank is off the right of the screen.
    expect(comicWordPlace([1180, 400], 40, whole)).toEqual([1024 - 70 - 6, 400]);
    expect(comicWordPlace([-30, 400], 40, whole)).toEqual([70 + 6, 400]);
    expect(comicWordPlace([500, 760], 40, whole)).toEqual([500, 768 - 30 - 6]);
  });

  it('keeps the top whole first, and centres a word wider than the screen', () => {
    expect(comicWordPlace([500, 20], 40, { width: 1024, height: 50, x: 70, down: 30 })).toEqual([500, 40]);
    expect(comicWordPlace([10, 300], 40, { width: 100, height: 768, x: 70, down: 30 })).toEqual([50, 300]);
  });
});
