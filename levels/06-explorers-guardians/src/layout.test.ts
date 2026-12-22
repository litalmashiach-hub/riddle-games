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

  it('lands a rider who is still in the air with no new leap, and soon', () => {
    // The last frame of the rider's hop was not drawn before the busy time ended: a hand's breadth over home.
    const nearly = homeLeg([home[0], DECK_Y + 0.15, home[2]], home, true);
    expect(nearly.height).toBe(0);
    expect(nearly.durationMs).toBeLessThanOrEqual(60);
    // On a slow device, half a hop behind (the simulator play that found the fault drew six frames a second).
    const behind = homeLeg([home[0] + 0.5, DECK_Y + 0.75, home[2]], home, true);
    expect(behind.height).toBe(0);
    expect(behind.durationMs).toBeLessThan(HOME_HOP_MS);
    expect(behind.durationMs).toBeGreaterThan(nearly.durationMs);
    // As it was, the same rider began a whole new hop, 0.7 high and 480 ms long, in front of the guardian behind.
    expect(homeLeg([home[0], DECK_Y + 0.15, home[2]], home, false)).toEqual({ to: home, durationMs: HOME_HOP_MS, height: HOME_HOP_HEIGHT });
  });

  it('never takes longer to land than a hop', () => {
    expect(homeLeg([home[0] + 6, DECK_Y + 2, home[2]], home, true).durationMs).toBe(HOME_HOP_MS);
  });
});
