import { describe, expect, it } from 'vitest';
import { DECK_Y, HOME_HOP_HEIGHT, HOME_HOP_MS, homeLeg, seat, slot } from './layout';

describe('level 6: the way home', () => {
  const home = slot('e0', 'L');

  it('does not hop on the spot', () => {
    expect(homeLeg(home, home, false)).toEqual({ to: home, durationMs: 1, height: 0 });
    expect(homeLeg([home[0] + 0.03, home[1], home[2]], home, true)).toEqual({ to: home, durationMs: 1, height: 0 });
    expect(homeLeg(null, home, false)).toEqual({ to: home, durationMs: 1, height: 0 });
  });

  it('hops home from the barge as before', () => {
    expect(homeLeg(seat('L', 'L', 0), home, false)).toEqual({ to: home, durationMs: HOME_HOP_MS, height: HOME_HOP_HEIGHT });
    expect(HOME_HOP_MS).toBe(480);
    expect(HOME_HOP_HEIGHT).toBe(0.7);
  });

  it('stands a rider whose hop was not drawn to its end at home in the next frame, however far they had to go', () => {
    // Their hop was over by the clock before the busy time was, but no frame was drawn in between.
    const landed = { to: home, durationMs: 1, height: 0 };
    expect(homeLeg([home[0], DECK_Y + 0.15, home[2]], home, true)).toEqual(landed);
    expect(homeLeg([home[0] + 0.5, DECK_Y + 0.75, home[2]], home, true)).toEqual(landed);
    expect(homeLeg([home[0] + 6, DECK_Y + 2, home[2]], home, true)).toEqual(landed);
    expect(homeLeg(seat('R', 'L', 0), slot('e0', 'R'), true)).toEqual({ ...landed, to: slot('e0', 'R') });
    // Without `landing`, the same rider would begin a whole new hop, 0.7 high and 480 ms long.
    expect(homeLeg([home[0], DECK_Y + 0.15, home[2]], home, false)).toEqual({ to: home, durationMs: HOME_HOP_MS, height: HOME_HOP_HEIGHT });
  });
});
