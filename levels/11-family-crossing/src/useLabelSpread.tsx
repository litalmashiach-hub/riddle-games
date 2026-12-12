import { useFrame, useThree } from '@react-three/fiber';
import { textGrowth } from '@riddle/fx';
import { hintLabelReach, safeInsets } from '@riddle/props';
import { useMemo, type CSSProperties } from 'react';
import { fadeNear, LABEL_GAP, OBSTACLE_GAP, spreadLabels, withReach, type LabelBox, type Offset } from './labelSpread';

/** A length to a quarter of a pixel, for telling whether a label moved. */
const q = (v: number) => Math.round(v * 4) / 4;

/** Space kept free at the screen's edges. */
const EDGE = 6;
/** A label moved further than this from its character gets a thin line back to them. */
const STEM_MIN = 7;
/**
 * A label whose person is on the move (a hop onto the raft or back to the bank) fades as it nears a label that stands
 * still: fully drawn this far from it or further, in pixels, and not drawn at all at `FADE_NONE` or nearer. So it never
 * touches another as drawn, and it neither jumps nor leaves its person to get out of the way.
 */
const FADE_FROM = 8;
const FADE_NONE = 2;
/** How far a person may be drawn from where they come to rest, in pixels, and still count as at rest. */
const AT_REST = 1.5;

interface Entry {
  el: HTMLElement | null;
  ref: (el: HTMLElement | null) => void;
  /** Where the label is drawn now, and where it is heading, relative to its own spot. */
  now: Offset;
  target: Offset;
  /** Not shown on the last frame. */
  fresh: boolean;
  /** Its size when last shown, and whether it wore Hint's band: room is kept for it while it is away (see `spots`). */
  size: { w: number; h: number; reach: boolean } | null;
  /** How much of it is drawn (1 unless its person is on the move and near another label: see `FADE_FROM`). */
  shown: number;
}

/**
 * Something on the screen that labels keep off, like a character's body. `id` is the label that may cover it, or the
 * labels. A `soft` one is a thing, not a person: it is let be sooner than a person where no place clears both (see
 * `spreadLabels`).
 */
export interface LabelObstacle {
  id?: string | readonly string[];
  box: LabelBox;
  soft?: boolean;
}

/** Where each label's middle is drawn at its own spot once its character is at rest, in page pixels: above the head. */
export type LabelSpots = () => Partial<Record<string, { x: number; y: number }>>;

export interface LabelSpread {
  /** Ref for the element wrapped around one label. The same function every time for the same id. */
  ref(id: string): (el: HTMLElement | null) => void;
}

/**
 * Keeps the labels above characters from covering each other.
 *
 * Wrap each label's content in `<div ref={spread.ref(id)}>` and put a `<LabelStem />` inside it.
 * Every frame the labels' boxes are read from the page; when some overlap they slide apart (see
 * `spreadLabels`), and a label that had to move away from its character points back at them.
 * Mark a label that is hidden with `data-off` so that it takes up no room, and one that wears Hint's
 * band with `data-reach`, so that the others keep clear of the band as well as of the label.
 *
 * `obstacles`, read every frame, are screen boxes that labels keep off where they can (see `spreadLabels`):
 * a label drawn over another character would take the touches meant for that character. `gap` is the clear
 * space kept between two labels, and `obstacleGap` between a label and an obstacle.
 *
 * `spots`, read every frame, gives where each label that is to be shown sits at its own spot once its character
 * comes to rest. Each label is placed there, so it rides along with its character as they hop to their place without
 * moving the others; and a label that is away (after a move the labels come back one at a time, over a second or
 * more on a slow phone) keeps its room there, at the size it had when last shown, so the labels already back keep
 * their places as the others come back, and each comes back where it will stay. Without it, each label that came
 * back moved the others on, under a finger aiming at them, and the riders hopping home moved them again.
 */
