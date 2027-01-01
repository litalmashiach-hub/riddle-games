import { HUD_PANEL, TOP_BAR, UNDER_BAR } from '@riddle/props';
import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Where the website's "Turn your phone sideways" tip sits. On a phone held upright, the first level of a visit shows
 * it for 4.5 seconds, under the top bar (apps/web/src/screens/PlayScreen.tsx). Level 5's torch clock and level 12's
 * weighing ledger are pinned under the bar too, and at 390 by 844 and 375 by 667 the tip's top lay at 80 pixels, the
 * ledger's from 84 to 202 and the clock's from 92 to 161: the panel was drawn over the tip's words.
 *
 * The panels stay where they are, so nothing the player reads or taps moves under them. The tip steps down instead,
 * to just below the lowest of them that it would meet. Where nothing is pinned there it keeps its own place. It keeps
 * below the top bar too, which grows with the player's text size: at the largest, the move counter reached 15 pixels
 * down over the tip's words.
 *
 * Where no step within its reach (TIP_LOWEST) leaves it clear, it gives way entirely: it is taken away before it is
 * drawn, and kept for the next level. With the words grown, level 12 stands its ledger in a left column that runs from
 * under the top bar to above the undo buttons, beside a right column of buttons, so on a phone held upright no place
 * on the screen is clear for it: beside the left column it lay over Weigh and Name the fake, and the space between the
 * columns is narrower than its longest word at that size.
 *
 * It gives way in the same manner where it would lie on what the player needs: a piece, a name tag, a board's number.
 * On upright phones with little height it covered Grandpa Mo's minutes in level 5, the pans in level 12 and the column
 * numbers in levels 15 and 24, for all its 4.5 seconds.
 */

/** A box on the screen, in CSS pixels. */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Room kept between the tip and a panel it steps below, in CSS pixels. */
export const TIP_GAP = 6;

/** How far the tip slides down as it comes, and up as it goes, in CSS pixels. It keeps clear all along the way. */
export const TIP_SLIDE = 16;

/** The tip steps down no further than to leave its bottom at this share of the screen's height. */
export const TIP_LOWEST = 0.6;

/**
 * How far down the tip, laid out at `tip`, moves so that it meets none of `panels`, keeping `gap` from each: below
 * the panel it would meet, then below the next it meets there, and so on. 0 where it meets none. It starts from
 * `least`, and goes never more than `most`: where that is not enough, it goes as far as `most` (a tip lower down the
 * screen is a tip over the scene).
 */
export function tipDrop(tip: Box, panels: Box[], gap = TIP_GAP, most = Infinity, least = 0): number {
  let drop = Math.max(0, least);
  for (let moved = true; moved && drop < most; ) {
    moved = false;
    for (const p of panels) {
      const across = Math.min(tip.right, p.right) - Math.max(tip.left, p.left) > -gap;
      const down = Math.min(tip.bottom + drop, p.bottom) - Math.max(tip.top + drop, p.top) > -gap;
      if (across && down) {
        // Each step moves it lower, past one more panel's bottom, so the search ends.
        drop = p.bottom + gap - tip.top;
        moved = true;
      }
    }
  }
  return Math.max(0, Math.ceil(Math.min(drop, most)));
}

/** Whether the tip, laid out at `tip` and moved `drop` down, meets any of `panels`, keeping `gap` from each. */
export function tipMeets(tip: Box, panels: Box[], drop: number, gap = TIP_GAP): boolean {
  return panels.some(
    (p) =>
      Math.min(tip.right, p.right) - Math.max(tip.left, p.left) > -gap &&
      Math.min(tip.bottom + drop, p.bottom) - Math.max(tip.top + drop, p.top) > -gap,
  );
}

/** A box that is drawn: one with no width or height is hidden. */
const drawn = (b: DOMRect) => b.width >= 4 && b.height >= 4;

/** The lower edge of the top bar's panels and buttons, on the page (0 where none shows). */
function barBottom() {
  const bar = document.querySelector(TOP_BAR);
  if (!bar) return 0;
  const boxes = [...bar.querySelectorAll(`${HUD_PANEL}, button, [role="switch"]`)].map((e) => e.getBoundingClientRect()).filter(drawn);
  return Math.max(0, ...boxes.map((b) => b.bottom));
}

/**
 * Keeps the tip's `holder` (its sliding wrapper) clear of what levels pin under the top bar (UNDER_BAR), while
 * `shown`. Measured before the tip is first drawn, then on each frame while it is up, since a level's panel can come
 * a moment after the tip. The step down is the holder's top margin, and is written in pixels to its `data-tip-drop`
 * for the tests. A step after the first glides, so a panel that comes late doesn't make the tip jump. The tip's own
 * place is read without its slide and without the step it already has, and it keeps clear of the panels along the
 * whole of its slide (TIP_SLIDE), as it comes and as it goes. At rest it keeps TIP_GAP below the top bar, which it
 * slides out from under (the bar is drawn over it).
 *
 * Where it would still meet a panel at the lowest it may go, it calls `noRoom` once, and is placed no more: the screen
 * takes the tip away. So it does where, at rest, it would cover any part of what the player needs (`needed`; null while
 * there is no scene). That is asked once, so the screen lets the tip in only when the camera has landed: a piece that
 * walks under the tip later doesn't end it.
 * Measured first in the layout effect, before the tip's first frame is drawn (it comes in from
 * fully faded), so a tip with no room is never seen.
 */
export function useTipClear(shown: boolean, holder: RefObject<HTMLElement | null>, needed: () => Box[] | null, noRoom: () => void) {
  const gone = useRef(noRoom);
  gone.current = noRoom;
  const needs = useRef(needed);
  needs.current = needed;
  useLayoutEffect(() => {
    if (!shown) return;
    let frame = 0;
    let drop = -1;
    let given = false;
    let asked = false;
    const place = () => {
      if (given) return;
      const el = holder.current;
      const tip = el?.firstElementChild;
      if (!el || !tip) return;
      // Where it is drawn now: its slide in, and its step down as far as that has glided.
      const style = getComputedStyle(el);
      const lift = new DOMMatrixReadOnly(style.transform).m42 + (parseFloat(style.marginTop) || 0);
      const r = tip.getBoundingClientRect();
      // Its place at rest, and up to TIP_SLIDE above it, where it comes from and goes to.
      const own = { left: r.left, right: r.right, top: r.top - lift - TIP_SLIDE, bottom: r.bottom - lift };
      const panels = [...document.querySelectorAll<HTMLElement>(UNDER_BAR)].map((p) => p.getBoundingClientRect()).filter(drawn);
      const least = barBottom() + TIP_GAP - (own.top + TIP_SLIDE);
      const next = tipDrop(own, panels, TIP_GAP, Math.max(0, window.innerHeight * TIP_LOWEST - own.bottom), least);
      const things = asked ? null : needs.current();
      asked ||= !!things;
      if (tipMeets(own, panels, next) || (things && tipMeets({ ...own, top: own.top + TIP_SLIDE }, things, next, 0))) {
        given = true;
        gone.current();
        return;
      }
      // It has a place: only now is it there for the eye, and for a screen reader.
      el.style.visibility = '';
      if (next === drop) return;
      if (drop >= 0) el.style.transition = 'margin-top 250ms ease-out';
      drop = next;
      el.style.marginTop = drop ? `${drop}px` : '';
      el.dataset.tipDrop = String(drop);
    };
    const tick = () => {
      place();
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [shown, holder]);
}
