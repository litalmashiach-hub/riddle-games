/**
 * Makes floating labels give each other room.
 *
 * Each label wants to sit at its own spot (above its character). When characters stand close
 * together, those spots overlap and the labels can't be read. `spreadLabels` moves labels just far
 * enough that none overlaps another: usually one steps up above its neighbour.
 *
 * Pure numbers, in screen pixels: no DOM, no three.js. `useLabelSpread` feeds it and applies the result.
 * The same two files live in each level that needs them (levels may not share code outside packages).
 */
/** A label's box at the spot it wants, in screen pixels. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Offset {
  dx: number;
  dy: number;
}

/**
 * A label's box grown by `reach` on each side: room for a band drawn round it outside its own box,
 * such as Hint's (`hintLabelReach` in @riddle/props). The band takes no room in the page, so the labels
 * round it are only kept clear of it if its box is grown first. Its middle stays where it is.
 */
export function withReach(box: LabelBox, reach: { x: number; y: number }): LabelBox {
  return { x: box.x - reach.x, y: box.y - reach.y, w: box.w + 2 * reach.x, h: box.h + 2 * reach.y };
}

/**
 * Clear space kept between two labels: 7 here, so that 6 is left as drawn (level 5's name tags keep 6). At 3 pixels
 * the eight name labels on a bank read as one heap. One more pixel is kept since each place is rounded to a whole
 * pixel and a box is only measured again when it has moved by a pixel: either can take up to half a pixel from each
 * side of a gap.
 */
export const LABEL_GAP = 7;

/**
 * Clear space kept between a label and an obstacle (another person's figure): 3 pixels, as level 5 keeps. The
 * figures' boxes are drawn tight round each person; a wider margin there pushes a label down onto its own person's
 * head where people stand close (as it did Pip's tag in level 5 on a small iPhone).
 */
export const OBSTACLE_GAP = 3;

/**
 * Something drawn on the screen that labels should stand clear of, like a character's body: a label
 * drawn over it would take the touches meant for it. `owner` is the index of the label that may cover
 * it (a character's own label sits over their head).
 */
export interface Obstacle {
  box: LabelBox;
  /** The label that may cover it, or the labels (the riders on the raft may stand their labels over the raft). */
  owner?: number | readonly number[];
  /**
   * A thing rather than a person, like Mom's parasol or the raft: a label keeps off it where it can find a place clear
   * of it and of every person, and else lets it be, sooner than the people (whose figures take the taps a label
   * lying over them would steal).
   */
  soft?: boolean;
}

export interface SpreadOptions {
  /** Clear space between two labels. */
  gap?: number;
  /** Clear space between a label and an obstacle; the same as `gap` if not given. */
  obstacleGap?: number;
  obstacles?: Obstacle[];
}

const overlaps = (ax: number, ay: number, a: LabelBox, bx: number, by: number, b: LabelBox, gap: number) =>
  ax < bx + b.w + gap && bx < ax + a.w + gap && ay < by + b.h + gap && by < ay + a.h + gap;

const owns = (o: Obstacle, i: number) => (typeof o.owner === 'number' ? o.owner === i : !!o.owner?.includes(i));

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));

/** Moving a label down puts it on its own character's face, so that costs the most; up is cheapest. */
const cost = (dx: number, dy: number) => Math.abs(dx) * 1.3 + (dy < 0 ? -dy : dy * 2.5);

/**
 * Where to move each label so that none overlaps another and all stay inside `bounds`.
 *
 * Labels also keep off every obstacle they don't own. Where a label can find no such place on the
 * screen, it keeps off the obstacles that aren't `soft` (the people), and where it can't do that either, it only
 * keeps off the other labels, as if there were no obstacles.
 *
 * Labels lower on the screen (nearer the camera) are placed first and keep their spot; each later one
 * takes the nearest free place beside or above those already placed. `previous` is the last answer:
 * a label stays where it was when that is still nearly as good, so labels don't hop about as
 * characters walk.
 */
