import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { advancePath, changedAtFor, legEnd, type PathRun, type PathSegment } from './motion';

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

describe('advancePath: one frame of a path', () => {
  const runOf = (segs: PathSegment[], clocked: boolean, start = 0, from = new THREE.Vector3()): PathRun => ({
    segs,
    start,
    from,
    index: 0,
    started: false,
    clocked,
  });
  /** Legs whose onStart and onEnd write to `log`, so the order they were called in can be read back. */
  const logged = (log: string[], segs: PathSegment[]) =>
    segs.map((s, i) => ({ ...s, onStart: () => log.push(`start ${i}`), onEnd: () => log.push(`end ${i}`) }));
  const at = (obj: THREE.Object3D) => obj.position.toArray().map((v) => Math.round(v * 1000) / 1000);

  it('closes in one late frame every leg of a clocked path that is already due, each callback once and in order', () => {
    const log: string[] = [];
    const obj = new THREE.Object3D();
    const r = runOf(
      logged(log, [
        { to: [1, 0, 0], durationMs: 400 },
        { to: [2, 0, 0], durationMs: 300, delayMs: 100, height: 0.9 },
        { to: [3, 0, 0], durationMs: 200 },
      ]),
      true,
    );
    advancePath(r, obj, 0);
    advancePath(r, obj, 1200); // the three legs were due at 400, 800 and 1000
    expect(r.index).toBe(3);
    expect(at(obj)).toEqual([3, 0, 0]);
    expect(log).toEqual(['start 0', 'end 0', 'start 1', 'end 1', 'start 2', 'end 2']);
    advancePath(r, obj, 1300);
    expect(log).toHaveLength(6);
  });

  it("lands a rider's hop off the boat by its due time after two long frames close together (level 1's shape)", () => {
    // The rider rides the boat for 2000 ms, then hops home in 400 ms: the hop is due at 2400.
    const log: string[] = [];
    const boat = new THREE.Object3D();
    boat.position.set(4, 0, 0);
    const rider = new THREE.Object3D();
    const r = runOf(
      logged(log, [
        { to: [0, 0, 0], follow: { current: boat }, offset: [0.72, 0.05, 0], durationMs: 2000 },
        { to: [6, 0, 1], durationMs: 400, height: 0.9 },
      ]),
      true,
    );
    advancePath(r, rider, 0);
    advancePath(r, rider, 1900); // a long frame, still on the boat
    expect(r.index).toBe(0);
    advancePath(r, rider, 2450); // a second long frame, after both legs were due
    expect(r.index).toBe(2);
    expect(at(rider)).toEqual([6, 0, 1]);
    expect(log).toEqual(['start 0', 'end 0', 'start 1', 'end 1']);
  });

  it('leaves a clocked path mid-leg where the clock says, when the last due leg is still running', () => {
    const obj = new THREE.Object3D();
    const r = runOf([{ to: [1, 0, 0], durationMs: 400 }, { to: [1, 0, 1], durationMs: 1000 }], true);
    advancePath(r, obj, 0);
    advancePath(r, obj, 900); // half way through the second leg
    expect(r.index).toBe(1);
    expect(r.start).toBe(400);
    expect(at(obj)).toEqual([1, 0, 0.5]);
  });

  it("waits out a later leg's own delay, and starts it only once it is due", () => {
    const log: string[] = [];
    const obj = new THREE.Object3D();
    const r = runOf(logged(log, [{ to: [1, 0, 0], durationMs: 400 }, { to: [2, 0, 0], durationMs: 300, delayMs: 500 }]), true);
    advancePath(r, obj, 0);
    advancePath(r, obj, 700); // the second leg starts at 900
    expect(r.index).toBe(1);
    expect(at(obj)).toEqual([1, 0, 0]);
    expect(log).toEqual(['start 0', 'end 0']);
    advancePath(r, obj, 1300);
    expect(r.index).toBe(2);
    expect(log).toEqual(['start 0', 'end 0', 'start 1', 'end 1']);
  });

  it('keeps a path that is not kept to the clock to one leg a frame, the next counted from the frame the last ended in', () => {
    const log: string[] = [];
    const obj = new THREE.Object3D();
    const r = runOf(logged(log, [{ to: [1, 0, 0], durationMs: 400 }, { to: [2, 0, 0], durationMs: 400 }]), false);
    advancePath(r, obj, 0);
    advancePath(r, obj, 5000);
    expect(r.index).toBe(1);
    expect(r.start).toBe(5000);
    expect(at(obj)).toEqual([1, 0, 0]);
    expect(log).toEqual(['start 0', 'end 0']);
    advancePath(r, obj, 5200);
    expect(r.index).toBe(1);
    expect(at(obj)).toEqual([1.5, 0, 0]);
  });
});

describe('changedAtFor: when a changed key counts from (useChangedAt)', () => {
  it('counts the first drawing, and every change without the session\'s stamp, from that drawing', () => {
    expect(changedAtFor(undefined, 500, 900)).toBe(900);
    expect(changedAtFor(100, undefined, 900)).toBe(900);
  });

  it('counts a change the session made since the key last changed from when the session made it, however late it is drawn', () => {
    // A held tap's move: the game locks at 1000; a slow frame of 650 ms comes before the scene draws it.
    expect(changedAtFor(200, 1000, 1650)).toBe(1000);
  });

  it('so too after a drawing of the scene\'s own came between the move and its drawing', () => {
    // Level 4: the lifted disc is let go as the move is made at 1000; the scene draws that (the key changes) at 1003, with
    // the stamp still from the move before (200); then a slow task; then it draws the move at 1650.
    const atLetGo = changedAtFor(200, 200, 1003);
    expect(atLetGo).toBe(1003);
    expect(changedAtFor(200, 1000, 1650)).toBe(1000);
  });

  it('counts a change with no session change since the key last changed (a pick) from its own drawing', () => {
    // The move at 1000 changed the key then; the lift at 3000 is no change of the session's.
    expect(changedAtFor(1000, 1000, 3000)).toBe(3000);
  });

  it('never counts from a moment still to come', () => {
    expect(changedAtFor(200, 1200, 1100)).toBe(1100);
  });
});
