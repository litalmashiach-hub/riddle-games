# Increase Contrast

On iPhone and iPad, Settings, Accessibility, Display & Text Size, Increase Contrast makes iOS draw its own
colours stronger: fewer see-through materials, darker greys, firmer edges. WebKit tells the page with the media
feature `prefers-contrast: more`, and Apple's design guide asks an app to do the same for its own colours. The
game's words already meet WCAG's contrast bars at the standard setting (docs/text-contrast.md); with Increase
Contrast on they get stronger still. With it off nothing changes.

**Colour only.** No size, place, padding or layout changes, so every layout, Larger Text and Bold Text check
holds with the setting on as it does off.

## What changes

| At the standard setting | With Increase Contrast |
| --- | --- |
| Words faded to step back (`text-white/90`, `text-sky-100/80`, `text-amber-200/90` …) | their full colour (`contrast-more:text-white`, `text-sky-50`, `text-amber-100`) |
| The frosted glass (`glass`): a light, see-through white over the scene | the readout glass's deep blue, almost solid, with a firmer edge |
| The readout glass and the solid cards (`glass-readout`, `panel`) | more solid, with a firmer edge |
| A locked level card's grey veil, the dark discs and pills on the cards | darker |
| Label pills over the map's drifting lights | nearly solid, with a firmer ring |
| The map's drifting coloured lights (opacity 0.25) | fainter (0.1), so the title and labels over them sit on a darker ground |
| The gold-to-white titles ("Riddle Games", "About & settings") | a lighter gold at their foot |
| The About screen's rows and pills | an edge line |
| A switched-off switch (Settings, the graphics switch) | a darker track with a white edge |
| A switched-off button (`disabled:opacity-40`) | dimmed less: 0.7 |
| A level's own words faded over the scene: level 5's and 9's " / 17 min", level 8's " / 5 L", level 11's crew line, the go buttons' second line and their not-yet-ready state, level 12's empty ledger rows and "(3 left)" | whole |
| Level 12's switched-off buttons (0.45) | dimmed less: 0.7 |

Decoration stays as it is: the big faint numbers behind the cards (`aria-hidden`), the 3D scenes, and the
gold hint toast, which is solid already.

## How

- **The shell's components:** Tailwind's `contrast-more:` variant beside the faded class, on the same element,
  for example `text-white/90 contrast-more:text-white`. Add one whenever a faded colour is added.
- **The glass and cards:** one `@media (prefers-contrast: more)` block in `apps/web/src/index.css`.
- **A level's inline styles,** which a variant can't reach: `fadedOpacity(0.8)` and `offOpacity(0.45)` from
  `@riddle/fx` (`packages/fx/src/moreContrast.ts`). They give `var(--faded-opacity, 0.8)` and
  `var(--off-opacity, 0.45)`; the two variables exist only inside that block (1 and 0.7), so with the setting
  off the opacity is the one handed in. Use `offOpacity` only for values under 0.7.
  Code that sets an opacity itself, like level 8's plaques on every count (`style.opacity = …`), uses them
  too: a plain number there would undo the setting.

## Test

`e2e/tests/increase-contrast.spec.ts` measures the level map of a new player, the About screen's Settings
and Privacy pages, level 1's rules card and play screen, and level 8's and level 12's play screens, from pictures of the real
page (e2e/contrast.ts), with Playwright's `emulateMedia({ contrast: 'more' })` and without it. It holds:

- no text or icon reads weaker with the setting on;
- every faded text, and every text or icon on the frosted glass, reads at least 1.2 times its standard
  contrast, or at least 7 to 1;
- at the standard setting, every element's colours, edges, shadows and opacity are those of the page with every
  `prefers-contrast` rule taken out.

```bash
pnpm test:e2e:built increase-contrast
CONTRAST_OUT=some/folder pnpm test:e2e:built increase-contrast   # also writes each pair of readings there
```

It doesn't flip the real setting: on a device or in the simulator, Settings, Accessibility, Display & Text
Size, Increase Contrast, then back to the game. A media query follows a changed setting by itself, so no reload should be needed; that has not been tried on a device.
