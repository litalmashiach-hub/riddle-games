import { describe, expect, it } from 'vitest';
import { comicWordBeside, comicWordClear, comicWordPlace, comicWordPopReach, comicWordReach } from './cartoon';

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

describe('comicWordPopReach', () => {
  it('reaches further than the wobble alone, as the word swells past its size springing in', () => {
    const wobble = comicWordReach(172, 40, 8, 3.3);
    const pop = comicWordPopReach(172, 40, 8, 3.3);
    expect(pop.x).toBeGreaterThan(wobble.x);
    expect(pop.y).toBeGreaterThan(wobble.y);
    // The pop swells it to 1.18 of its size at the most, and turns it at most 7 degrees past its tilt.
    expect(pop.x).toBeLessThan((172 / 2) * 1.18 + 3.3 + 10);
    expect(pop.y).toBeLessThan(((172 * Math.sin((15.2 * Math.PI) / 180) + 40) / 2) * 1.18 + 3.3 + 1);
  });
});

describe('comicWordClear', () => {
  // The top bar on a small iPhone held sideways (667 by 375), as level 12 lays it out: home, the counter, and HD,
  // Sound and Rules at the right.
  const small = { width: 667, height: 375 };
  const bar = [
    [12, 12, 58, 54],
    [66, 12, 213.7, 56],
    [469, 12, 547, 54],
    [555, 12, 601, 54],
    [609, 12, 655, 54],
  ].map(([left, top, right, bottom]) => ({ left, top, right, bottom }));
  // Level 12's "CUCKOO!" at 40 pixels, springing in.
  const reach = comicWordPopReach(172, 40, 8, 3.3);

  it('leaves a word clear of the bar where it is', () => {
    expect(comicWordClear([340, 200], reach, bar, small)).toEqual([340, 200]);
  });

  it('draws a word that springs in a little over the HD switch beside it, in the bar\'s free middle, at its own height', () => {
    const [x, y] = comicWordClear([395, 60], reach, bar, small);
    expect(y).toBe(60);
    expect(x + reach.x).toBeCloseTo(469 - 6, 5);
    expect(x - reach.x).toBeGreaterThanOrEqual(213.7 + 6);
  });

  it('takes the nearest free place: under the bar, for a word further over the switch', () => {
    const [x, y] = comicWordClear([431, 60], reach, bar, small);
    expect(x).toBe(431);
    expect(y - reach.y).toBeCloseTo(54 + 6, 5);
  });

  it('takes it under the bar where the free middle is too narrow, and leaves it where it is with nowhere free', () => {
    const wide = comicWordPopReach(230, 40, 8, 3.3);
    const [x, y] = comicWordClear([431, 60], wide, bar, small);
    expect(x).toBe(431);
    // Just under the buttons in its way (the counter, a little lower, lies clear of it).
    expect(y - wide.y).toBeCloseTo(54 + 6, 5);
    const full = [{ left: 0, top: 0, right: 667, bottom: 375 }];
    expect(comicWordClear([431, 60], reach, full, small)).toEqual([431, 60]);
  });

  it('takes its place just under the bar whatever the numbers: a rounding error does not leave the word there', () => {
    const box = [{ left: 66, top: 12, right: 455.109375, bottom: 104 }];
    // Level 16's "BZZZT!" on an iPad at the largest text size, then a sweep of heights.
    for (const down of [60.08299432958792, ...Array.from({ length: 400 }, (_, i) => 30 + i * 0.137)]) {
      const [x, y] = comicWordClear([309, 100], { x: 143, y: down }, box, { width: 1024, height: 768 });
      expect(x, `reach ${down}`).toBe(309);
      expect(y - down, `reach ${down}`).toBeCloseTo(104 + 6, 5);
    }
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

describe('comicWordBeside', () => {
  // The "Oh no!" card on a small iPhone held sideways (667 by 375): 448 wide in the middle.
  const small = { width: 667, height: 375 };
  const card = { left: 109.5, top: 105, right: 557.5, bottom: 270 };
  // Level 18's "hee hee!" at 28 pixels: 66 across and 22 up or down from its middle.
  const reach = { x: 66, y: 22 };

  it('leaves a word with no card open, or clear of the card, where it is', () => {
    expect(comicWordBeside([600, 150], reach, null, small, 30)).toEqual({ at: [600, 150], scale: 1 });
    expect(comicWordBeside([700, 150], reach, { ...card, left: 202, right: 650 }, { width: 852, height: 393 }, 30).scale).toBe(1);
    expect(comicWordBeside([600, 60], reach, { ...card, top: 200 }, small, 30)).toEqual({ at: [600, 60], scale: 1 });
  });

  it('draws a word beside the card on its own side, whole, at its own height, where there is room', () => {
    const wide = { width: 1024, height: 768 };
    const ipad = { left: 288, top: 300, right: 736, bottom: 470 };
    expect(comicWordBeside([760, 380], reach, ipad, wide, 30)).toEqual({ at: [736 + 8 + 66, 380], scale: 1 });
    expect(comicWordBeside([300, 380], reach, ipad, wide, 30)).toEqual({ at: [288 - 8 - 66, 380], scale: 1 });
  });

  it('draws it smaller beside the card where its side is too narrow for it whole (a small iPhone)', () => {
    const { at, scale } = comicWordBeside([595, 150], reach, card, small, 30);
    expect(scale).toBeCloseTo((667 - 6 - 557.5 - 8) / 132, 5);
    expect(scale).toBeGreaterThanOrEqual(0.7);
    // Whole on the screen and clear of the card.
    expect(at[0] - reach.x * scale).toBeCloseTo(557.5 + 8, 5);
    expect(at[0] + reach.x * scale).toBeCloseTo(667 - 6, 5);
    expect(at[1]).toBe(150);
  });

  it('takes it over or under the card where its side is far too narrow, whichever is nearer', () => {
    const narrow = { ...card, right: 600 };
    expect(comicWordBeside([620, 150], reach, narrow, small, 30)).toEqual({ at: [620, 105 - 8 - 22], scale: 1 });
    expect(comicWordBeside([620, 190], reach, { ...narrow, top: 40, bottom: 200 }, small, 30)).toEqual({ at: [620, 200 + 8 + 22], scale: 1 });
  });

  it('shrinks it to its side once more where the card fills the screen top to bottom, and no further than half', () => {
    const tall = { left: 109.5, top: 10, right: 557.5, bottom: 365 };
    // At the largest text size the card is as wide, and as tall as the screen: the word keeps beside it, smaller.
    expect(comicWordBeside([595, 150], reach, tall, small, 30).scale).toBeCloseTo((667 - 6 - 557.5 - 8) / 132, 5);
    expect(comicWordBeside([620, 150], { x: 120, y: 22 }, tall, small, 30)).toEqual({ at: [620, 150], scale: 1 });
  });

  it('takes it over or under the card, smaller, where its side leaves under half and neither has room for it whole', () => {
    // Level 12's "CUCKOO!" at 46 pixels on a small iPhone: 95 pixels at the card's side, 86 over it, for a word
    // 226 across and 87 high, whose middle must stay 44 down for its top to show.
    const cuckoo = { x: 113, y: 43.3 };
    const card12 = { left: 110, top: 94, right: 558, bottom: 282 };
    const { at, scale } = comicWordBeside([431, 120], cuckoo, card12, small, 43.9);
    expect(scale).toBeCloseTo((94 - 8) / (43.3 + 43.9), 5);
    expect(at[0]).toBe(431);
    expect(at[1] + cuckoo.y * scale).toBeCloseTo(94 - 8, 5);
    expect(at[1]).toBeGreaterThanOrEqual(43.9 * scale - 1e-9);
    // Where over and under leave under half too, it stays.
    expect(comicWordBeside([431, 150], cuckoo, { ...card12, top: 40, bottom: 330 }, small, 43.9)).toEqual({ at: [431, 150], scale: 1 });
  });
});
