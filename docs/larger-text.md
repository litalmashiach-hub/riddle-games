# Larger Text

In the iPhone and iPad app, the game's words follow the text size the player picked in Settings, Display &
Text Size, Larger Text, the accessibility sizes included. This is what Apple's optional Larger Text
accessibility label asks for: the words of the app's common tasks can grow to about twice their size.

## How it works

A web view does not follow the setting by itself. WebKit does give the font keyword `-apple-system-body`
the size of iOS's body text at the chosen setting, and changes it when the setting changes.
`apps/web/src/textSize.ts` puts a hidden probe in the page that wears that font, reads its size and writes
how much the words grow to `--text-grow` on `<html>` (and to `data-text-grow`, for the tests):

| Setting                  | iOS body text | `--text-grow`       |
| ------------------------ | ------------- | ------------------- |
| Extra small to medium    | 14 to 16 pt   | 1 (the game's own)  |
| Large (the standard)     | 17 pt         | 1                   |
| The three larger ones    | 19 to 23 pt   | 1.12 to 1.35        |
| Accessibility 1 and 2    | 28 and 33 pt  | 1.65 and 1.94       |
| Accessibility 3 to 5     | 40 to 53 pt   | 2 (the most)        |

The probe's box changes size with its font, so a `ResizeObserver` sees a changed setting at once; coming
back to the app checks again. No native code is needed, and it works on every iOS the app supports.

`index.css` multiplies every text size of the shell by it: Tailwind's `text-xs` to `text-xl` fully, the
title sizes (`text-2xl` and up) by half the growth, as iOS's own titles grow less than its body text, and the
body's size for words with no size of their own. The game's in-between sizes are utilities there too
(`text-2xs` for 11px, `text-15`, `text-card-title`, `text-map-title`). **Use these, not `text-[11px]`:** an
arbitrary size does not grow. Line heights are ratios, so they grow with the words. Spacing, icons, stars and
the 3D scenes stay as they are.

The website does not follow the setting: the probe is only put in the page by the app build, and by the
website with `?debug`, so the tests can reach the win and loss cards. Elsewhere (Chromium, desktop Safari) the
keyword is unknown or small, the probe keeps its plain 17px, and nothing changes.

## Layouts that change when the words have grown

The `grown:` style variant (`index.css`) and `useTextGrown()` (`textSize.ts`) are for the few places that
need another layout then. At the standard size every one of them is as before.

- **Level map, sideways:** the cards widen with the words, and the number medallion makes way: the number moves
  to the card's top row, beside the stars, and the title and tagline take the card, the tagline no longer cut
  to two lines. The "35 legendary puzzles" pill beside the title is left out. The world labels grow in height.
- **Level map, upright and on iPad:** the cards grow in height with their words.
- **Rules card:** the column of controls scrolls above "Let's go!", which stays in view (on a taller screen
  from a third of its height), and on an iPad the card widens. That column never ends through a line of words:
  it is made a little shorter, to end between two lines, with a small mark below it while there is more to
  read; once scrolled, an edge that hides words fades them out (`apps/web/src/wholeLines.ts`). The card's own
  words (the title and the numbered rules, the left column on a phone held sideways) do the same, as do the
  words of the win and loss cards where they scroll. That holds at the standard size too: on a small iPhone
  the rules of two levels (13 and 23) are a line too long for the card.
- **Play screen, top bar:** the graphics switch (the word HD and a small switch) keeps the height and the line of
  the round buttons beside it (42), and one width (78); its word grows inside it, and the small switch keeps its size.
- **Win and loss cards:** their buttons are pinned below the words, which scroll if they must; the win card
  takes two columns on a phone held sideways.
- **Play screen, sideways:** the move counter drops its noun ("best 7", not "crossings · best 7"), and the
  first-play guide sits below the top bar, not beside it.
- **About, sideways:** the page tabs scroll if they no longer fit above the version line.
- **About, the reset question:** the card widens, so its two buttons can stay side by side.
- **Refused-tap notes** (`RefusalMark` in `packages/props`): the red "✕" note over a piece grows with the words,
  though it is laid over the 3D scene, as it is the only answer to a refused tap for a player who can't hear the
  blip. Grown, its words may take two lines. At any size it steps aside from Hint's marks, from every button
  of the scene and the HUD, and from the hint's words, which are drawn above it (`refusalPlace.ts`).
- **Hint and first-play guide, on taller screens:** they keep their gap to the bottom and top bars, which grow
  with the words.
- **Hint, over a scene's own button:** grown, the toast is taller and can reach a button a level pins just above
  the bottom bar (levels 1, 2, 5, 6, 7, 9 and 11, on an iPad and on a small iPhone held sideways). While it is up it then steps up over that button,
  with an 8-point gap, and never higher than under the top bar (`apps/web/src/hintPlace.ts`). The place it keeps
  clear takes in the 20 points it slides up through as it springs in and down through as it leaves (`HINT_SLIDE`):
  else, lifted to just above level 5's "Pick" button, it slid onto it for its first and last moments, and longer on a
  busy device. Where it covers no button, there or in that slide, it stays where it was. Where no lift clears every button (level 5
  on a 667 by 375 phone at the largest sizes, with the Cross button below and the name labels above), it steps aside
  to the nearest place beside a button that clears them all, inside the window. Where no place at all clears them at the toast's
  size (level 5 after a crossing, on a phone held sideways at the accessibility sizes, with name labels on both banks
  and the "Pick" button between them), its words shrink, 2 points at a time, until a place clears them all, and never
  below the standard size (`fitClear`). While one hint is up its words only shrink, so the toast does not flicker.
  Each new hint starts at full size.
- **Hint, over a scene's readout:** a level marks words that are read, not tapped, with `data-hint-avoid` (level 5's
  torch clock). The toast first looks for a place, at any size down to the standard size, that clears every button
  and every such readout; only where there is none does it place itself round the buttons alone, so a button is never
  covered to spare a readout. Lifted and stepped aside on a 667 by 375 phone at the largest size, it once lay over
  level 5's "Torch time" clock; it now keeps clear of it.
