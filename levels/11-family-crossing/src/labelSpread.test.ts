import { hintLabelReach } from '@riddle/props';
import { describe, expect, it } from 'vitest';
import { clearance, fadeNear, LABEL_GAP, OBSTACLE_GAP, spreadLabels, withReach, type LabelBox } from './labelSpread';

const bounds = { left: 6, top: 6, right: 846, bottom: 387 };
const apart = (a: LabelBox, b: LabelBox) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
const moved = (b: LabelBox, o: { dx: number; dy: number }) => ({ ...b, x: b.x + o.dx, y: b.y + o.dy });
const hinted = (b: LabelBox) => withReach(b, hintLabelReach(b.w, b.h));

/**
 * Level 11's Thief and Guard: two short labels that want to stand side by side above two figures who stand
 * close together, as on a phone held sideways. With Hint up both wear the gold band.
 */
const thief: LabelBox = { x: 300, y: 60, w: 38, h: 15 };
const guard: LabelBox = { x: 341, y: 60, w: 42, h: 15 };

describe("level 11's labels and Hint's band", () => {
  it('without the band counted, two banded labels side by side have touching bands (the fault)', () => {
    const out = spreadLabels([thief, guard], bounds);
    const [a, b] = [moved(hinted(thief), out[0]), moved(hinted(guard), out[1])];
    expect(apart(a, b)).toBe(false);
  });

  it('with the band counted, the bands stand apart, with the usual gap between them', () => {
    const boxes = [hinted(thief), hinted(guard)];
    const out = spreadLabels(boxes, bounds);
    const [a, b] = [moved(boxes[0], out[0]), moved(boxes[1], out[1])];
    expect(apart(a, b)).toBe(true);
    const gap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
    expect(gap).toBeGreaterThanOrEqual(LABEL_GAP - 0.01);
  });

  it('a banded label keeps clear of a plain neighbour, and the labels themselves never overlap', () => {
    const mom: LabelBox = { x: 318, y: 78, w: 40, h: 15 };
    const boxes = [hinted(thief), hinted(guard), mom];
    const out = spreadLabels(boxes, bounds);
    const placed = boxes.map((b, i) => moved(b, out[i]));
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) expect(apart(placed[i], placed[j]), `${i} and ${j}`).toBe(true);
    // The band's middle is the label's middle: growing the box moves nothing by itself.
    expect(hinted(thief).x + hinted(thief).w / 2).toBeCloseTo(thief.x + thief.w / 2);
  });
});

describe("level 11's labels and the figures", () => {
  it('keeps the labels 6 pixels apart as drawn (7 in the sums, for rounding)', () => {
    expect(LABEL_GAP).toBe(7);
    expect(OBSTACLE_GAP).toBe(3);
    // Eight labels over eight people on one bank, as on a small iPhone: every pair keeps 6 or more after rounding.
    const widths = [40, 36, 30, 30, 58, 58, 44, 38];
    const boxes = widths.map((w, i) => ({ x: 140 + (i % 3) * 17.3, y: 150 + Math.floor(i / 3) * 9.6, w, h: 15 }));
    const out = spreadLabels(boxes, bounds, [], { obstacleGap: OBSTACLE_GAP }).map((o) => ({ dx: Math.round(o.dx), dy: Math.round(o.dy) }));
    const placed = boxes.map((b, i) => moved(b, out[i]));
    for (let i = 0; i < placed.length; i++)
      for (let k = i + 1; k < placed.length; k++) {
        const [a, b] = [placed[i], placed[k]];
        const gap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
        expect(gap, `${i} and ${k}`).toBeGreaterThanOrEqual(6);
      }
  });

  it("keeps a label off the other people's figures, but lets it stand over its own person", () => {
    const dad: LabelBox = { x: 300, y: 100, w: 30, h: 15 };
    const kidBehind = { box: { x: 295, y: 95, w: 26, h: 40 }, owner: 1 };
    const dadFigure = { box: { x: 298, y: 118, w: 34, h: 90 }, owner: 0 };
    const kid: LabelBox = { x: 500, y: 60, w: 30, h: 15 };
    const out = spreadLabels([dad, kid], bounds, [], { obstacles: [kidBehind, dadFigure], obstacleGap: OBSTACLE_GAP });
    const at = moved(dad, out[0]);
    expect(apart(withReach(at, { x: OBSTACLE_GAP - 0.01, y: OBSTACLE_GAP - 0.01 }), kidBehind.box)).toBe(true);
    expect(out[1]).toEqual({ dx: 0, dy: 0 });
    // Over its own figure it stays put; the same figure as another's, it moves off.
    const own = { box: { x: 298, y: 105, w: 34, h: 90 }, owner: 0 };
    expect(spreadLabels([dad, kid], bounds, [], { obstacles: [own], obstacleGap: OBSTACLE_GAP })[0]).toEqual({ dx: 0, dy: 0 });
    const other = spreadLabels([dad, kid], bounds, [], { obstacles: [{ ...own, owner: 1 }], obstacleGap: OBSTACLE_GAP })[0];
    expect(apart(withReach(moved(dad, other), { x: OBSTACLE_GAP - 0.01, y: OBSTACLE_GAP - 0.01 }), own.box)).toBe(true);
  });
});