export function useLabelSpread(obstacles?: () => LabelObstacle[], gap = LABEL_GAP, obstacleGap = OBSTACLE_GAP, spots?: LabelSpots, heads?: LabelSpots): LabelSpread {
  const canvas = useThree((s) => s.gl.domElement);
  const entries = useMemo(() => new Map<string, Entry>(), []);
  const memo = useMemo(() => ({ key: '' }), []);

  useFrame((_, dtRaw) => {
    // Every label to place, in the same order each frame: those shown, and those away whose room is kept (`spots`).
    // `drawn` is where a label that is shown is drawn now, without our own shift: away from its spot while its person moves.
    const items: { e: Entry; id: string; box: LabelBox; shown: boolean; drawn?: LabelBox }[] = [];
    const at = spots?.() ?? {};
    let key = '';
    for (const [id, e] of entries) {
      const el = e.el;
      let item: (typeof items)[number] | null = null;
      if (!el || !el.isConnected || el.dataset.off != null) {
        e.now = { dx: 0, dy: 0 };
        e.fresh = true;
        const spot = at[id];
        if (e.shown !== 1 && el) fade(el, e, 1);
        if (!spot || !e.size) {
          e.target = { dx: 0, dy: 0 };
          continue;
        }
        const own = { x: spot.x - e.size.w / 2, y: spot.y - e.size.h / 2, w: e.size.w, h: e.size.h };
        item = { e, id, box: e.size.reach ? withReach(own, hintLabelReach(own.w, own.h)) : own, shown: false };
      } else {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        // The box as it would be without our own shift, grown by any band drawn round it (`data-reach`): at its own
        // spot where its character comes to rest (`spots`), else where it is drawn.
        const spot = at[id];
        const drawn = { x: r.left - e.now.dx, y: r.top - e.now.dy, w: r.width, h: r.height };
        const own = spot ? { x: spot.x - r.width / 2, y: spot.y - r.height / 2, w: r.width, h: r.height } : drawn;
        const reach = el.dataset.reach != null;
        e.size = { w: own.w, h: own.h, reach };
        item = { e, id, box: reach ? withReach(own, hintLabelReach(own.w, own.h)) : own, shown: true, drawn };
      }
      items.push(item);
      // The same whether the label is shown or away, so a label that comes back where its room was kept moves nobody.
      const b = item.box;
      key += `${id}:${q(b.x)},${q(b.y)},${q(b.w)},${q(b.h)};`;
    }
    const shown = items.filter((t) => t.shown);
    const live = shown.map((t) => t.e);
    const boxes = shown.map((t) => t.box);

    // With no label known yet (none has been shown) there is nothing to place.
    if (items.length === 0) {
      memo.key = '';
      return;
    }
    // While every label is away (during a crossing) their places are still worked out, at the spots where their
    // people will stand once it is over: the labels come back one by one, each put at its place the moment it is in
    // the page (see `ref`), and more than one can come back before the next frame (on a slow phone, or a busy test
    // browser). Worked out only once the first was back, as before, those that came with it stood at their places of
    // before the crossing, one over another, until the next frame (the Guard's over the First daughter's by 26 x 14
    // pixels), and a tap there could pick the wrong person.
    const ids = items.map((t) => t.id);
    const owner = (id: string) => ids.indexOf(id);
    const blocks = (obstacles?.() ?? []).map((o) => ({
      box: o.box,
      owner: o.id == null ? undefined : typeof o.id === 'string' ? owner(o.id) : o.id.map(owner),
      soft: o.soft,
    }));
    for (const { box, soft } of blocks) key += `|${soft ? 's' : ''}${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.w)},${Math.round(box.h)}`;

    // Only work the places out again when a label moved by a quarter of a pixel, or a figure by a pixel, or more. A
    // label's box measured a whole pixel stale (as before) could take up to a pixel from the gap that it keeps.
    if (key !== memo.key) {
      memo.key = key;
      const c = canvas.getBoundingClientRect();
      // Grown with the player's text size, the labels reach the screen's edges: there they keep inside its safe area.
      const safe = textGrowth() > 1 ? safeInsets() : null;
      const bounds = safe
        ? { left: Math.max(c.left, safe.left) + EDGE, top: Math.max(c.top, safe.top) + EDGE, right: Math.min(c.right, innerWidth - safe.right) - EDGE, bottom: Math.min(c.bottom, innerHeight - safe.bottom) - EDGE }
        : { left: c.left + EDGE, top: c.top + EDGE, right: c.right - EDGE, bottom: c.bottom - EDGE };
      const all = items.map((t) => t.box);
      // Worked out again from its own answer until that answer stands (a few rounds at most): each label keeps a place
      // that is still free, but one placed before it can take a better place than last time, and move it on. Done once,
      // a label could change place the next time anything at all moved, even far from it.
      let out = items.map((t) => t.e.target);
      // Grown, the room kept off a figure grows with the words: a figure is boxed flat, so its hat or elbow can reach a
      // little beyond its box, and along a label twice as long that edge covered twice as much of it.
      const keepOff = obstacleGap * Math.max(1, textGrowth());
      for (let round = 0; round < 4; round++) {
        const next = spreadLabels(all, bounds, out, { obstacles: blocks, gap, obstacleGap: keepOff }).map((o) => ({ dx: Math.round(o.dx), dy: Math.round(o.dy) }));
        const same = next.every((o, i) => o.dx === out[i].dx && o.dy === out[i].dy);
        out = next;
        if (same) break;
      }
      // A label that is away keeps its place too, and comes back to it (`fresh`: without sliding).
      items.forEach((t, i) => (t.e.target = out[i]));
    }

    const k = Math.min(1, Math.max(dtRaw, 1e-3) * 14);
    live.forEach((e, i) => {
      const el = e.el!;
      // A label that has just come up starts in its place; after that it slides.
      const step = e.fresh ? 1 : k;
      e.fresh = false;
      let dx = e.now.dx + (e.target.dx - e.now.dx) * step;
      let dy = e.now.dy + (e.target.dy - e.now.dy) * step;
      if (Math.abs(e.target.dx - dx) < 0.3) dx = e.target.dx;
      if (Math.abs(e.target.dy - dy) < 0.3) dy = e.target.dy;
      e.now = { dx, dy };
      el.style.transform = dx || dy ? `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)` : '';

      // The line from the label's edge back to the spot above its character's head.
      const stem = el.querySelector<HTMLElement>('[data-label-stem]');
      if (!stem) return;
      const { w, h } = boxes[i];
      // From the label's centre to a point just under where it would have sat.
      const vx = -dx;
      const vy = -dy + h * 0.5;
      const t = Math.min(vx ? w / 2 / Math.abs(vx) : Infinity, vy ? h / 2 / Math.abs(vy) : Infinity);
      const len = Math.hypot(vx, vy) * (1 - t);
      if (!(t < 1) || len < STEM_MIN) {
        stem.style.opacity = '0';
        return;
      }
      stem.style.opacity = '1';
      stem.style.width = `${len.toFixed(1)}px`;
      // The line goes behind any other label it crosses, so it never strikes through their text.
      const cx = boxes[i].x + dx + w / 2;
      const cy = boxes[i].y + dy + h / 2;
      const d = Math.hypot(vx, vy);
      const cuts: [number, number][] = [];
      live.forEach((o, j) => {
        if (j === i) return;
        const cut = segmentInBox(cx + vx * t, cy + vy * t, (vx / d) * len, (vy / d) * len, {
          x: boxes[j].x + o.now.dx - 2,
          y: boxes[j].y + o.now.dy - 2,
          w: boxes[j].w + 4,
          h: boxes[j].h + 4,
        });
        if (cut) cuts.push(cut);
      });
      stem.style.maskImage = stem.style.webkitMaskImage = cuts.length
        ? cuts
            .map(([a, b]) => `linear-gradient(90deg, #000 ${(a * 100).toFixed(1)}%, transparent ${(a * 100).toFixed(1)}%, transparent ${(b * 100).toFixed(1)}%, #000 ${(b * 100).toFixed(1)}%)`)
            .join(', ')
        : '';
      stem.style.transform = `translate(${(vx * t).toFixed(1)}px, ${(vy * t).toFixed(1)}px) rotate(${Math.atan2(vy, vx).toFixed(3)}rad)`;
    });

    // A label whose person is on the move rides along with them, from where it stood to where it will stand, and can
    // pass over the labels that stand still on the way (on a small iPhone the Guard's label, hopping onto the raft,
    // crossed Dad's by up to 18 pixels). It fades as it nears one, so that as drawn it never touches another; it stays
    // with its person, and no label makes way for it. Once its person is at rest it is drawn whole again.
    const drawnNow = shown.map((t) => {
      const d = t.drawn!;
      return { x: d.x + t.e.now.dx, y: d.y + t.e.now.dy, w: d.w, h: d.h };
    });
    // The page shows where each <Html> put its label on the last frame; `heads` gives where its person is now. A frame
    // can be long on a slow phone (in the test browser a hopping label moved up to 166 pixels from one to the next), so
    // a moving label is judged at both places, and drawn only as much as the nearer to another label allows.
    const here = heads?.() ?? {};
    const headNow = shown.map((t, i) => {
      const hd = here[t.id];
      const a = drawnNow[i];
      return hd ? { ...a, x: hd.x - a.w / 2 + t.e.now.dx, y: hd.y - a.h / 2 + t.e.now.dy } : a;
    });
    // On the move: its person is not yet where they come to rest. Both places are taken from the scene with the same
    // camera, so a pan or a zoom moves nobody's label into fading.
    const moving = shown.map((t) => {
      const spot = at[t.id];
      const hd = here[t.id];
      return !!spot && !!hd && Math.hypot(hd.x - spot.x, hd.y - spot.y) > AT_REST;
    });
    const still = drawnNow.filter((_, j) => !moving[j]);
    shown.forEach((t, i) => {
      const amount = moving[i] ? Math.min(fadeNear(drawnNow[i], still, FADE_FROM, FADE_NONE), fadeNear(headNow[i], still, FADE_FROM, FADE_NONE)) : 1;
      fade(t.e.el!, t.e, amount);
    });
  });

  return useMemo<LabelSpread>(
    () => ({
      ref(id) {
        let e = entries.get(id);
        if (!e) {
          const made: Entry = {
            el: null,
            // A label that drei builds again can report its new element before the old one reports that it
            // has gone, so "gone" is not trusted here: the frame loop checks that the element is on the page.
            ref: (el) => {
              if (!el) return;
              made.el = el;
              // A label that comes back is built by its own root, between frames, and the frame loop places it only
              // on the next frame. Until then it would stand at its own spot, often where another label was moved
              // to make room for it, and a tap there would land on it (a tap inside Mom's label picked the Thief).
              // Its place was kept while it was away, so it is put there at once (the frame loop still checks it).
              const { dx, dy } = made.target;
              made.now = { dx, dy };
              el.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
            },
            now: { dx: 0, dy: 0 },
            target: { dx: 0, dy: 0 },
            fresh: true,
            size: null,
            shown: 1,
          };
          entries.set(id, made);
          e = made;
        }
        return e.ref;
      },
    }),
    [entries],
  );
}

