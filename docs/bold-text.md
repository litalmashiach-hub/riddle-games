# Bold Text

In the iPhone and iPad app, the game's words get heavier when the player turns on Bold Text (Settings,
Accessibility, Display & Text Size, Bold Text), as the system's own words do.

## Why the game has to do it

iOS boldens its system font by itself, also inside a web view: text in `system-ui` or `-apple-system-body` is drawn
heavier with Bold Text on. But the game's words are in its own fonts, Nunito and Fredoka, bundled with the game, and
the setting does not reach them. Measured in Apple's simulator (December 2026), with Bold Text on a sample line
in the system font was 5 % wider, the same line in Nunito and Fredoka not at all, and no word of the game changed.
Apple's Human Interface Guidelines ask for this: "System fonts automatically support Dynamic Type (where available)
and respond when people turn on accessibility features, such as Bold Text. If you use a custom font, make sure it
implements the same behaviors."

No CSS media query tells a page about Bold Text, so the app tells it.

## How it works

- `GameViewController.swift` has WebKit run a script at the start of every page (`WKUserScript`, at document start)
  that marks `<html>` with `data-bold-text` while `UIAccessibility.isBoldTextEnabled`. A page that loads again (after
  WebKit's process was ended, say) gets the mark before anything is drawn. When the player changes the setting with
  the game open (`UIAccessibility.boldTextStatusDidChangeNotification`), the script is replaced, Capacitor's own page
  scripts kept, and the new mark is passed to the page that is up.
- `index.css` steps up the weights on that mark:

  | Words                                   | Without | With Bold Text |
  | --------------------------------------- | ------- | -------------- |
  | Plain words (no weight of their own)    | 500     | 700            |
  | `font-medium`                           | 500     | 700            |
  | `font-semibold`                         | 600     | 700            |
  | `font-bold`                             | 700     | 800            |

  The plain words ask for 400, and Nunito's lightest loaded face, 500, is what is drawn. Fredoka's heaviest face is
  700, so its bold words keep it. No new font file is needed: Nunito 700 and 800 and Fredoka 700 are already loaded.
- Words that a 3D scene draws with a weight of its own in an inline style (level labels, the refused-tap note) keep
  it; most of them are already 700.
- On the website nothing sets the mark, and nothing changes.

Bold Text and Larger Text work together: the heavier words grow with the text size setting as before. Every
layout of `docs/larger-text.md` was checked with both.

## Tests

- `e2e/tests/bold-text.spec.ts`: the weights with Bold Text off and on, the website never marked, and at the standard
  and the largest text size the map, every About page and the rules card of every level fit, with "Let's go!" in view.
- `E2E_BOLD_TEXT=1` plays Bold Text in every test of a run (`e2e/boldText.ts`, `e2e/tests/fixtures.ts`), so any suite
  can be run again with the heavier words:

  ```bash
  E2E_BOLD_TEXT=1 pnpm test:e2e:built larger-text layout levels-31-35-larger-text moves-list-fits-screen
  ```

- `apps/mobile/src/boldText.test.ts` (no Mac needed): the page script, taken from the Swift source, marks and unmarks
  `<html>` and waits for it when it does not exist yet; the shell runs it at the start of every page and on a change;
  `index.css` steps the weights up on the mark.

## The other two display settings

- **Increase Contrast** reaches the page as `prefers-contrast: more`, but the game has no rules for it, so nothing
  changes. Its words meet the contrast bars by default (`docs/text-contrast.md`).
- **Button Shapes** does not reach a web view at all. Every button of the game is already drawn as a shape (a filled
  pill, disc or card), not as bare words, so there is nothing for it to add.