describe("level 11's labels and the things in the scene (Mom's parasol, the raft)", () => {
  const dad: LabelBox = { x: 300, y: 100, w: 30, h: 15 };
  const kid: LabelBox = { x: 500, y: 60, w: 30, h: 15 };
  const opts = { obstacleGap: OBSTACLE_GAP };

  it('keeps a label off a thing where a place clears the thing and every person', () => {
    const parasol = { box: { x: 295, y: 104, w: 40, h: 14 }, owner: 1, soft: true };
    const out = spreadLabels([dad, kid], bounds, [], { ...opts, obstacles: [parasol] });
    expect(clearance(moved(dad, out[0]), parasol.box)).toBeGreaterThanOrEqual(OBSTACLE_GAP - 0.01);
    // Its owner's label may stand over it.
    expect(spreadLabels([dad, kid], bounds, [], { ...opts, obstacles: [{ ...parasol, owner: 0 }] })[0]).toEqual({ dx: 0, dy: 0 });
  });

  it('lets a thing be, sooner than a person, where no place clears both', () => {
    // A person's figure fills the screen above and beside; the only places off it are over the thing below.
    const person = { box: { x: 6, y: 6, w: 840, h: 112 }, owner: 1 };
    const raft = { box: { x: 6, y: 118, w: 840, h: 269 }, soft: true };
    const out = spreadLabels([dad, kid], bounds, [], { ...opts, obstacles: [person, raft] });
    expect(clearance(moved(dad, out[0]), person.box)).toBeGreaterThanOrEqual(OBSTACLE_GAP - 0.01);
    // As a person, the same box would have left the label to keep off the other labels alone.
    const hard = spreadLabels([dad, kid], bounds, [], { ...opts, obstacles: [person, { ...raft, soft: false }] });
    expect(hard[0]).toEqual({ dx: 0, dy: 0 });
  });

  it('lets several labels stand over one thing (the riders over the raft)', () => {
    const raft = { box: { x: 280, y: 50, w: 260, h: 80 }, owner: [0, 1], soft: true };
    expect(spreadLabels([dad, kid], bounds, [], { ...opts, obstacles: [raft] })).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
    const out = spreadLabels([dad, kid], bounds, [], { ...opts, obstacles: [{ ...raft, owner: [1] }] });
    expect(clearance(moved(dad, out[0]), raft.box)).toBeGreaterThanOrEqual(OBSTACLE_GAP - 0.01);
    expect(out[1]).toEqual({ dx: 0, dy: 0 });
  });
});

describe('a label whose person is on the move fades near the labels that stand still', () => {
  const still: LabelBox = { x: 300, y: 100, w: 40, h: 15 };
  const at = (x: number): LabelBox => ({ x, y: 100, w: 40, h: 15 });

  it('is drawn whole 8 pixels or more clear, and not at all 2 or nearer, so it never touches as drawn', () => {
    expect(fadeNear(at(348), [still], 8, 2)).toBe(1);
    expect(fadeNear(at(400), [still], 8, 2)).toBe(1);
    expect(fadeNear(at(342), [still], 8, 2)).toBe(0);
    expect(fadeNear(at(320), [still], 8, 2)).toBe(0);
    expect(fadeNear(at(345), [still], 8, 2)).toBeCloseTo(0.5);
    expect(fadeNear(at(400), [], 8, 2)).toBe(1);
  });

  it('fades by small steps as it nears, with no jump', () => {
    let last = 1;
    for (let x = 360; x >= 330; x -= 0.5) {
      const v = fadeNear(at(x), [still], 8, 2);
      expect(Math.abs(v - last)).toBeLessThanOrEqual(0.5 / 6 + 1e-9);
      last = v;
    }
  });
});
