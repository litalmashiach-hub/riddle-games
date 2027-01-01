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
  The title grows only as far as there is room beside the star count and the buttons. Where not even its standard
  size has room (pages under about 467 points wide, or 530 with the largest text), they go to a row below it.
- **Level map, upright and on iPad:** the cards grow in height with their words.
- **Rules card:** the column of controls scrolls above "Let's go!", which stays in view (on a taller screen
  from a third of its height), and on an iPad the card widens. That column never ends through a line of words:
  it is made a little shorter, to end between two lines, with a small mark below it while there is more to
  read; once scrolled, an edge that hides words fades them out (`apps/web/src/wholeLines.ts`). The card's own
  words (the title and the numbered rules, the left column on a phone held sideways) do the same, as do the
  words of the win and loss cards where they scroll. That holds at the standard size too: on a small iPhone
  the rules of two levels (13 and 23) are a line too long for the card.
  Where that column can't show two whole lines beside "Let's go!" (the smallest resized iPad windows, with the
  iOS 27 SDK, at the largest text sizes), the controls and the line on stars go below the numbered rules instead,
  in the left column, and "Let's go!" stands alone in its own (`apps/web/src/rulesPlace.ts`). It is measured, not
  tied to a size; every iPhone and every full-screen iPad shows three lines or more there, so nothing moves on them.
- **Play screen, top bar:** the graphics switch (the word HD and a small switch) keeps the height and the line of
  the round buttons beside it (42), and one width (78); its word grows inside it, and the small switch keeps its size.
- **Win and loss cards:** their buttons are pinned below the words, which scroll if they must; the win card
  takes two columns on a phone held sideways.
- **Play screen, sideways:** the move counter drops its noun ("best 7", not "crossings · best 7"), and the
  first-play guide sits below the top bar, not beside it.
- **Play screen, on a phone 320 points wide held upright** (the website, tested with `?debug`): the bar has no room for
  grown words, so the counter's "best 7" stops at 15 points (14 on a page 500 high or lower) and HD at 20
  (`apps/web/src/index.css`, "The narrowest phones"; `e2e/tests/top-bar-narrow-phone.spec.ts`).
