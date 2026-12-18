import { describe, expect, it } from 'vitest';
import { HELD_TAPS_MAX, LAST_PRESS_MS, TapQueue, letsHeldTapsGo, offerTap, recentPress, takeHeldTap, tapPointOf, watchPresses, type TapPoint } from './heldTaps';

const playing = (busy = false) => ({ busy, status: { kind: 'playing' } });

describe('held taps', () => {
  it('acts on held taps in the order they were made, one at a time', () => {
    const q = new TapQueue();
    const done: string[] = [];
    q.hold(() => done.push('lift'));
    q.hold(() => done.push('drop'));
    expect(takeHeldTap(q, playing(), false)).toBe(true);
    expect(done).toEqual(['lift']);
    expect(takeHeldTap(q, playing(), false)).toBe(true);
    expect(done).toEqual(['lift', 'drop']);
    expect(takeHeldTap(q, playing(), false)).toBe(false);
    expect(done).toEqual(['lift', 'drop']);
  });

  it('waits while the next move it started still animates', () => {
    const q = new TapQueue();
    const done: string[] = [];
    q.hold(() => done.push('a'));
    q.hold(() => done.push('b'));
    takeHeldTap(q, playing(), false);
    // 'a' started a move: the store is busy before the scene draws it.
    expect(takeHeldTap(q, playing(true), false)).toBe(false);
    expect(done).toEqual(['a']);
    expect(q.size).toBe(1);
    takeHeldTap(q, playing(), false);
    expect(done).toEqual(['a', 'b']);
  });

  it('never acts after the move ended the level, won or lost', () => {
    for (const kind of ['won', 'lost']) {
      const q = new TapQueue();
      let fired = 0;
      q.hold(() => fired++);
      expect(takeHeldTap(q, { busy: false, status: { kind } }, false)).toBe(false);
      expect(fired).toBe(0);
      expect(q.size).toBe(0);
    }
  });

  it('lets held taps go while the rules card or loading curtain covers the scene', () => {
    const q = new TapQueue();
    let fired = 0;
    q.hold(() => fired++);
    takeHeldTap(q, playing(), true);
    takeHeldTap(q, playing(), false);
    expect(fired).toBe(0);
  });

  it('keeps no more than its limit: each tap makes at most one thing happen', () => {
    const q = new TapQueue();
    let fired = 0;
    for (let i = 0; i < HELD_TAPS_MAX; i++) expect(q.hold(() => fired++)).toBe(true);
    expect(q.hold(() => fired++)).toBe(false);
    while (takeHeldTap(q, playing(), false));
    expect(fired).toBe(HELD_TAPS_MAX);
  });

  it('keeps three lift-and-drop moves waiting: six taps', () => {
    // The quick-tap tests in e2e/taps tap four moves, so they no longer fill the line: its length is kept here.
    expect(HELD_TAPS_MAX).toBe(6);
  });

  it('taken() makes the next tap wait for the scene to draw', () => {
    const q = new TapQueue();
    let draws = 0;
    q.redraw = () => draws++;
    q.taken();
    expect(q.settling).toBe(true);
    expect(draws).toBe(1);
  });

  it('clear() drops everything (Undo, Restart, leaving the level)', () => {
    const q = new TapQueue();
    let fired = 0;
    q.hold(() => fired++);
    q.clear();
    expect(q.next()).toBe(false);
    expect(fired).toBe(0);
  });
});

describe('leaving the level', () => {
  it('close() lets held taps go, and none is acted on after, even with the scene drawn and no move running', () => {
    const q = new TapQueue();
    let fired = 0;
    q.hold(() => fired++);
    q.hold(() => fired++);
    q.close();
    expect(q.size).toBe(0);
    expect(takeHeldTap(q, playing(), false)).toBe(false);
    expect(fired).toBe(0);
  });

  it('a closed queue holds no new tap', () => {
    const q = new TapQueue();
    q.close();
    expect(q.hold(() => {})).toBe(false);
    expect(q.size).toBe(0);
  });

  it('a tap held after a move, when Back is pressed before the move ends, is never acted on', () => {
    const q = new TapQueue();
    let fired = 0;
    q.hold(() => fired++);
    // The move still runs: the tap waits.
    expect(takeHeldTap(q, playing(true), false)).toBe(false);
    q.close();
    // The move ends as the level fades out.
    expect(takeHeldTap(q, playing(false), false)).toBe(false);
    expect(fired).toBe(0);
  });
});

