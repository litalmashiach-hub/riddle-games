import { HUD_PANEL } from './RefusalMark';

/**
 * The game's top bar, as a level's own words laid over the scene see it (a meter or a clock pinned under the bar).
 *
 * The bar's panels grow with the player's text size (apps/web/src/textSize.ts, docs/larger-text.md): at the largest,
 * on an iPad held sideways, the level's name panel and the move counter reach 30 to 40 points lower than at the
 * standard size. A level that pins something under the bar at a fixed height lets the bar grow over it; it reads the
 * bar's lower edge here instead, and keeps TOP_BAR_GAP below it.
 */

/** Room kept between the top bar and what a level pins under it. */
export const TOP_BAR_GAP = 6;

/** How often the bar is measured again, in milliseconds: it changes only with the screen and the text size. */
const REMEASURE_MS = 250;

/**
 * The lowest edge of the top bar's panels and buttons, in the canvas's pixels (0 where none shows). The bar is the
 * shell's row that holds its HUD panels (`data-hud-panel`: the move counter and the level's name). It is measured
 * also while a card hides it, so what keeps below it stays where it is behind the card.
 */
export function topBarBottom(canvas: HTMLCanvasElement) {
  const layer = canvas.parentElement;
  const panels = [...document.querySelectorAll<HTMLElement>(HUD_PANEL)].filter((p) => !layer?.contains(p));
  let bar = panels[0]?.parentElement ?? null;
  while (bar && !panels.every((p) => bar!.contains(p))) bar = bar.parentElement;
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
