import { describe, expect, it } from 'vitest';
import { LABEL_GAP, OBSTACLE_GAP, slideLabels, spreadLabels, type LabelBox } from './labelSpread';

const BOUNDS = { left: 6, top: 6, right: 661, bottom: 369 };

function overlap(a: LabelBox, b: LabelBox) {
  const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ix > 0 && iy > 0;
}
const moved = (boxes: LabelBox[], bounds = BOUNDS) => {
  const out = spreadLabels(boxes, bounds);
  return boxes.map((b, i) => ({ ...b, x: b.x + out[i].dx, y: b.y + out[i].dy }));
};
const noneOverlap = (boxes: LabelBox[]) => boxes.every((a, i) => boxes.every((b, j) => i >= j || !overlap(a, b)));

describe('spreadLabels', () => {
  it('leaves labels alone when they already have room', () => {
    const boxes = [
      { x: 50, y: 100, w: 80, h: 18 },
      { x: 200, y: 100, w: 80, h: 18 },
    ];
    expect(spreadLabels(boxes, BOUNDS)).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
  });

  it('keeps the nearer label in place and lifts the other one clear of it', () => {
    const boxes = [
      { x: 100, y: 100, w: 80, h: 18 },
      { x: 110, y: 108, w: 80, h: 18 },
    ];
    const out = spreadLabels(boxes, BOUNDS);
    expect(out[1]).toEqual({ dx: 0, dy: 0 });
    expect(out[0]).toEqual({ dx: 0, dy: 108 - LABEL_GAP - 18 - 100 });
  });

  it('untangles a tight group, like five travellers on one small island', () => {
    const boxes = [0, 1, 2, 3, 4].map((i) => ({ x: 100 + i * 9, y: 120 + ((i * 7) % 11), w: 70, h: 21 }));
    expect(noneOverlap(boxes)).toBe(false);
    expect(noneOverlap(moved(boxes))).toBe(true);
  });

  it('keeps every label on the screen', () => {
    const boxes = [
      { x: -20, y: 2, w: 110, h: 18 },
      { x: -10, y: 4, w: 110, h: 18 },
      { x: 600, y: 360, w: 110, h: 18 },
    ];
    const after = moved(boxes);
    expect(noneOverlap(after)).toBe(true);
    for (const b of after) {
      expect(b.x).toBeGreaterThanOrEqual(BOUNDS.left);
      expect(b.y).toBeGreaterThanOrEqual(BOUNDS.top);
      expect(b.x + b.w).toBeLessThanOrEqual(BOUNDS.right);
      expect(b.y + b.h).toBeLessThanOrEqual(BOUNDS.bottom);
    }
  });

  it('keeps a label where it was when that place is still free', () => {
    const boxes = [
      { x: 100, y: 100, w: 80, h: 18 },
      { x: 110, y: 108, w: 80, h: 18 },
    ];
    const first = spreadLabels(boxes, BOUNDS);
    // The characters shift a little; the answer should not flip to a different arrangement.
    const nudged = [boxes[0], { ...boxes[1], x: 112 }];
    expect(spreadLabels(nudged, BOUNDS, first)[0]).toEqual(first[0]);
  });

  it("keeps a label off another character's figure, but not off its own", () => {
    const boxes = [
      { x: 100, y: 100, w: 80, h: 18 },
      { x: 300, y: 100, w: 80, h: 18 },
    ];
    // A figure under label 0's spot, owned by label 1; and label 0's own figure, just below its spot.
    const obstacles = [
      { box: { x: 120, y: 95, w: 30, h: 60 }, owner: 1 },
      { box: { x: 125, y: 110, w: 30, h: 60 }, owner: 0 },
    ];
    const out = spreadLabels(boxes, BOUNDS, [], { obstacles });
    const at = { ...boxes[0], x: boxes[0].x + out[0].dx, y: boxes[0].y + out[0].dy };
    expect(overlap(at, obstacles[0].box)).toBe(false);
    expect(Math.hypot(out[0].dx, out[0].dy)).toBeLessThan(40);
    expect(out[1]).toEqual({ dx: 0, dy: 0 });
  });

  it('still keeps labels apart when no place clears the figures', () => {
    const bounds = { left: 0, top: 0, right: 200, bottom: 60 };
    const boxes = [
      { x: 20, y: 20, w: 80, h: 18 },
      { x: 30, y: 24, w: 80, h: 18 },
    ];
    const out = spreadLabels(boxes, bounds, [], { obstacles: [{ box: { x: 0, y: 0, w: 200, h: 60 } }] });
    const after = boxes.map((b, i) => ({ ...b, x: b.x + out[i].dx, y: b.y + out[i].dy }));
    expect(noneOverlap(after)).toBe(true);
  });
  it('keeps the badges 6 pixels apart as drawn, and only 3 from a figure, so a badge is not pushed onto its own head', () => {
    // One pixel over the 6 that shows: places are rounded to whole pixels, and a box is measured again only once it
    // has moved by a pixel. Below 6 the badges on an island read as one crowded heap on an iPad.
    expect(LABEL_GAP).toBe(7);
    expect(OBSTACLE_GAP).toBe(3);
    // A badge 4 pixels under another traveller's figure: clear by the obstacle gap, so it stays at its own spot.
    const tag = { x: 133, y: 176, w: 69, h: 22 };
    const figure = { box: { x: 120, y: 150, w: 30, h: 22 } };
    expect(spreadLabels([tag], BOUNDS, [], { obstacles: [figure], obstacleGap: OBSTACLE_GAP })).toEqual([{ dx: 0, dy: 0 }]);
    // Five badges on one small island, as on an iPad at the start: every pair keeps 6 or more, after rounding.
    const boxes = [0, 1, 2, 3, 4].map((i) => ({ x: 100 + i * 23.4, y: 120 + ((i * 7) % 11) + 0.4, w: 72.6, h: 21 }));
    const out = spreadLabels(boxes, BOUNDS, [], { obstacleGap: OBSTACLE_GAP }).map((o) => ({ dx: Math.round(o.dx), dy: Math.round(o.dy) }));
    const placed = boxes.map((b, i) => ({ ...b, x: b.x + out[i].dx, y: b.y + out[i].dy }));
    for (const [i, a] of placed.entries())
      for (const b of placed.slice(i + 1)) {
        const apart = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
        expect(apart).toBeGreaterThanOrEqual(6);
      }
  });

  it("keeps a badge off its own traveller's face where the figure behind would move it down", () => {
    // Zip's badge, with Tuk standing just behind him (Tuk's figure where the badge wants to be). Zip's own figure
    // up to the top of his head is his; below that (his face) nobody's, so his badge keeps off it too.
    const zip = { x: 200, y: 100, w: 70, h: 21 };
    const tukFigure = { box: { x: 180, y: 92, w: 100, h: 26 }, owner: 1 };
    // And someone further back, over Tuk.
    const behind = { box: { x: 180, y: 40, w: 100, h: 52 }, owner: 1 };
    const zipHead = { box: { x: 205, y: 124, w: 50, h: 70 }, owner: 0 };
    const zipFace = { box: { x: 205, y: 132, w: 50, h: 62 } };
    const tuk = { x: 400, y: 300, w: 70, h: 21 };
    const without = spreadLabels([zip, tuk], BOUNDS, [], { obstacles: [tukFigure, behind, zipHead], obstacleGap: OBSTACLE_GAP })[0];
    const withFace = spreadLabels([zip, tuk], BOUNDS, [], { obstacles: [tukFigure, behind, zipHead, zipFace], obstacleGap: OBSTACLE_GAP })[0];
    // Without the face kept clear, going down onto the face is the cheapest way off Tuk.
    expect(without.dy).toBeGreaterThan(0);
    expect(zip.y + without.dy + zip.h).toBeGreaterThan(zipFace.box.y);
    // With it, the badge goes up over Tuk instead.
    expect(withFace.dy).toBeLessThan(0);
    expect(zip.y + withFace.dy + zip.h).toBeLessThanOrEqual(tukFigure.box.y - OBSTACLE_GAP);
  });
});