describe('a tap acted on, and what it calls', () => {
  it('is firing while a held tap runs, and only then', () => {
    const q = new TapQueue();
    const seen: boolean[] = [];
    q.hold(() => seen.push(q.firing));
    expect(q.firing).toBe(false);
    takeHeldTap(q, playing(), false);
    expect(seen).toEqual([true]);
    expect(q.firing).toBe(false);
  });

  it('a nested fire stays inside the outer one, and a throw still ends it', () => {
    const q = new TapQueue();
    const seen: boolean[] = [];
    q.fire(() => {
      q.fire(() => seen.push(q.firing));
      seen.push(q.firing);
    });
    expect(seen).toEqual([true, true]);
    expect(q.firing).toBe(false);
    expect(() =>
      q.fire(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(q.firing).toBe(false);
  });
});

describe('what lets held taps go, seen in the store', () => {
  const at = (moves: unknown[], future: unknown[] = [], resetCount = 0) => ({ moves, future: future.map((move) => ({ move })), resetCount });
  const a = { id: 'a' };
  const b = { id: 'b' };

  it('Undo, Restart and Redo let them go', () => {
    expect(letsHeldTapsGo(at([a]), at([a, b]))).toBe(true);
    expect(letsHeldTapsGo(at([], [], 1), at([a]))).toBe(true);
    expect(letsHeldTapsGo(at([a, b]), at([a], [b]))).toBe(true);
  });

  it('a move played does not, even right after an Undo', () => {
    expect(letsHeldTapsGo(at([a]), at([]))).toBe(false);
    expect(letsHeldTapsGo(at([a, { id: 'c' }]), at([a], [b]))).toBe(false);
    // The end of a move's animation (busy goes false) changes no move.
    expect(letsHeldTapsGo(at([a]), at([a]))).toBe(false);
  });
});

describe('a tap turned away because the line is full', () => {
  /** A queue that records what its line-full listeners hear, and a "no" sound that counts. */
  const watched = () => {
    const q = new TapQueue();
    const heard: (TapPoint | null)[] = [];
    q.onLineFull((at) => heard.push(at));
    const sound = { denied: 0 };
    const offer = (act: () => void, at: TapPoint | null = { x: 10, y: 20 }) => offerTap(q, act, () => at, () => sound.denied++);
    return { q, heard, sound, offer };
  };

  it('a tap that goes into the line shows no note and plays no sound', () => {
    const { heard, sound, offer } = watched();
    for (let i = 0; i < HELD_TAPS_MAX; i++) expect(offer(() => {})).toBe('held');
    expect(heard).toEqual([]);
    expect(sound.denied).toBe(0);
  });

  it('the first tap past the limit, and each one after, is told once, with where it was made, beside the "no" sound', () => {
    const { q, heard, sound, offer } = watched();
    let fired = 0;
    for (let i = 0; i < HELD_TAPS_MAX; i++) offer(() => fired++, { x: i, y: i });
    expect(offer(() => fired++, { x: 300, y: 120 })).toBe('dropped');
    expect(heard).toEqual([{ x: 300, y: 120 }]);
    expect(sound.denied).toBe(1);
    expect(offer(() => fired++, null)).toBe('dropped');
    expect(heard).toEqual([{ x: 300, y: 120 }, null]);
    expect(sound.denied).toBe(2);
    // The taps turned away are never acted on; the six kept all are.
    while (takeHeldTap(q, playing(), false));
    expect(fired).toBe(HELD_TAPS_MAX);
  });

  it('once a held tap is taken there is room again: the next tap is kept, with no note', () => {
    const { q, heard, offer } = watched();
    for (let i = 0; i <= HELD_TAPS_MAX; i++) offer(() => {});
    expect(heard).toHaveLength(1);
    takeHeldTap(q, playing(), false);
    expect(offer(() => {})).toBe('held');
    expect(heard).toHaveLength(1);
  });

  it('a tap after the player left the level is let go quietly: no note, no sound', () => {
    const { q, heard, sound, offer } = watched();
    for (let i = 0; i < HELD_TAPS_MAX; i++) offer(() => {});
    q.close();
    expect(offer(() => {})).toBe('dropped');
    expect(heard).toEqual([]);
    expect(sound.denied).toBe(0);
  });

  it('where the tap was made is read only when it is turned away', () => {
    const q = new TapQueue();
    let asked = 0;
    const at = () => (asked++, { x: 1, y: 2 });
    for (let i = 0; i < HELD_TAPS_MAX; i++) offerTap(q, () => {}, at, () => {});
    expect(asked).toBe(0);
    offerTap(q, () => {}, at, () => {});
    expect(asked).toBe(1);
  });

  it('a listener that stopped hears nothing more', () => {
    const q = new TapQueue();
    const heard: unknown[] = [];
    const stop = q.onLineFull((at) => heard.push(at));
    q.lineFull({ x: 1, y: 1 });
    stop();
    q.lineFull({ x: 2, y: 2 });
    expect(heard).toEqual([{ x: 1, y: 1 }]);
  });

  it("finds the tap's point in a SceneTap or a pointer event among the handler's arguments, and nowhere else", () => {
    expect(tapPointOf([{ at: 5, x: 30, y: 40 }])).toEqual({ x: 30, y: 40 });
    expect(tapPointOf([2, { clientX: 7, clientY: 8 }])).toEqual({ x: 7, y: 8 });
    // Level 4's pillar, level 15's ice (world points as numbers), level 19's piece and time: no screen point.
    expect(tapPointOf([1])).toBeNull();
    expect(tapPointOf([0.5, 0, -1.2])).toBeNull();
    expect(tapPointOf([3, 1234.5])).toBeNull();
    expect(tapPointOf([{ x: 1, y: 2 }])).toBeNull();
  });
});

describe('the place of a tap handed over with no point (level 4 pillar, level 15 ice, level 18 log, level 19 stone)', () => {
  /** A press as the window hears it. */
  const press = (type: string, clientX: number, clientY: number) => Object.assign(new Event(type), { clientX, clientY });

  it('is the last press, touch or click on the page, kept for a moment only', () => {
    const page = new EventTarget();
    watchPresses(page);
    page.dispatchEvent(press('pointerdown', 120, 80));
    page.dispatchEvent(press('pointerup', 124, 82));
    const now = performance.now();
    expect(recentPress(now)).toEqual({ x: 124, y: 82 });
    expect(recentPress(now + LAST_PRESS_MS + 50), 'a press long gone is no place').toBeNull();
  });

  it('is not taken from a click that no pointer made (a key, VoiceOver), which carries 0, 0', () => {
    const page = new EventTarget();
    watchPresses(page);
    page.dispatchEvent(press('pointerup', 300, 200));
    page.dispatchEvent(press('click', 0, 0));
    expect(recentPress()).toEqual({ x: 300, y: 200 });
    page.dispatchEvent(press('click', 310, 205));
    expect(recentPress()).toEqual({ x: 310, y: 205 });
  });

  it('is heard once per page, however many levels open', () => {
    const page = new EventTarget();
    let added = 0;
    const real = page.addEventListener.bind(page);
    page.addEventListener = ((...a: Parameters<EventTarget['addEventListener']>) => (added++, real(...a))) as EventTarget['addEventListener'];
    watchPresses(page);
    watchPresses(page);
    expect(added).toBe(3);
  });
});
