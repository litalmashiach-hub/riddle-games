import { createSession } from '@riddle/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import level from './index';
import { crossingMinutes, type Explorer, type Move } from './rules';

/** The longest crossing, Grandpa Mo's: the level's longest move. */
const MOVE_MS = level.moveDurationMs;
/** How long the scene draws a crossing (Scene.tsx): a step to the bridge, the walk at the slower one's pace, a step off. */
const crossingMs = (m: Move) => 450 + (800 + crossingMinutes(m) * 170) + 450;

/**
 * The scene takes no tap while a crossing plays. Up to the first update after launch that lock lasted 3.4 s after
 * every crossing, as long as Grandpa Mo's walk, so after Pip's 1-minute walk the labels stood still for 1.5 s and
 * a tap on one picked nobody (2 of 24 label taps at the small iPhone size on the launch version). The lock now ends
 * when the walkers have stepped off the bridge.
 */
describe('level 5: the lock after a crossing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const cross = (...walkers: Explorer[]): Move => ({ walkers });

  it('ends when the walkers step off the bridge, not after the slowest walk', () => {
    const s = createSession(level);
    s.getState().play(cross('pip'));
    expect(s.getState().busy).toBe(true);
    vi.advanceTimersByTime(crossingMs(cross('pip')) - 1);
    expect(s.getState().busy, 'still walking').toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.getState().busy, 'Pip has stepped off the bridge').toBe(false);
    // 1.5 s before the old lock ended, a tap on a label is a move again.
    expect(MOVE_MS - crossingMs(cross('pip'))).toBeGreaterThan(1400);
    s.getState().play(cross('pip'));
    expect(s.getState().moves).toHaveLength(2);
  });

  it('lasts as long as the slower walker of a pair takes', () => {
    const s = createSession(level);
    s.getState().play(cross('pip', 'juno'));
    vi.advanceTimersByTime(crossingMs(cross('juno')) - 1);
    expect(s.getState().busy).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.getState().busy).toBe(false);
  });

  it('after Redo too', () => {
    const s = createSession(level);
    s.getState().play(cross('pip', 'juno'));
    vi.advanceTimersByTime(MOVE_MS);
    s.getState().undo();
    s.getState().redo();
    expect(s.getState().busy).toBe(true);
    vi.advanceTimersByTime(crossingMs(cross('juno')));
    expect(s.getState().busy).toBe(false);
  });

  it("Grandpa Mo's walk keeps the whole lock", () => {
    expect(crossingMs(cross('mo'))).toBe(MOVE_MS);
    const s = createSession(level);
    s.getState().play(cross('pip', 'mo'));
    vi.advanceTimersByTime(MOVE_MS - 1);
    expect(s.getState().busy).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.getState().busy).toBe(false);
  });

  it('a crossing that ends the level keeps the full lock, so the win and the loss play out as before', () => {
    // A win: the shortest one, last crossing Pip and Juno (2 minutes).
    const win = createSession(level);
    for (const m of [cross('pip', 'juno'), cross('pip'), cross('bram', 'mo'), cross('juno')]) {
      win.getState().play(m);
      vi.advanceTimersByTime(MOVE_MS);
    }
    win.getState().play(cross('pip', 'juno'));
    expect(win.getState().status.kind).toBe('won');
    vi.advanceTimersByTime(MOVE_MS - 1);
    expect(win.getState().busy).toBe(true);
    vi.advanceTimersByTime(1);
    expect(win.getState().busy).toBe(false);
    vi.advanceTimersByTime(level.endDelayMs! - 1);
    expect(win.getState().ended).toBe(false);
    vi.advanceTimersByTime(1);
    expect(win.getState().ended).toBe(true);

    // A loss: the torch dies on Bram and Juno's walk (20 minutes), a 5-minute crossing.
    const loss = createSession(level);
    for (const m of [cross('bram', 'mo'), cross('bram')]) {
      loss.getState().play(m);
      vi.advanceTimersByTime(MOVE_MS);
    }
    loss.getState().play(cross('bram', 'juno'));
    expect(loss.getState().status.kind).toBe('lost');
    vi.advanceTimersByTime(MOVE_MS - 1);
    expect(loss.getState().busy).toBe(true);
    vi.advanceTimersByTime(1);
    expect(loss.getState().busy).toBe(false);
  });
});
