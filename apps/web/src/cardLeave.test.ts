import { describe, expect, it } from 'vitest';
import { AfterCard, DOUBLE_TAP, FRAMES_AFTER, PRESS_MARGIN, pressedPlace } from './cardLeave';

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

  describe('iPhone touches numbered below zero', () => {
    // iOS numbers touches by a count that can run below zero; these are from an iPhone SE simulator's touch log.
    const touch = -1904263070;
    /** Where iOS can move a touch's click: onto a button near the finger ("touch adjustment"), outside the place. */
    const moved = { x: box.left + box.width + 20, y: box.top - 20 };

    it('keeps the click of a kept touch by its own number, wherever iOS moves it, and then lets go', () => {
      const k = afterStall();
      expect(k.down({ pointerId: touch, ...on, made: 1400, now: 2900 })).toBe(true);
      expect(k.keeps(touch)).toBe(true);
      expect(k.lifted(touch, false)).toBe(true);
      expect(k.click({ pointerId: touch, ...moved, detail: 1 })).toBe(true);
      // A later touch of the player's own, after the scene showed: nothing is owed any more, and the place is let go.
      expect(k.down({ pointerId: touch + 1, ...off, made: 2800, now: 2950 })).toBe(false);
      expect(k.done).toBe(true);
    });

    it('lets the click of a touch that was not kept through, though it lands on the place', () => {
      const k = afterStall();
      k.down({ pointerId: touch, ...on, made: 1400, now: 2900 });
      k.lifted(touch, false);
      k.click({ pointerId: touch, ...on, detail: 1 });
      // The player's own touch, made after the scene showed: not kept, nor is its click.
      expect(k.down({ pointerId: touch + 1, ...on, made: 2800, now: 2950 })).toBe(false);
      expect(k.lifted(touch + 1, false)).toBe(false);
      expect(k.click({ pointerId: touch + 1, ...on, detail: 1 })).toBe(false);
    });

    it('a cancelled touch below zero is owed no click', () => {
      const k = afterStall();
      k.down({ pointerId: touch, ...on, made: 1400, now: 2900 });
      k.lifted(touch, true);
      expect(k.click({ pointerId: touch, ...on, detail: 1 })).toBe(false);
    });
  });

  describe('clicks no pointer made (number -1, or none), as before', () => {
    it('a key, a screen reader or a script (-1, no press counted) is never kept', () => {
      const k = afterStall();
      k.down({ pointerId: 3, ...on, made: 1400, now: 2900 });
      k.lifted(3, false);
      expect(k.click({ pointerId: -1, ...on, detail: 0 })).toBe(false);
      // The kept touch's own click still comes, and is kept.
      expect(k.click({ pointerId: 3, ...on, detail: 1 })).toBe(true);
    });

    it('-1 with a press counted goes by the place alone, as a click with no number does', () => {
      const k = afterStall();
      k.down({ pointerId: 4, ...on, made: 1400, now: 2900 });
      k.lifted(4, false);
      expect(k.click({ pointerId: -1, ...off, detail: 1 })).toBe(false);
      expect(k.click({ pointerId: -1, ...on, detail: 1 })).toBe(true);
      expect(k.done).toBe(false);
      k.down({ pointerId: 5, ...off, made: 2800, now: 2950 });
      expect(k.done).toBe(true);
    });

    it('a mouse (number 1) and pointer 0 are still pointers: their click goes by number, not by place', () => {
      for (const id of [0, 1]) {
        const k = afterStall();
        k.down({ pointerId: id, ...on, made: 1400, now: 2900 });
        k.lifted(id, false);
        expect(k.click({ pointerId: id + 50, ...on, detail: 1 })).toBe(false);
        expect(k.click({ pointerId: id, ...off, detail: 1 })).toBe(true);
      }
    });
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

describe('the place kept from the press: out of sight, and a double tap by its time', () => {
  const box = { left: 100, top: 200, width: 120, height: 60 };
  const on = { x: 150, y: 230 };
  const off = { x: 500, y: 100 };
  /** "Let's go!" pressed at 1000 (its click's own time); the card starts to leave in the page and is still seen. */
  const pressed = () => new AfterCard(box, 1000, true);
  /** The card faded out of sight at 1150; frames began at 1160 and 1180, so the scene showed from 1180. */
  function faded() {
    const k = pressed();
    k.outOfSight();
    k.frame(1160);
    k.frame(1180);
    return k;
  }

  it('waits on as many frames as it likes while the card can still be seen', () => {
    const k = pressed();
    for (let t = 1010; t < 1600; t += 16) k.frame(t);
    expect(k.shown).toBe(false);
    // Long past a double tap's time, but the card still showed: the touch was aimed at it (a page stalled with it up).
    expect(k.down({ pointerId: 1, ...on, made: 1700, now: 1700 })).toBe(true);
    k.outOfSight();
    k.frame(1720);
    k.frame(1740);
    expect(k.down({ pointerId: 11, ...on, made: 1750, now: 1750 })).toBe(false);
  });

  it("keeps a double tap's second touch on the place, made after the card faded but within a double tap's time", () => {
    const k = faded();
    expect(k.down({ pointerId: 2, ...on, made: 1000 + DOUBLE_TAP - 50, now: 1460 })).toBe(true);
    expect(k.lifted(2, false)).toBe(true);
    expect(k.click({ pointerId: 2, ...on, detail: 1 })).toBe(true);
  });

  it("lets a tap on the place through once a double tap's time has passed and the scene showed, and then lets go", () => {
    const k = faded();
    expect(k.down({ pointerId: 3, ...on, made: 1000 + DOUBLE_TAP + 100, now: 1610 })).toBe(false);
    expect(k.lifted(3, false)).toBe(false);
    expect(k.click({ pointerId: 3, ...on, detail: 1 })).toBe(false);
    expect(k.done).toBe(true);
  });

  it('a touch elsewhere within a double tap\'s time does not let the place go: the second touch may still come', () => {
    const k = faded();
    expect(k.down({ pointerId: 4, ...off, made: 1200, now: 1210 })).toBe(false);
    expect(k.done).toBe(false);
    expect(k.down({ pointerId: 5, ...on, made: 1300, now: 1310 })).toBe(true);
  });

  it('keeps a touch made in a stall before the scene showed, though a double tap\'s time had passed', () => {
    const k = pressed();
    k.outOfSight();
    // Frames after a stall: the scene showed from 2700.
    k.frame(2600);
    k.frame(2700);
    expect(k.down({ pointerId: 6, ...on, made: 1800, now: 2750 })).toBe(true);
    expect(k.down({ pointerId: 7, ...on, made: 2720, now: 2760 })).toBe(false);
  });

  it('a press with a time from another clock goes by the frames from the card\'s leaving the page, as before', () => {
    const k = new AfterCard(box, 1.7e12, true);
    k.outOfSight();
    k.frame(1160);
    k.frame(1180);
    // Faded, but still in the page: a double tap can't be told by its time, so the place is kept for the whole leave.
    expect(k.down({ pointerId: 8, ...on, made: 1400, now: 1410 })).toBe(true);
    k.left();
    k.frame(1700);
    k.frame(1720);
    expect(k.down({ pointerId: 9, ...on, made: 1750, now: 1760 })).toBe(false);
  });

  it('a press with no time goes by the frames from the card\'s leaving the page, as before', () => {
    const k = new AfterCard(box, null, true);
    k.outOfSight();
    k.frame(1160);
    k.frame(1180);
    expect(k.down({ pointerId: 10, ...on, made: 1400, now: 1410 })).toBe(true);
    k.left();
    k.frame(1700);
    k.frame(1720);
    expect(k.down({ pointerId: 11, ...on, made: 1750, now: 1760 })).toBe(false);
  });

  it('a touch whose time is from another clock is kept for the whole leave, though the press has a time', () => {
    const k = faded();
    expect(k.down({ pointerId: 12, ...on, made: 1.7e12, now: 1700 })).toBe(true);
    k.left();
    k.frame(1800);
    k.frame(1820);
    expect(k.down({ pointerId: 13, ...on, made: 1.7e12, now: 1830 })).toBe(false);
  });
});