describe('slideLabels', () => {
  const at = (b: LabelBox, o: { dx: number; dy: number }) => ({ ...b, x: b.x + o.dx, y: b.y + o.dy });

  it('slides a label part of the way to its place, and puts it there once it is nearly there', () => {
    const boxes = [{ x: 100, y: 100, w: 80, h: 20 }];
    expect(slideLabels(boxes, [{ dx: 0, dy: 0 }], [{ dx: 0, dy: -40 }], 0.25)).toEqual([{ dx: 0, dy: -10 }]);
    expect(slideLabels(boxes, [{ dx: 0, dy: -39.8 }], [{ dx: 0, dy: -40 }], 0.25)).toEqual([{ dx: 0, dy: -40 }]);
  });

  it('lets two labels slide where their ways stay clear of each other', () => {
    const boxes = [
      { x: 100, y: 100, w: 80, h: 20 },
      { x: 300, y: 100, w: 80, h: 20 },
    ];
    const out = slideLabels(boxes, [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }], [{ dx: 0, dy: -40 }, { dx: 0, dy: 30 }], 0.5);
    expect(out).toEqual([{ dx: 0, dy: -20 }, { dx: 0, dy: 15 }]);
  });

  it('puts two labels trading places straight at their places, so they are never drawn on each other', () => {
    // Two walkers' badges, one above the other, trade places: halfway, both would be drawn at the same height.
    const boxes = [
      { x: 100, y: 100, w: 80, h: 20 },
      { x: 110, y: 100, w: 80, h: 20 },
    ];
    const now = [{ dx: 0, dy: -26 }, { dx: 0, dy: 0 }];
    const target = [{ dx: 0, dy: 0 }, { dx: 0, dy: -26 }];
    const out = slideLabels(boxes, now, target, 0.5);
    expect(out).toEqual(target);
    expect(overlap(at(boxes[0], out[0]), at(boxes[1], out[1]))).toBe(false);
  });

  it('puts a sliding label at its place where its way meets a label that stays still', () => {
    const boxes = [
      { x: 100, y: 100, w: 80, h: 20 },
      { x: 100, y: 60, w: 80, h: 20 },
    ];
    // The second label stands above the first's spot; the first slides up past it, to above it.
    const now = [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }];
    const target = [{ dx: 0, dy: -66 }, { dx: 0, dy: 0 }];
    expect(slideLabels(boxes, now, target, 0.5)).toEqual(target);
  });

  it('puts a third label at its place when another, put at its place, would now meet it', () => {
    const boxes = [
      { x: 100, y: 100, w: 80, h: 20 },
      { x: 100, y: 100, w: 80, h: 20 },
      { x: 100, y: 100, w: 80, h: 20 },
    ];
    const now = [{ dx: 0, dy: 0 }, { dx: 0, dy: -26 }, { dx: 0, dy: -60 }];
    const target = [{ dx: 0, dy: -52 }, { dx: 0, dy: 0 }, { dx: 0, dy: -26 }];
    const out = slideLabels(boxes, now, target, 0.5);
    const drawn = boxes.map((b, i) => at(b, out[i]));
    expect(drawn.every((a, i) => drawn.every((b, j) => i >= j || !overlap(a, b)))).toBe(true);
  });

  it('leaves labels that are already at their places where they are, even if they meet (no room anywhere)', () => {
    const boxes = [
      { x: 100, y: 100, w: 80, h: 20 },
      { x: 110, y: 100, w: 80, h: 20 },
    ];
    const still = [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }];
    expect(slideLabels(boxes, still, still, 0.5)).toEqual(still);
  });
});
