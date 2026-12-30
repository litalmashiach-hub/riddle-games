import { useSyncExternalStore } from 'react';

/**
 * Larger Text for the words a level draws over its 3D scene (docs/larger-text.md, "Words over the scene").
 *
 * The shell writes how much the player's text size setting grows the words to <html>: `--text-grow` for styles and
 * `data-text-grow` for code (apps/web/src/textSize.ts). It is 1 at the standard size and on the website, and up to 2
 * at the largest sizes. A level's own words, its name tags, readouts and buttons over the scene, grow with it as the
 * shell's do: reading sizes fully, title sizes (24 points and up) by half, as iOS's own titles do.
 */

/** A reading size that grows with the player's setting: `px` at the standard size, up to twice that. */
export function grownPx(px: number) {
  return `calc(${px}px * var(--text-grow, 1))`;
}

/** A title size (24 points and up) that grows half as much as the reading sizes, as the shell's titles do. */
export function grownTitlePx(px: number) {
  return `calc(${px}px * (1 + (var(--text-grow, 1) - 1) / 2))`;
}

/** How much the words grow now: 1 at the standard size and on the website, up to 2. */
export function textGrowth() {
  if (typeof document === 'undefined') return 1;
  return Number(document.documentElement.dataset.textGrow ?? 1) || 1;
}

function watchTextGrowth(changed: () => void) {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-text-grow'] });
  return () => watch.disconnect();
}

/** The growth now in force, for a layout that changes with it (a button's second line, a panel's width). */
export function useTextGrowth() {
  return useSyncExternalStore(watchTextGrowth, textGrowth, () => 1);
}

/**
 * Beyond this growth (iOS's largest size short of the accessibility sizes gives 1.35) a scene's words take their
 * compact layout: a button's second line under its first, a ledger's columns closer.
 */
export const COMPACT_FROM = 1.36;
