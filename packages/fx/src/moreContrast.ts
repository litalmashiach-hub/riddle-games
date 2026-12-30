/**
 * Increase Contrast (docs/increase-contrast.md). With the iPhone's or iPad's Increase Contrast on, the page is asked
 * for `prefers-contrast: more`, and the shell's style sheet (apps/web/src/index.css) then sets `--faded-opacity` and
 * `--off-opacity` on the page. With the setting off they are not set, and these give back the opacity they were handed.
 * For a level's own words and buttons drawn over the scene with an inline style, where a Tailwind variant can't reach.
 */

/** Words faded at the standard setting to step back (" / 15 min", an empty ledger row): drawn whole with Increase Contrast. */
export function fadedOpacity(opacity: number) {
  return `var(--faded-opacity, ${opacity})`;
}

/** A switched-off control, faded at the standard setting: still dimmed with Increase Contrast, but less (0.7). */
export function offOpacity(opacity: number) {
  return `var(--off-opacity, ${opacity})`;
}