- **About, sideways:** the page tabs scroll if they no longer fit above the version line.
- **About, the reset question:** the card widens, so its two buttons can stay side by side.
- **Refused-tap notes** (`RefusalMark` in `packages/props`): the red "✕" note over a piece grows with the words,
  though it is laid over the 3D scene, as it is the only answer to a refused tap for a player who can't hear the
  blip. Grown, its words may take two lines. At any size it steps aside from Hint's marks, from every button
  of the scene and the HUD, and from the hint's words, which are drawn above it (`refusalPlace.ts`). A button with
  a wider touch pad than it is drawn (the 44-point pad of `touch-44`, as on the hint's ✕) is kept clear of to its
  whole pad (`touchPad`, read from the button's own style); a plain button, like level 9's time tags, to its
  drawn size, so a narrow free band stays open.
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
  below the standard size (`fitClear`). While things move under one hint its words only shrink, so the toast does
  not flicker. Each new hint starts at full size.
- **Hint, after a quick turn of the scene:** turned quickly under the toast, the scene makes it run after the ring,
  its words a step smaller at each search, and they stayed that small until the hint went (level 30 at 852 by 393:
  30 points down to 18), though the scene had long come to rest with room for more. Now, once everything the toast
  keeps clear of has stood still for 0.4 seconds, having strayed since the words last began at full size (by more
  than 12 points at some moment, or with a mark more or fewer: a bob is no turn), they begin at full size again
  and take the largest size that fits there (`regrowDue`, `hintPlace.ts`). Where that is no larger than they
  have, the toast keeps its place and does not hop. The same brings them back after the ring has moved on to
  another piece. On a screen turned or resized the hint begins afresh, at full size.
- **Hint, over a scene's readout:** a level marks words that are read, not tapped, with `data-hint-avoid` (level 5's
  torch clock). The toast first looks for a place, at any size down to the standard size, that clears every button
  and every such readout; only where there is none does it place itself round the buttons alone, so a button is never
  covered to spare a readout. Lifted and stepped aside on a 667 by 375 phone at the largest size, it once lay over
  level 5's "Torch time" clock; it now keeps clear of it. Levels 19 and 28 mark Shelly's patience meter so.
- **Hint, over what it names:** grown, the toast is a third of an iPhone's screen held sideways, and where it stood it
  hid the very thing it spoke of: in level 17 the pond's front row, with the ringed crystal and the column numbers
  the words count by; on a small iPhone the cabbage's ring in level 2 and the jug's in level 3; and so in most levels.
  So the toast also keeps clear of what the hint names (`apps/web/src/hintNamed.ts`): Hint's own marks in the scene
  (every mesh named `HINT_MARK`, bar a ring in another colour round a pick), what stands in a ring on the ground (a
  column over the ring, twice its radius high and at most 1.6 of the scene's units), and the board's painted numbers
  and letters that the words name ("row 1, column 5", "burrow 4 over 2 into 1", "D1"). And what the words name
  that Hint draws no mark on: a level says where such a thing is with a `HintNamed` (`packages/props`), a box that
  draws nothing, shown while its hint is up. Level 8's "Pour the 8 litre flask into the 5 litre flask" rings the flask to
  tap only, and the toast lay over the other one and its number plate in four of its seven hints: both flasks say
  where they stand now, with pedestal and glass, and so does the number plate of each of the three flasks, as the
  words tell the flasks apart by their litres and only the plates say which empty flask is which (on an iPad mini
  the toast, over the bottom bar there, lay on "0 / 5 L" and "0 / 3 L"). Level 10 does so for the two pillars its words name, from
  the foot to where one more cog would lie, and level 22 for all the pancakes of a flip, as a tall stack reaches
  above the column that the ring at its foot stands for. Where the place found round
  the buttons covers none of them, nothing changes. Where it covers one, `seatClear` (`hintPlace.ts`) finds another,
  clear of every scene button and of all of them, looking in this order: at the bottom at full size, in the toast's
  whole room or in a lane beside one of those things, where the words wrap (three lines at most, 8 points from each
  of them); the same with the words a step smaller, down to three quarters of their size; then lifted, stepped aside
  or lifted in a lane, from full size down to the standard size; and where even that finds nothing (level 29 on a
  small iPhone, two ringed toadstools across a board that fills the screen), a taller block of up to six lines in a
  lane, at the bottom or lifted. A readout (`data-hint-avoid`) is kept clear of too
  where a place allows it. The place is kept while nothing it keeps clear of has moved more than 3 points
  from where the place was last seen clear, and then for as long as it still covers nothing, so a mark's pulse or a
  piece that bobs can't make the toast hop; each mark counts at the top of its swell. Covered after all (the player
  drags the scene round under the toast, or picks the piece up and the ring moves on), it looks for a new place, at
  most four times a second (`seatHolds`); on a screen turned or resized it looks afresh. Once everything has stood
  still for 0.4 seconds, the place is looked at once more, as within those 3 points a mark can slide a little way
  under the toast and stop there; it then takes a new place where one clears everything. Where no place at all clears
  them (level 8 with the scene turned on a small iPhone: the boxes a level gives for the other things its words
  name reach across the screen), it takes one that at least keeps clear of Hint's own marks and the numbers its
  words name, and looks again whenever things move (`sparings`). Where there is none of those either, the toast
  stays as it was placed round the buttons: a button is never covered to spare a mark. The lane is
  written to the holder's `data-hint-lane`. This holds at every text size, though the test plays the largest
  only: a toast of the standard size is one line at the bottom and seldom reaches a mark.
- **Hint, off a level's pieces (levels 22 and 29):** there the pieces fill the middle of the screen down to its
  bottom edge, where the toast sits, and it lay over the ones its words don't name: in level 22 over the bottom
  pancake, in level 29 over the front row of crickets, and at the largest text size on a small iPhone over the whole
  lower half of the board. Keeping it off everything it doesn't name in every level would move hints in all of them at the
  standard size too, so these two levels ask for it (grown, every level's board is measured: "Hint, off the board" below), each with a `HintSpare` (`packages/props`) round its pieces: the whole stack
  in level 22, and Chef Pom beside it (with the stack alone, the place the words found left of it lay over his face),
  each toadstool with its cricket in level 29. A `HintSpare` is an upright drum, and its place on the
  screen is taken from its round top and foot, so it reaches no further out than the pieces do (a box's corners
  would); level 22's is as narrow at its foot as a pancake is underneath. A level that gives none places its hint as
  before. Where the place found so far covers a piece, `seatSpare` (`hintPlace.ts`) looks for one clear of them too:
  the largest words that have such a place, at each size as `seatClear` looks, in lanes beside the pieces taken as
  one block, also out to the screen's safe edge, lifted over the play screen's own controls in the bottom corners
  (they are things it never covers there), and in a taller block of up to eight lines beside the pieces (level 29's
  long hints, on an iPhone at the largest text size).
  Larger words beside the pieces read better than small ones under them. Where no place clears the pieces, it takes
  the place, clear of everything else, that covers the least of them (`seatLeast`), and looks again whenever they
  move. A button, a mark of Hint's or anything else its words name is never covered to spare a piece.
  `e2e/tests/hint-off-pieces.spec.ts` checks it.
- **Hint, off the burrow numbers (level 34):** at the largest text size the toast at the bottom lay over the two front
  rows' numbers, which the player reads to follow its words. The level asks it to keep off every number, the ones its
  words don't name too: its `PlaceLabels` say `spare`, and each number's whole card then counts as a piece kept clear
  of, as a `HintSpare` asks (`hintNamed.ts`), so `seatSpare` places it, beside the board. The numbers its words name
  count as named things, as on every board. `e2e/tests/level-34-hint-off-numbers.spec.ts` checks it.
  A board that numbers its rows and its columns alike gives each label its word (`word: 'row'` or `'column'` on the
  `PlaceLabel`, levels 15, 17, 18 and the levels that play on their boards), so "row 1, column 5" keeps two numbers
  in view and not four. A ring of Hint's that wears another colour than gold says `hint` (level 12).
- **Hint, off the pond (levels 18 and 27):** at the largest text size on a small iPhone the toast at the bottom lay
  over a third of the board, logs and the column numbers 4 to 6 (level 18) or 1 to 3 (level 27) among it. The scene
  both levels play on gives a `HintSpare` over each of the pond's 36 cells (`CELL_SPARES` in
  `levels/18-log-jam/src/layout.ts`, from the water to over a picked log's top; it holds still as logs slide), and its
  row and column numbers say `spare`, so `seatSpare` places the toast beside the pond. The numbers and the ring its
  words name count as named things, as on every board. `e2e/tests/level-18-27-hint-off-board.spec.ts` checks it.
- **Hint, off the board (every level, grown):** at the largest text size on an iPhone the toast at the bottom still lay
  over the board's front in eight levels that give no `HintSpare`: the 3 L jug in level 3, the ice hole in 15 and 24, the
  front crystals and the column numbers 1 to 3 in 17 and 26, the front islets in 20, both blue crickets in 21, the stumps
  A1 to C2 in 33. So while the words are grown, every level's board is measured and kept off as a `HintSpare` is
  (`boardBoxes`, `apps/web/src/hintNamed.ts`): a box round each thing in the scene that takes a tap (react-three-fiber's
  own list of them, the piece's unseen tap shape with it, corner to corner as drawn) and the whole card of each of the
  board's painted numbers and letters, named or not. Only a thing that takes a tap or a touch counts, not one that
  answers a hover alone, and one inside another counts with it. A thing over more than 60 % of the canvas, reaching
  more than one and a half canvases out or behind the camera, is the ground or a river under everything and is left
  out (level 15's ice, under half of a small iPhone's screen, is the board and counts). So that the boxes hold still,
  a mesh seen to turn or swell (the turn track spinning round each of level 17's crystals) counts as the ball round it. A level
  that says itself where its pieces are (a `HintSpare`, or labels that say `spare`: 18, 22, 27, 29 and 34) has its board
  measured all the same, its own boxes counted with it: they fell short of what the player taps (level 22's pancakes
  take taps a little past their drum). A level's own box that a measured box holds at least 80 % of is dropped
  (`heldBy`, `HELD_SHARE`), so no piece counts twice (level 22's and 29's drums, level 34's number cards). `seatSpare` then places the toast as for those levels: beside the board, a little
  smaller, or lifted; where no place clears it all, the one that hides the least of each piece, counted as a share of
  that piece (`coverOf`), in its whole room or in a lane beside any one piece; its words shrink for it only where that
  hides a tenth of a piece less (`COVER_WORTH`). In its whole room it stays at the bottom (`low`: lifted, the least
  covering place lay over the middle of level 15's ice, which fills an iPad's screen); in a lane it may be lifted
  (level 29's long hints in an iPad's smallest window, beside the patch over the Hint button). Where the place found
  round the buttons covers none of the board, nothing moves. At the standard size the toast is one line at the bottom
  and is placed as before: the board is asked for only while the words are grown.
  **On an iPad** the play screen's controls stand in one row under the toast, not in its corners. Counted as neighbours
  of its place, with the 20 points it springs in by, they barred every place at the bottom, and the toast fell back to
  its place round the buttons alone: over the arrows and the otter in levels 15 and 24. Controls wholly under the
  toast's own place are no longer counted (`underFoot`, `hintPlace.ts`): the toast never sits lower than that place.
  Where no place clears a board that fills an iPad's screen (levels 15 and 24 at 1024 by 768), the toast stands beside
  the arrows over the ice's rim, its words at their full size (up to 6 % of the board, all of it the ice). The place
  that covers the least of the board is taken only where it covers less of it than the place round the buttons
  plus four times what that place hides of a named thing (`worseThan`, `NAME_WEIGHT`), so a place round the buttons
  over a named thing gives way unless the place clear of it hides much more of the board: in the smallest resized iPad window the place clear of the gold mark on level 21's named cricket was
  lifted beside the board over its back row, and hid more there than the place at the bottom. Elsewhere no place
  clears the board in level 21 on a 667 by 375 phone (its long hints at the standard size under the patch, the rim of
  a front toadstool's tap shape, 2 %), and in that window, 486 by 375, where the boards of levels 15, 21, 24 and 29
  fill it (up to 6 %, 18 %, 6 % and 16 %; level 29 often stands beside its patch there now, clear of it). The test's
  `LEAST` holds each of them to that. Lifted in a lane, the toast may also rise on past a piece that only its slide in
  passes over, where that place hides less (`seatLeast`): in that window level 17's hint before move 4 ("Turn the
  crystal on row 5, column 1 to lean left"), lifted beside the row numbers just clear of row 5's, lay over the corner
  of row 4's card; it now stands 8 pixels higher, over none of it.
  `e2e/tests/hint-off-board.spec.ts` checks it, on the three iPhones, on two iPads and in two resized iPad windows.
- **Level 3 and Endless Jugs, the buttons over a held jug** (Fill, Pour, Empty; `levels/03-two-jugs/src/Scene.tsx`):
  they grow with the words, though they are laid over the 3D scene, as they are the level's controls. Each is drawn at
  least 44 by 44 points. Up to the largest ordinary size they keep their whole words; at the accessibility sizes each
  keeps one ("Fill", "Pour" with its arrow, "Empty"), so that the three still stand in a row between the top bar and
  the jugs' own labels on a small iPhone held sideways. VoiceOver's names stay whole.
- **Hint, sideways on a phone:** the toast keeps clear of the grown Hint button in the right corner.
- **Level 11's Cast off button** (`levels/11-family-crossing/src/Scene.tsx`): its words ("Cast off ➜" and the crew
  under it, "✕ can’t go" included) grow with the words, though it is laid over the 3D scene, as it is the level's
  control and the only place the crew is written out. It is pinned by its top edge, where it stands at the standard
  size, and grows down into the empty canal, between the undo buttons and Hint: grown about its middle, it reached up
  over the raft and hid the people aboard. Grown, it has a little less room above and below its words (padding 8
  points at the standard size, 4 at the largest; line height 1.15 down to 1.05), so that on a 667 by 375 iPhone at the
  largest size it still ends above the hint's words at the bottom of the screen. There the longest crew ("✕ can’t go:
  Daughter + Daughter") still fits on one line, 8 points clear of Hint. `e2e/tests/level-11-cast-off-larger-text.spec.ts` checks it.
- **Words over the scene** (drei's `Html` in the levels): every word a level writes over its 3D scene grows with the
  words, as the shell's do: the name tags, the readouts, the amounts and the scene's own buttons. A word that stands at
  24 points or more (the comic words, like "AH-CHOO!") grows by half, as a title does. Sizes are written with `grownPx(n)`
  (`packages/fx/src/textGrow.ts`), which gives `calc(n px * var(--text-grow, 1))`: at the standard size every one of
  them is as before, to the pixel. Grown, these change too:
  - **The scene's go buttons** ("Row across ➜" in levels 1 and 2, "Sail" in 6, "Fly over" in 7, "Cross" in 5 and 9,
    with the crew under them): one style for all (`GO_BUTTON_WORDS`, `packages/props/src/goButton.ts`). The button is
    pinned by its bottom edge where it stood, and grows up; its words wrap onto a second line rather than run off a
    small screen (it is never wider than the screen less 80 points each side, for the undo buttons and Hint), and its
    padding and line height shrink a little as they grow, as level 11's Cast off does.
  - **Keeping off the shell's bars:** a word that stands near a corner (level 8's "Pour into…", level 10's GOAL, level
    17's turns badge, level 18's and 19's patience readouts) is moved, grown, the least it takes to keep it off the top
    bar, the undo buttons and Hint, and inside the screen (`useHudClear`, `packages/props/src/topBar.ts`). Level 8's
    does so at the standard size too, where it lay under the pour counter on a phone held sideways
    (`e2e/taps/tests/level-8-pour-into-whole.spec.ts`). Name tags
    that spread apart (levels 5, 9 and 11) count those bars, and the go button, among what they keep off. In level 5,
    where four grown tags on a bank find no place clear of everything on a small iPhone, a tag keeps off the bars and
    the Cross button before the other explorers' figures, so every button still takes a touch at its middle. Grown,
    the tags and these readouts also keep inside the screen's safe area (`safeInsets`), which the wider tags reached
    beside the Dynamic Island. While Hint's words show, the tags of levels 5, 9 and 11 keep off them too: on a small
    iPhone the grown tags reached the bottom of the screen, where no place for the hint cleared them all. In levels 9
    and 11 the room a grown label keeps off a figure grows with the words (3 pixels at the standard size, 6 at the
    largest): a figure is boxed flat, so a hat or an elbow reaches a little past its box, and along a label twice as long that
    edge covered twice as much (on an iPad mini at the largest size, up to 72 square pixels of level 11's thief and
    64 of level 9's Tuk; `e2e/tests/level-9-11-tags-apart.spec.ts` allows 48). At the standard size the tags of levels
    5, 9 and 11 don't count the bars, which nothing reaches there, and are placed exactly as before.
  - **Levels 17 and 26's moonset banner** ("🌙 N turns until moonset"): grown on a small iPhone held sideways, it is too
    wide for the gap between the top bar's two ends and steps down below the bar, where it lay over the board's back
    row and row number 1. The board steps down with it: the scene is drawn lower by as many pixels as the banner
    stepped down (the camera's view offset, which shifts the picture without turning it), as far as the board's front
    numbers stay whole above the screen's bottom edge (`TurnsBadge`, `levels/17-moonbeam-mirrors/src/Scene.tsx`). Where
    the banner needn't step down, the camera is as the level sets it. `e2e/tests/moonset-banner-clear.spec.ts` checks
    the banner against the board's pieces and numbers as drawn.
  - **Level 3's and Endless Jugs' amounts** ("0 / 5 L" over each jug): grown, each keeps its top where it stood and
    grows down toward its own jug. Grown about its middle, it reached up under the buttons over a held jug at 852 by
    393 (`e2e/tests/level-3-jug-buttons.spec.ts`).
  - **Level 19's and 28's patience:** at the accessibility sizes "🐢 Shelly's patience: 58" was wider than the room
    between the undo buttons and the tiles, and lay over the tiles: it then takes two short lines, "Patience" over the
    number.
  - **Level 5's torch clock:** at the accessibility sizes its heading ("🔥 Torch time") gives way to a flame before the
    minutes, so the clock stays narrow enough to leave the name tags room on a small iPhone.
  - **Level 7's Fly button** on the narrowest iPhone screen (an SE with Display Zoom, 568 by 320): from the second
    accessibility size up it needs its second line, and grew up over the birds, three or four of which no finger could
    reach. There alone it stands low, between the undo buttons and Hint, with the crew under "Fly over"
    (`levels/07-jealous-couples/src/flyButton.ts`). Hint's words then stand higher, and may lie over a bird across the
    gap that the hint doesn't name. `e2e/taps/tests/level-7-birds-free-of-fly.spec.ts` checks it.
  - **Level 9's lantern clock:** at the accessibility sizes it leaves the row beside the Cross button and stands just
    under the top bar, in the middle; the row alone was wider than a small iPhone. When the text size changes while
    the level is open, the clock moves between the two places once: the level's blank-label repair waits for the
    clock only where that size puts it (`e2e/tests/level-9-text-size-change.spec.ts`).
  - **Level 1's wolf:** its "GRRR!", "!" and "*burp*" step the least it takes off the bars too (`clearOfBars`): grown,
    "GRRR!" rose with the wolf's leap under the first-play guide's Skip button on every phone, and under the move
    counter at 667 by 375 (`e2e/tests/speech-bubbles-larger-text.spec.ts`).
  - **Level 14's "SPLOOSH!":** the frog's "Blub!" keeps below it at the word's grown size, half as large again at the
    largest: worked out at the standard size, "Blub!" ran into it on every phone and on an iPad
    (`e2e/tests/fail-words-apart.spec.ts` plays the loss at the largest size too). Bubbles that keep apart by
    themselves are lifted apart once every one of them has been placed for the frame: while the camera glided in on
    the frog, grown "*yaaawn*" and "Zzz…" drew a frame into each other at 956 by 440.
  - **Level 8's flask plaques:** they stand in the scene, so the whole plaque is drawn larger (its words twice as
    large, the plaque narrower against them), raised a little so it still sits above its flask, and Hint keeps off it
    at its grown size.
  - **Level 12's scales:** once the words grow at all, the panels take the two sides of the screen, so the coins keep the
    middle: on the left one column with the Clues switch, the scales' line, the weighing ledger and the key to the
    coins' marks, which scrolls (fading at an edge that hides words) between the undo buttons and Hint; on the right
    the Clear, Weigh and Name the fake buttons, one above the other. The Clues switch heads the left column because,
    as the fourth button on the right, it scrolled below view under Hint on a phone held sideways (667 by 375 from the
    first accessibility size, 852 by 393 at the largest), where a touch meant for it met the scene or Hint. There it wears the panels' dark colours, not the plain buttons' faint wash: on the light wall its words read at 1.4 to 1 (`e2e/tests/level-12-clues-contrast.spec.ts` asks 4.5). Its
    bubbles over the scales ("Perfect balance!") step the least it takes off the bars (`Bubble`'s `clearOfBars`):
    grown, one reached up under the top bar on an iPad at 1024 by 768. The count on Weigh ("3 left") is left to its VoiceOver name and the ledger,
    and on a short screen "Tap coins to load the pans." is left out until the pans are loaded.
    The lowest pages held upright take the same two columns at the standard size too (`LOWEST_UPRIGHT` in the level's
    `Scene.tsx`).

## What does not grow

- Numbers and letters painted on a board in the scene (`PlaceLabels`): they are part of the scene's drawing, sized to
  their place on it, and keep a smallest size on the screen of their own. VoiceOver reads each from its piece's name.
- Level 19's plaque under the picture, painted on the frame in the scene; and marks with no words, like level 17's
  "!" over a toad about to turn, and a sleeper's "z".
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
- `e2e/tests/hint-off-pieces.spec.ts` plays levels 22 and 29 at the standard and the largest text size, at the
  three iPhone sizes with their safe areas and at two iPad sizes (1024 by 768, 1366 by 1024), taking Hint before
  each move of the win Hint leads to: the toast, come to rest, covers no piece (each pancake's and each toadstool's
  tap shape, read from the scene as drawn) and no button, is whole on the screen under the top bar and inside the
  safe area, has words no smaller than the standard size, and closes with a tap on its ✕.
- `e2e/tests/level-34-hint-off-numbers.spec.ts` does the same for level 34 at the same sizes: the toast, come to
  rest, covers no burrow number's card (read from the scene as drawn), named or not, and no button.
- `e2e/tests/hint-off-board.spec.ts` plays levels 3, 15, 17, 20, 21, 24, 26, 29 and 33 at the standard and the largest
  text size, at the three iPhone sizes with their safe areas, at two iPad sizes (1024 by 768, 1366 by 1024) and in two
  resized iPad windows (589 by 491, 486 by 375), taking Hint before each move of the win Hint leads to: at the largest
  size the toast, come to rest, covers no thing that takes a tap and no number's card (read from the scene as drawn;
  where no place clears the board, no more of it than the test's `LEAST` allows), and at
  both sizes no button, is whole on the screen under the top bar and inside the safe area, has words no smaller than the
  standard size, and closes with a tap on its ✕.
- `e2e/tests/hint-names-in-view.spec.ts` plays every level at the largest size, at the three iPhone sizes with
  their safe areas, taking Hint before each move of the win Hint leads to: the toast, come to rest, covers none of
  the marks that came up with the hint, no board number or letter its words name, no box a level gives for a thing
  its words name (`HintNamed`), in level 8 neither flask its words name nor any of the three number plates (read
  from the scene and the page as drawn), and no button; it is whole on the screen under the top bar and inside the
  safe area, and its words are no smaller than the standard size. Level 8 is played once more at an iPad mini's
  size (1133 by 744). A last group turns level 30's scene quickly with a hint up, and checks that the words, once
  the scene has come to rest, are no smaller than a new hint's there, and as large as before once it is turned
  back with the same hint still up. A second group taps the piece each
  level's first hint rings, and looks again where Hint's mark then moves on (from the jug to the pump). `apps/web/src/hintPlace.test.ts`
  and `hintNamed.test.ts` hold the sums.
- `e2e/tests/scene-words-larger-text.spec.ts` plays every level at the standard and the largest text size, at the
  three iPhone sizes with their safe areas and at two iPad sizes (1024 by 768, 1366 by 1024), and looks at its start
  and after its first two winning moves: every word over the scene that shows at both sizes is drawn twice as large at
  the largest (a word of 24 points or more half again as large), read as drawn, scaling included; and, grown, no two of
  them lie over each other, none runs under the top bar, the undo buttons or Hint, off the screen or into the safe
  area, and a touch at the middle of each scene button meets it.
- `e2e/tests/speech-bubbles-larger-text.spec.ts` plays level 12's first weighing and level 1's losing first crossing
  at the standard and the largest text size, at the three iPhone sizes with their safe areas and at two iPad sizes
  (1024 by 768, 1366 by 1024). A bubble shows for about a second, and a large screen drawn in software gets a frame
  every 0.4 s or so, so from the move on the page's clock moves only as the test steps it, 16 ms a frame, and a
  recorder reads every bubble on every frame once it has popped in: its words are drawn twice as large at the largest,
  and grown, on no frame does it lie under the top bar, the undo buttons, Hint or the first-play guide's words and Skip
  button, or run off the screen. The scene words check above seldom meets a bubble, and passed with their words stuck
  at the standard size. The shell's fades (the guide stepping aside at the first move) are the browser's own, on its
  animation clock, which the test's clock doesn't move: before the move the test waits for that clock to reach the
  page's. Behind it, on the second play, the guide's fade waited some 16 s to begin, and its words stood over level 1's
  "GRRR!" on every stepped frame; at real speed the guide is gone about a second after the move, three before "GRRR!".
- `e2e/tests/touch-layout.spec.ts` checks that the graphics switch has the height and the line of its neighbours
  and its own width at four text sizes, with its word and small switch whole inside it.
- `e2e/tests/levels-31-35-larger-text.spec.ts` does the same on each level of Harvest Hollow (31 to 35) at the
  largest size: the rules card, the play screen with a hint, and the loss card (31, 32, 34) or the win card (33, 35).
- On a device: see the owner's how-to, or set Settings, Accessibility, Display & Text Size, Larger Text, turn on
  Larger Accessibility Sizes, drag the slider to the end, and come back to the game.