- **Level 3 and Endless Jugs, the buttons over a held jug** (Fill, Pour, Empty; `levels/03-two-jugs/src/Scene.tsx`):
  they grow with the words, though they are laid over the 3D scene, as they are the level's controls. Each is drawn at
  least 44 by 44 points. Up to the largest ordinary size they keep their whole words; at the accessibility sizes each
  keeps one ("Fill", "Pour" with its arrow, "Empty"), so that the three still stand in a row between the top bar and
  the jugs' own labels on a small iPhone held sideways. VoiceOver's names stay whole.
- **Hint, sideways on a phone:** the toast keeps clear of the grown Hint button in the right corner.

## What does not grow

- Words drawn in a 3D scene: the levels' name tags, labels, ledgers and buttons over the scene (drei's `Html`).
  They are sized in pixels to fit the scene's own drawing and would cover it if they grew. Level 3's jug buttons are the
  one exception (above); what each jug holds, written over it, keeps its size.
- The level number in a map card's medallion, and the big numbers drawn behind the wide map's cards and the
  loading curtain: pictures more than words, and VoiceOver reads each card's number from its name.
- The emoji in the win and loss titles grow with the title (half), like the title.

## Checking it

- `e2e/textFit.ts` reads every line of text as the browser laid it out against every box that clips it, finds
  words cut short, clipped or drawn over each other, and buttons out of reach.
- `e2e/taps/tests/silent-refusals.spec.ts` makes every refused tap of all 13 levels that have one, by real
  touches, at the standard size and the largest, with Hint's marks up, and checks the note's words grow and
  that it covers no point of a Hint mark and no button, at the iPhone sizes and on the iPad. Again with the hint's
  words held up, it follows the note over its whole life and checks it never lies under them.
- `e2e/tests/larger-text.spec.ts` runs it at the first accessibility size and the largest, on the map and every
  About page (app build) and on the rules, win and loss cards and the play screen (website with `?debug`), at
  the iPhone sizes of the play-through config. It also checks that the standard size changes nothing and that
  the website ignores the setting. Grown, it checks that the hint covers no scene button of those seven levels at
  each iPhone size, and of levels 1 and 2 on an iPad (1024 by 768 and 1366 by 1024); at the standard size, that
  the hint is not moved on an iPad.
  For both columns of the rules card it checks, at five text sizes, that no edge runs through a line of words at
  rest or at the end of the scroll, that the mark for "more" shows and goes, and that "Let's go!" never moves.
- `e2e/tests/touch-layout.spec.ts` checks that the graphics switch has the height and the line of its neighbours
  and its own width at four text sizes, with its word and small switch whole inside it.
- `e2e/tests/levels-31-35-larger-text.spec.ts` does the same on each level of Harvest Hollow (31 to 35) at the
  largest size: the rules card, the play screen with a hint, and the loss card (31, 32, 34) or the win card (33, 35).
- On a device: see the owner's how-to, or set Settings, Accessibility, Display & Text Size, Larger Text, turn on
  Larger Accessibility Sizes, drag the slider to the end, and come back to the game.