/**
 * Draws `el` at `amount` (0 to 1) of its full strength. Mostly faded (under half), it is marked `data-faded`: a tap
 * on it is no aim at it, and goes to the label or figure the player sees there (see `labelTaps.tsx`).
 */
function fade(el: HTMLElement, e: Entry, amount: number) {
  const v = Math.round(amount * 20) / 20;
  if (v === e.shown) return;
  e.shown = v;
  el.style.opacity = v === 1 ? '' : String(v);
  if (v < 0.5) el.dataset.faded = '';
  else delete el.dataset.faded;
}

/** The part of the line from (x, y) along (dx, dy) that lies inside `box`, as fractions of its length. */
function segmentInBox(x: number, y: number, dx: number, dy: number, box: LabelBox): [number, number] | null {
  let a = 0;
  let b = 1;
  for (const [p, d, lo, hi] of [
    [x, dx, box.x, box.x + box.w],
    [y, dy, box.y, box.y + box.h],
  ]) {
    if (Math.abs(d) < 1e-6) {
      if (p < lo || p > hi) return null;
      continue;
    }
    const t0 = (lo - p) / d;
    const t1 = (hi - p) / d;
    a = Math.max(a, Math.min(t0, t1));
    b = Math.min(b, Math.max(t0, t1));
  }
  return b - a > 0.01 ? [a, b] : null;
}

/** Style for the element that `spread.ref` goes on. */
export const LABEL_WRAP: CSSProperties = { position: 'relative', willChange: 'transform' };

/** The thin line from a moved label back to its character. Drawn by `useLabelSpread`; hidden until needed. */
export function LabelStem({ color = 'rgba(255,255,255,.9)' }: { color?: string }) {
  return (
    <span
      data-label-stem=""
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        height: 2,
        marginTop: -1,
        width: 0,
        borderRadius: 2,
        background: color,
        boxShadow: '0 0 2px rgba(0,0,0,.55)',
        transformOrigin: '0 50%',
        opacity: 0,
        pointerEvents: 'none',
        maskComposite: 'intersect',
        WebkitMaskComposite: 'source-in',
      }}
    />
  );
}
