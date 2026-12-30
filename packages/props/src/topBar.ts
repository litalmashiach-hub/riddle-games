import { Vector3, type Camera, type Object3D } from 'three';
import { textGrowth } from '@riddle/fx';
import { useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { HUD_PANEL } from './RefusalMark';

/**
 * The game's top bar, as a level's own words laid over the scene see it (a meter or a clock pinned under the bar).
 *
 * The bar's panels grow with the player's text size (apps/web/src/textSize.ts, docs/larger-text.md): at the largest,
 * on an iPad held sideways, the level's name panel and the move counter reach 30 to 40 points lower than at the
 * standard size. A level that pins something under the bar at a fixed height lets the bar grow over it; it reads the
 * bar's lower edge here instead, and keeps TOP_BAR_GAP below it.
 */

/** The shell's top-bar row (apps/web/src/screens/PlayScreen.tsx): the home button, the level's name, the counter and the round buttons. */
export const TOP_BAR = '[data-top-bar]';

/** Room kept between the top bar and what a level pins under it. */
export const TOP_BAR_GAP = 6;

/**
 * What a level pins under the top bar at a fixed place on the screen: level 5's torch clock and level 12's weighing
 * ledger. The website's "Turn your phone sideways" tip, shown under the bar on an upright phone, steps down below
 * them rather than being drawn under or over them (apps/web/src/tipPlace.ts).
 */
export const UNDER_BAR = '[data-under-bar]';

/** How often the bar is measured again, in milliseconds: it changes only with the screen and the text size. */
const REMEASURE_MS = 250;

/**
 * The lowest edge of the top bar's panels and buttons, in the canvas's pixels (0 where none shows). The bar is the
 * shell's row marked TOP_BAR, and only that row: other HUD panels elsewhere on the screen (the website's "Turn your
 * phone sideways" tip, laid over the scene under the bar) are no part of it. It is measured also while a card hides
 * it, so what keeps below it stays where it is behind the card.
 */
export function topBarBottom(canvas: HTMLCanvasElement) {
  const bar = document.querySelector<HTMLElement>(TOP_BAR);
  if (!bar) return 0;
  const origin = canvas.getBoundingClientRect();
  let bottom = 0;
  for (const e of bar.querySelectorAll<HTMLElement>(`${HUD_PANEL}, button, [role="switch"]`)) {
    const r = e.getBoundingClientRect();
    // A hidden part (the level's name on a phone) has no box.
    if (r.width < 4 || r.height < 4) continue;
    bottom = Math.max(bottom, r.bottom - origin.top);
  }
  return bottom;
}

/**
 * topBarBottom for a `calculatePosition` of drei's <Html>, which runs on every drawn frame: measured on the first
 * call, then at most four times a second.
 */
export function topBarReader(canvas: HTMLCanvasElement) {
  let measuredAt = -Infinity;
  let bottom = 0;
  return () => {
    const now = performance.now();
    if (now - measuredAt > REMEASURE_MS) {
      measuredAt = now;
      bottom = topBarBottom(canvas);
    }
    return bottom;
  };
}

/** The glass panel a bar's buttons sit on (the undo column), kept clear as a whole. */
const BAR_PANEL = '.glass';

/**
 * The shell's own panels and buttons laid over the scene (the top bar, the undo column, Hint), as page boxes: what a
 * level's name labels keep off where they can. At the standard size they seldom reach them; grown with the player's
 * text size (docs/larger-text.md), the labels of a crowd on a bank reached under the undo column on a small iPhone
 * held sideways. A bar's buttons count by their whole panel. A card over the scene and the hint's words (which keep
 * clear of the labels themselves) are left out, and so is everything inside the scene's own layer, `canvas`'s parent.
 */
export function hudBoxes(canvas: HTMLCanvasElement) {
  // The scene's own layer: the canvas and what drei's <Html> puts beside it (the labels, which are buttons, and the
  // scene's go button), in react-three-fiber's outer box. None of that is the shell's.
  const scene = canvas.parentElement?.parentElement ?? canvas.parentElement;
  const out: { x: number; y: number; w: number; h: number }[] = [];
  const seen = new Set<Element>();
  for (const found of document.querySelectorAll<HTMLElement>(`${HUD_PANEL}, button`)) {
    if (scene?.contains(found) || found.closest('[role="dialog"], [data-testid="hint-toast"]')) continue;
    const el = (found.tagName === 'BUTTON' && found.parentElement?.closest<HTMLElement>(BAR_PANEL)) || found;
    if (seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    // Not a screen reader's list, drawn at a pixel's size.
    if (r.width < 8 || r.height < 8) continue;
    out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  return out;
}

/**
 * The hint toast's box while it shows and the words are grown, for a level's label spreading: grown, the tags on a
 * small iPhone reach the bottom of the screen, where the toast stands, and the toast could find no place clear of them
 * all (level 5's at 667 by 375). The toast lifts off the scene's buttons, the tags among them; the tags keep off where
 * it then stands, so the two settle apart. Null when there is none.
 */
export function hintToastBox(): Rect | null {
  if (textGrowth() === 1) return null;
  const toast = document.querySelector<HTMLElement>('[data-testid="hint-toast"]');
  if (!toast) return null;
  const r = toast.getBoundingClientRect();
  if (r.width < 8 || r.height < 8 || getComputedStyle(toast).visibility === 'hidden') return null;
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/**
 * hudBoxes for a level's label spreading, which runs on every drawn frame: measured at most four times a second.
 * Only while the words are grown: at the standard size (and on the website) it gives none, and the labels are
 * placed exactly as they always were. `always`: at every text size (level 1's bubbles, below).
 */
export function hudReader(canvas: HTMLCanvasElement, always = false) {
  let measuredAt = -Infinity;
  let boxes: ReturnType<typeof hudBoxes> = [];
  return () => {
    if (!always && textGrowth() === 1) return [];
    const now = performance.now();
    if (now - measuredAt > REMEASURE_MS) {
      measuredAt = now;
      boxes = hudBoxes(canvas);
    }
    return boxes;
  };
}

type Rect = { x: number; y: number; w: number; h: number };
const meets = (a: Rect, b: Rect, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * Where a readout laid over the scene at a point of it (a meter beside a character, a badge over the board) goes so
 * that it is whole on the screen and clear of the shell's bars and buttons (`hud`, in the same pixels as `at`). Grown
 * with the player's text size (docs/larger-text.md), such a readout reached under the top bar or the undo buttons on a
 * small iPhone held sideways. It moves as little as it can: where it already is clear it stays, else it takes the
 * nearest place just beside one of the things in its way, and where there is none, the nearest place on the screen.
 *
 * `at` is the point the readout is drawn at; `size` its own size; `anchor` where that point lies in it (0.5, 0.5 for
 * its middle). Returns the point to draw it at.
 */
export function clearOfHud(
  at: [number, number],
  size: { w: number; h: number },
  anchor: [number, number],
  view: { width: number; height: number },
  hud: Rect[],
  gap = 6,
  safe: Insets = NO_INSETS,
): [number, number] {
  const { w, h } = size;
  const min = { x: gap + safe.left, y: gap + safe.top };
  const max = { x: Math.max(min.x, view.width - w - gap - safe.right), y: Math.max(min.y, view.height - h - gap - safe.bottom) };
  const clamp = (x: number, y: number) => ({ x: Math.min(max.x, Math.max(min.x, x)), y: Math.min(max.y, Math.max(min.y, y)) });
  const start = { x: at[0] - anchor[0] * w, y: at[1] - anchor[1] * h };
  const free = (r: { x: number; y: number }) => !hud.some((b) => meets({ ...r, w, h }, b, gap));
  const home = clamp(start.x, start.y);
  let best = free(home) ? home : null;
  let bestCost = best ? Math.hypot(best.x - start.x, best.y - start.y) : Infinity;
  if (!best || bestCost > 0.5) {
    // Beside each thing in the way: above, below, left or right of it, keeping the other coordinate; then the same
    // again beside a second thing, for a corner where two meet (the top bar over the undo column).
    const firsts: { x: number; y: number }[] = [home];
    for (const b of hud) {
      firsts.push(clamp(start.x, b.y - gap - h), clamp(start.x, b.y + b.h + gap), clamp(b.x - gap - w, start.y), clamp(b.x + b.w + gap, start.y));
    }
    const tries = [...firsts];
    for (const f of firsts) {
      for (const b of hud) {
        if (!meets({ ...f, w, h }, b, gap)) continue;
        tries.push(clamp(f.x, b.y - gap - h), clamp(f.x, b.y + b.h + gap), clamp(b.x - gap - w, f.y), clamp(b.x + b.w + gap, f.y));
      }
    }
    for (const t of tries) {
      if (!free(t)) continue;
      const cost = Math.hypot(t.x - start.x, t.y - start.y);
      if (cost < bestCost) {
        best = t;
        bestCost = cost;
      }
    }
  }
  const p = best ?? home;
  return [p.x + anchor[0] * w, p.y + anchor[1] * h];
}

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const NO_INSETS: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
let insetProbe: HTMLElement | null = null;

/**
 * The screen's safe area (the Dynamic Island's side, the home indicator), in CSS pixels, as the page's
 * `env(safe-area-inset-*)` gives it: read from a hidden element that wears it as padding.
 */
export function safeInsets(): Insets {
  if (typeof document === 'undefined' || !document.body) return NO_INSETS;
  if (!insetProbe || !insetProbe.isConnected) {
    insetProbe = document.createElement('div');
    insetProbe.setAttribute('aria-hidden', 'true');
    insetProbe.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(insetProbe);
  }
  const c = getComputedStyle(insetProbe);
  return { left: parseFloat(c.paddingLeft) || 0, right: parseFloat(c.paddingRight) || 0, top: parseFloat(c.paddingTop) || 0, bottom: parseFloat(c.paddingBottom) || 0 };
}

/**
 * Where a readout drawn at the point `at` of the canvas goes, clear of the shell's bars and buttons (clearOfHud), for a
 * readout whose element is `box` and whose point lies at `anchor` in it. The shell is measured at most four times a
 * second. At the standard size (and on the website), or before the readout has a size, it stays at `at`. For a level
 * that works out the point itself (level 17's moonset banner, which also moves the board): hudClearPlace projects it.
 * `always`: it keeps clear at the standard size too. At the standard size level 1's "GRRR!", rising with the wolf's
 * leap, touched the move counter for three frames on a small iPhone held sideways (667 by 375).
 */
export function hudClearAt(canvas: HTMLCanvasElement, box: { current: HTMLElement | null }, anchor: [number, number] = [0.5, 0.5], always = false) {
  const hud = hudReader(canvas, always);
  return (at: [number, number], view: { width: number; height: number }): [number, number] => {
    const b = box.current;
    if (!b || b.offsetWidth === 0 || (!always && textGrowth() === 1)) return at;
    const origin = canvas.getBoundingClientRect();
    const boxes = hud().map((r) => ({ x: r.x - origin.left, y: r.y - origin.top, w: r.w, h: r.h }));
    // Inside the safe area too: the screen's own edges, as seen from the canvas.
    const safe = safeInsets();
    const edges = { left: Math.max(0, safe.left - origin.left), top: Math.max(0, safe.top - origin.top), right: Math.max(0, origin.left + view.width - (innerWidth - safe.right)), bottom: Math.max(0, origin.top + view.height - (innerHeight - safe.bottom)) };
    return clearOfHud(at, { w: b.offsetWidth, h: b.offsetHeight }, anchor, view, boxes, 6, edges);
  };
}

/**
 * A drei `<Html>` `calculatePosition` that keeps a readout clear of the shell's bars and buttons (clearOfHud), for a
 * readout drawn with `center` (its middle on its point) or `anchor` given. `box` is the readout's own element; the
 * shell is measured at most four times a second. At the standard size (and on the website) a readout stays exactly
 * where it always was, unless `always` (hudClearAt).
 */
export function hudClearPlace(canvas: HTMLCanvasElement, box: { current: HTMLElement | null }, anchor: [number, number] = [0.5, 0.5], always = false) {
  const clear = hudClearAt(canvas, box, anchor, always);
  const point = new Vector3();
  return (el: Object3D, camera: Camera, view: { width: number; height: number }) => {
    point.setFromMatrixPosition(el.matrixWorld).project(camera);
    return clear([((point.x + 1) * view.width) / 2, ((1 - point.y) * view.height) / 2], view);
  };
}

/**
 * For a readout laid over the scene with drei's `<Html>`: a `ref` for its element and a `place` for the `<Html>`'s
 * `calculatePosition`, which keeps it whole on the screen and clear of the shell's bars and buttons while the words are
 * grown (hudClearPlace). `anchor` is where the `<Html>`'s point lies in the readout: its middle for one drawn `center`.
 */
export function useHudClear<T extends HTMLElement>(anchorX = 0.5, anchorY = 0.5) {
  const canvas = useThree((s) => s.gl.domElement);
  const ref = useRef<T>(null);
  const place = useMemo(() => hudClearPlace(canvas, ref, [anchorX, anchorY]), [canvas, anchorX, anchorY]);
  return { ref, place };
}