export function spreadLabels(boxes: LabelBox[], bounds: Bounds, previous: (Offset | undefined)[] = [], { gap = LABEL_GAP, obstacleGap = gap, obstacles = [] }: SpreadOptions = {}): Offset[] {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[b].y + boxes[b].h - (boxes[a].y + boxes[a].h) || a - b);
  const out: Offset[] = boxes.map(() => ({ dx: 0, dy: 0 }));
  const placed: { x: number; y: number; box: LabelBox }[] = [];

  for (const i of order) {
    const b = boxes[i];
    const maxX = bounds.right - b.w;
    const maxY = bounds.bottom - b.h;
    const xs = [clamp(b.x, bounds.left, maxX)];
    const ys = [clamp(b.y, bounds.top, maxY)];
    for (const p of placed) {
      xs.push(p.x - gap - b.w, p.x + p.box.w + gap);
      ys.push(p.y - gap - b.h, p.y + p.box.h + gap);
    }
    const others = obstacles.filter((o) => !owns(o, i));
    const blocks = others.filter((o) => !o.soft).map((o) => o.box);
    const things = others.filter((o) => o.soft).map((o) => o.box);
    for (const o of [...blocks, ...things]) {
      xs.push(o.x - obstacleGap - b.w, o.x + o.w + obstacleGap);
      ys.push(o.y - obstacleGap - b.h, o.y + o.h + obstacleGap);
    }
    const prev = previous[i];
    if (prev) {
      xs.push(b.x + prev.dx);
      ys.push(b.y + prev.dy);
    }

    // Best place clear of labels and all obstacles, best place clear of labels and people, and best place clear of
    // labels alone.
    let best: { x: number; y: number; c: number } | null = null;
    let good: { x: number; y: number; c: number } | null = null;
    let fallback: { x: number; y: number; c: number } | null = null;
    for (const x of xs) {
      if (x < bounds.left - 0.5 || x > maxX + 0.5) continue;
      for (const y of ys) {
        if (y < bounds.top - 0.5 || y > maxY + 0.5) continue;
        if (placed.some((p) => overlaps(x, y, b, p.x, p.y, p.box, gap - 0.01))) continue;
        let c = cost(x - b.x, y - b.y);
        // Staying put is worth a little, so two nearly equal places don't trade back and forth.
        if (prev && Math.abs(x - b.x - prev.dx) < 2 && Math.abs(y - b.y - prev.dy) < 2) c = c * 0.8 - 2;
        if (!fallback || c < fallback.c) fallback = { x, y, c };
        if (blocks.some((o) => overlaps(x, y, b, o.x, o.y, o, obstacleGap - 0.01))) continue;
        if (!good || c < good.c) good = { x, y, c };
        if (things.some((o) => overlaps(x, y, b, o.x, o.y, o, obstacleGap - 0.01))) continue;
        if (!best || c < best.c) best = { x, y, c };
      }
    }
    best ??= good ?? fallback;
    // No free place at all (far more labels than screen): leave it where it wants to be.
    const at = best ?? { x: xs[0], y: ys[0] };
    out[i] = { dx: at.x - b.x, dy: at.y - b.y };
    placed.push({ x: at.x, y: at.y, box: b });
  }
  return out;
}

/** The clear space between two boxes, in pixels: the larger of the gaps across and down, under 0 where they overlap. */
export function clearance(a: LabelBox, b: LabelBox): number {
  return Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
}

/**
 * How much of a label to draw (0 to 1) while its person is on the move and it passes labels that stand still: all of
 * it `from` pixels or more clear of the nearest, none of it `none` pixels or nearer, and in between in proportion.
 * So as drawn it never touches another, and it fades and comes back without a jump.
 */
export function fadeNear(box: LabelBox, still: LabelBox[], from: number, none: number): number {
  let near = Infinity;
  for (const o of still) near = Math.min(near, clearance(box, o));
  return Math.min(1, Math.max(0, (near - none) / (from - none)));
}
