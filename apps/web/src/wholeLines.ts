import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Whole lines in a box that scrolls (both columns of the rules card, docs/larger-text.md).
 *
 * A scrolling box is as tall as the room it is given, and that is seldom a whole number of lines: with grown
 * words on a phone held sideways its lower edge ran through the middle of a line, which looked like a fault and
 * not like more to read. So the box is made a little shorter, to end between two lines, and a small mark below
 * it says that there is more. Once the player scrolls, an edge that hides words fades them out softly.
 */

/** A line of text: its top and bottom, measured from the top of the scrolling box at rest. */
export interface Line {
  top: number;
  bottom: number;
}

/** Text rectangles (one or more to a line, in any order) as lines, from the top down. */
export function toLines(rects: Line[]): Line[] {
  const lines: Line[] = [];
  for (const r of [...rects].filter((r) => r.bottom - r.top > 0.5).sort((a, b) => a.top - b.top)) {
    const last = lines[lines.length - 1];
    // The same line if they share more than half of the smaller one's height.
    if (last && Math.min(last.bottom, r.bottom) - r.top > Math.min(last.bottom - last.top, r.bottom - r.top) / 2) last.bottom = Math.max(last.bottom, r.bottom);
    else lines.push({ top: r.top, bottom: r.bottom });
  }
  return lines;
}

/**
 * The height at which a box with `room` shows only whole lines: between the last line that fits and the next.
 * `null` when no line fits at all, as then no height helps and the box keeps its room.
 */
export function wholeLinesHeight(lines: Line[], room: number): number | null {
  let last = -1;
  while (last + 1 < lines.length && lines[last + 1].bottom <= room) last++;
  if (last < 0) return null;
  const next = lines[last + 1];
  if (!next) return room;
  // Halfway through the gap between the two lines, so neither the one's tails nor the other's heads show cut.
  return Math.floor(Math.min(room, Math.max(lines[last].bottom, (lines[last].bottom + next.top) / 2)));
}

/** The room the "more below" mark takes under the box, in CSS px. Keep with its height in PlayScreen.tsx (`h-4`). */
export const MORE_MARK = 16;

/**
 * For a scrolling box in a flex column. Put `ref`, `onScroll` and `fade` (its style) on the box. While `more`,
 * draw the mark right after the box, `MORE_MARK` high and pulled up by as much (`-mt-4 h-4`): the box leaves
 * that room under itself. `below` says whether words are still hidden past the lower edge.
 *
 * The box may have a padding of its own (a card's words have): only words count. Where nothing but the lower
 * padding is out of view, the box is left as it is, with no mark.
 */
export function useWholeLines<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  /** `more`: the words don't all fit. `above` and `below`: words are hidden past that edge now. */
  const [state, setState] = useState({ more: false, above: false, below: false });
  /** The box's own lower padding: empty room after the last word, which need not be seen. */
  const pad = useRef(0);

  const edges = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const end = el.scrollHeight - pad.current;
    const more = end - el.clientHeight > 1;
    const next = { more, above: more && el.scrollTop > 1, below: more && el.scrollTop + el.clientHeight < end - 1 };
    setState((old) => (old.more === next.more && old.above === next.above && old.below === next.below ? old : next));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      // First the room the column gives the box by itself.
      el.style.maxHeight = '';
      el.style.marginBottom = '';
      const given = el.clientHeight;
      pad.current = parseFloat(getComputedStyle(el).paddingBottom) || 0;
      if (el.scrollHeight - pad.current - given > 1) {
        const room = given - MORE_MARK;
        // The card springs in at a smaller scale: what the screen shows is brought back to the box's own measure.
        const box = el.getBoundingClientRect();
        const scale = el.offsetHeight > 0 && box.height > 0 ? box.height / el.offsetHeight : 1;
        const rects: Line[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent?.trim()) continue;
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) rects.push({ top: (r.top - box.top) / scale + el.scrollTop, bottom: (r.bottom - box.top) / scale + el.scrollTop });
        }
        el.style.maxHeight = `${wholeLinesHeight(toLines(rects), room) ?? room}px`;
        el.style.marginBottom = `${MORE_MARK}px`;
      }
      edges();
    };
    fit();
    // The column's room changes with the screen; the words' with the text size setting and the fonts.
    const seen = new ResizeObserver(fit);
    if (el.parentElement) seen.observe(el.parentElement);
    for (const child of el.children) seen.observe(child);
    document.fonts?.ready.then(fit, () => {});
    return () => seen.disconnect();
  }, [edges]);

  // A soft edge where words are hidden. Not the lower edge at rest: there the box ends between two lines.
  const soft = '1.25rem';
  const mask = state.above ? `linear-gradient(to bottom, transparent, #000 ${soft}${state.below ? `, #000 calc(100% - ${soft}), transparent` : ''})` : undefined;
  return { ref, onScroll: edges, more: state.more, below: state.below, fade: mask ? { WebkitMaskImage: mask, maskImage: mask } : undefined };
}
