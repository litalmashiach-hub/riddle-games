import { describe, expect, it } from 'vitest';
import { legEnd } from './motion';

describe('legEnd: when the next leg of a path counts from', () => {
  it('is the frame the leg ended in, for a path that is not kept to the clock', () => {
    expect(legEnd(false, 1000, { durationMs: 400 }, 1463)).toBe(1463);
    expect(legEnd(false, 1000, { durationMs: 400, delayMs: 200 }, 2900)).toBe(2900);
  });

  it('is the moment the leg was due to end, for a path kept to the clock, however late its last frame was drawn', () => {
    expect(legEnd(true, 1000, { durationMs: 400 }, 1463)).toBe(1400);
    expect(legEnd(true, 1000, { durationMs: 400, delayMs: 200 }, 2900)).toBe(1600);
  });

  it('so a crossing and a hop kept to the clock are over when their two times are, whatever the frames', () => {
    // Level 6's rider: 2000 ms on the barge, then a 400 ms hop home, in a move that keeps 2520 ms.
    for (const frame of [16, 33, 85, 110]) {
      for (const late of [0, 40, 700]) {
        // Frames are drawn at late, late + frame, ...; the legs end in the first frame at or after their due time.
        const drawnAtOrAfter = (t: number) => late + Math.ceil(Math.max(0, t - late) / frame) * frame;
        const crossed = legEnd(true, 0, { durationMs: 2000 }, drawnAtOrAfter(2000));
        expect(crossed).toBe(2000);
        const landedBy = drawnAtOrAfter(crossed + 400);
        expect(landedBy, `frames of ${frame} ms, the first ${late} ms late`).toBeLessThan(2520);
        // Counted from the frames instead, the same hop ends after the busy time once the first frame is late.
        const unclocked = legEnd(false, late, { durationMs: 2000 }, drawnAtOrAfter(late + 2000));
        if (late >= 700) expect(unclocked + 400).toBeGreaterThan(2520);
      }
    }
  });

  it('never counts from a moment still to come', () => {
    expect(legEnd(true, 1000, { durationMs: 400 }, 1200)).toBe(1200);
  });

  it('counts a leg with no length as one millisecond, as the path does', () => {
    expect(legEnd(true, 1000, { durationMs: 0 }, 5000)).toBe(1001);
  });
});
