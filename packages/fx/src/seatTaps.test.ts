import { describe, expect, it } from 'vitest';
import { PRESS_SLOP } from './pressOnLift';
import { madeAt, SEAT_SETTLE_MS, SeatTaps, sceneTap, type SceneTap } from './seatTaps';

const tap = (at: number, x = 300, y = 200): SceneTap => ({ at, x, y });

describe('a quick second tap on a figure that has just boarded', () => {
  it('is let go at the gaps of a fast double tap, 80, 200 and 400 ms: the figure stays aboard', () => {
    const taps = new SeatTaps<string>();
    taps.seated('wolf', tap(1000));
    expect(taps.sameTouch('wolf', true, tap(1080))).toBe(true);
    expect(taps.sameTouch('wolf', true, tap(1200))).toBe(true);
    expect(taps.sameTouch('wolf', true, tap(1400))).toBe(true);
  });

  it('takes the figure out once the tap that seated it is about half a second old, as a calm tap', () => {
    const taps = new SeatTaps<string>();
    taps.seated('wolf', tap(1000));
    expect(SEAT_SETTLE_MS).toBe(500);
    expect(taps.sameTouch('wolf', true, tap(1000 + SEAT_SETTLE_MS - 1))).toBe(true);
    expect(taps.sameTouch('wolf', true, tap(1000 + SEAT_SETTLE_MS))).toBe(false);
    expect(taps.sameTouch('wolf', true, tap(1650))).toBe(false);
  });

  it('is judged by when the finger made it, not when a busy page got round to it', () => {
    // Made 200 ms after the first, handed to the game 2 s later: still the same touch.
    const taps = new SeatTaps<string>();
    taps.seated('wolf', tap(1000));
    expect(taps.sameTouch('wolf', true, tap(1200))).toBe(true);
  });

  it('on the same figure, after something else took it out (Undo), seats it as usual', () => {
    const taps = new SeatTaps<string>();
    taps.seated('goat', tap(1000));
    expect(taps.sameTouch('goat', false, tap(1100))).toBe(false);
  });

  it('that lands where the first one did, on the figure behind, is let go: the one meant stays the only one aboard', () => {
    const taps = new SeatTaps<string>();
    taps.seated('mrCoral', tap(1000, 227, 173));
    expect(taps.sameTouch('mrTeal', false, tap(1200, 227, 173))).toBe(true);
    expect(taps.sameTouch('mrTeal', false, tap(1200, 227 + PRESS_SLOP * 0.7, 173 + PRESS_SLOP * 0.7))).toBe(true);
  });

  it('on another figure somewhere else is a second rider, seated as usual however quick', () => {
    const taps = new SeatTaps<string>();
    taps.seated('mrCoral', tap(1000, 227, 173));
    expect(taps.sameTouch('mrsCoral', false, tap(1080, 260, 175))).toBe(false);
    // And on the same spot once half a second has gone.
    expect(taps.sameTouch('mrTeal', false, tap(1500, 227, 173))).toBe(false);
  });

  it('times from the newest seating: the second rider of a pair too', () => {
    const taps = new SeatTaps<string>();
    taps.seated('guard', tap(1000, 100, 100));
    taps.seated('thief', tap(1900, 200, 100));
    expect(taps.sameTouch('thief', true, tap(1980, 200, 100))).toBe(true);
    expect(taps.sameTouch('guard', true, tap(1980, 100, 100))).toBe(false);
  });

  it('from a press with no finger (VoiceOver, a switch, a key) is meant, and acts as usual', () => {
    const taps = new SeatTaps<string>();
    taps.seated('sonA', tap(performance.now()));
    expect(taps.sameTouch('sonA', true)).toBe(false);
    expect(taps.sameTouch('sonB', false)).toBe(false);
  });

  it('with no place known is judged by figure and time alone', () => {
    const taps = new SeatTaps<string>();
    taps.seated('sonA', tap(1000));
    expect(taps.sameTouch('sonB', false, { at: 1100, x: NaN, y: NaN })).toBe(false);
    expect(taps.sameTouch('sonA', true, { at: 1100, x: NaN, y: NaN })).toBe(true);
  });

  it('stamped before the tap that seated (whose stamp came late) is the same burst of touches', () => {
    const taps = new SeatTaps<string>();
    taps.seated('wolf', tap(1600));
    expect(taps.sameTouch('wolf', true, tap(1120))).toBe(true);
    expect(taps.sameTouch('wolf', true, tap(1000))).toBe(false);
  });

  it('lets a tap through before any seating', () => {
    expect(new SeatTaps<string>().sameTouch('wolf', true, tap(1000))).toBe(false);
  });
});

describe('a quick second tap that lands on the boat behind a figure that has just hopped in', () => {
  it('is let go at 80, 200 and 400 ms: the boat does not set off with the figure', () => {
    const taps = new SeatTaps<string>();
    taps.seated('guardian', tap(1000));
    for (const gap of [80, 200, 400]) expect(taps.onBoat(tap(1000 + gap))).toBe(true);
  });

  it('sets off once the seating tap is about half a second old, or from somewhere else, as a calm tap', () => {
    const taps = new SeatTaps<string>();
    taps.seated('guardian', tap(1000));
    expect(taps.onBoat(tap(1000 + SEAT_SETTLE_MS))).toBe(false);
    expect(taps.onBoat({ at: 1100, x: 400, y: 120 })).toBe(false);
  });

  it('sets off from a press with no finger, before any seating, or after a seating with no finger', () => {
    const taps = new SeatTaps<string>();
    expect(taps.onBoat(tap(1000))).toBe(false);
    taps.seated('guardian', tap(1000));
    expect(taps.onBoat()).toBe(false);
    taps.seated('explorer');
    expect(taps.onBoat(tap(performance.now()))).toBe(false);
  });
});

describe("an event's own time", () => {
  it('is its time stamp on the page clock', () => {
    expect(madeAt({ timeStamp: 1234.5 }, 2000)).toBe(1234.5);
    expect(sceneTap({ timeStamp: 1.5, clientX: 10, clientY: 20 })).toEqual({ at: 1.5, x: 10, y: 20 });
  });

  it('is the moment it is handled when its stamp is on another clock or missing', () => {
    expect(madeAt({ timeStamp: 1.7e12 }, 2000)).toBe(2000);
    expect(madeAt({ timeStamp: 0 }, 2000)).toBe(2000);
  });
});
