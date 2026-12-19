# Endless Jugs

A mode that deals out two-jug measuring riddles one after another, made in code. It is reached from the level
map by one card after the last world, and is always open. The last level's win card leads to it too: its gold
button, where other levels have "Next level", is "Play Endless Jugs". Once every level is solved, the sideways map
opens on this card, ringed in gold as the level a player is up to would be (e2e/tests/game-end.spec.ts). It is level 3 (Two Jugs) with other numbers: the same
yard, pump, river, duck, moves and sounds.

| File | What it holds |
| --- | --- |
| `apps/web/src/endless/jugRiddles.ts` | The generator: a seeded random stream, the check of each draw, the rise in difficulty, and the riddle as a level. Plain functions. |
| `apps/web/src/endless/EndlessJugs.tsx` | The mode: holds a run in memory and shows each riddle in the play screen every level uses. |
| `levels/03-two-jugs/src/rules.ts` | `makeRules(spec)`: level 3's rules for any two jug sizes and goal. Level 3 is `makeRules(LEVEL_3)`. |
| `levels/03-two-jugs/src/Scene.tsx` | `makeScene(spec)`: level 3's scene with those numbers on its sign, labels and buttons. |
| `apps/web/src/screens/LevelMap.tsx` | `EndlessSection`: the card on the map. |

## A riddle

Two jugs of different whole sizes, 2 to 15 litres, both empty, and a number of litres to get into one of them.
The moves are level 3's: fill a jug at the pump, empty it into the river, or pour one into the other until it is
full or empty.

The generator draws the two sizes and the goal from a seeded stream (`seededStream`, mulberry32) and keeps a
draw only when `checkRiddle` passes it:

- the engine's breadth-first search (`solve`, the one behind every level's Hint) wins it on the very rules the
  player will play. The number of moves it needs is the riddle's **par**: the "best" in the top bar and the
  three-star target;
- the par is at least 3. Fewer is no riddle: fill a jug, or fill one and pour once;
- the par is at most 10. Each move takes about 2.7 seconds to play out, so more is a chore;
- the sizes share no factor: 4 and 6 litres are 2 and 3 litres with every number doubled;
- it is not level 3 itself (3 and 5 litres, measure 4).

There are 267 such riddles (`everyRiddle()`), by par: 78 of 4 moves, 64 of 6, 67 of 8 and 58 of 10. A two-jug
riddle from empty jugs always has an even par: each useful step is a fill and a pour.

## A run

`riddleRun(seed)` is one run: riddle 1, 2, 3 and so on, the same for the same seed. The difficulty rises gently
with the riddles solved (`parBand`, `sizeCap`):

| Riddle | Par | Largest jug |
| --- | --- | --- |
| 1 to 3 | 4 | 9 L |
| 4 to 6 | 4 to 6 | 12 L |
| 7 to 10 | 6 to 8 | 15 L |
| 11 on | 6 to 10 | 15 L |

From the eleventh riddle the band stays wide, so a long riddle is followed by shorter ones as often as not.
A run does not repeat a riddle while the draws still find a new one in its band.

The seed of a run is taken from the clock and `Math.random` when the mode opens. On the website `?seed=7`
fixes it, for the tests and for replaying a run; the app build ignores it, like `?all` and `?debug`.

## What it keeps: nothing

The run (its seed, the riddle the player is on, the stars won so far) is held in memory by `EndlessJugs`.
Nothing is written to the device and nothing is sent: no stars are saved, the star total on the map does not
change, and a riddle left unfinished is gone. Leaving the mode, or the game, ends the run, and the next visit
starts a new one. The win card says the run so far: "3 riddles solved this visit, 8 stars."
A level's moves are kept while it is being played (`levelSave.ts` in the engine); an endless riddle's are not.
`EndlessJugs` passes `keepsNothing` to the play screen, which then neither reads a save nor writes one.
`e2e/tests/endless-jugs.spec.ts` holds this: one move into a riddle, back on the map, and after ten wins, the
page's storage is as it was before.

If the mode is ever to keep something (a best run, the riddles solved in all), the privacy texts change with it.

## What it shares with every level

Each riddle is shown by `PlayScreen`, as a level is, so these are the levels' own:

- the moves list for VoiceOver (docs/voiceover.md): "Fill the 4 litre jug", "Pour the 4 litre jug into the
  9 litre jug", and after each move "4 litre jug: empty. 9 litre jug: 4 litres.";
- Larger Text (docs/larger-text.md), Reduce Motion, the Sound and Music switches, and the app's touch response;
- Undo, Redo, Restart and Hint. The hint is the solver's next move, as in every level.

The screen says "Riddle 4" where a level says "Level 4" (`noun`), and the win card's gold button says
"Next riddle" (`nextLabel`). Its music is the Meadow River's.

## Tests

- `apps/web/src/endless/jugRiddles.test.ts`: over seeds 1 to 40, 30 riddles each (1,200 made, over 200
  different): each is won in exactly its par by the engine's solver and by a second search written in the test,
  none is trivial, too long or a doubled copy, each lies in the band for its place in the run, and the same
  seed gives the same run. Level 3's own words and six moves are as they were.
- `e2e/tests/endless-jugs.spec.ts`: twenty riddles (runs 7 and 2026, ten each) won from the moves list alone,
  at both sideways iPhone sizes. The test reads each riddle from its rules card, finds the fewest moves by a
  search of its own, holds the card's par to it, and presses those buttons with the keyboard. It also holds
  the map's card, Reduce Motion, both grown text sizes, and that nothing is kept on the device.
- The accessibility checks behind the store's answers take in Endless Jugs as they take in the levels, at run 7
  (`?seed=7`), through the helpers in `e2e/endlessJugs.ts`, which win a riddle by a search over the game's own
  rules and find a jug by its size, so they hold whatever riddle a run deals:
  - `e2e/tests/reduced-motion.spec.ts`: with Reduce Motion on, no fly-in and a still scene for riddle 1 and for the
    riddle after "Next riddle", Hint's ring and gold button holding still, and a still scene behind the win card;
    at both sideways iPhone sizes and at an iPad's smallest window. Endless has no controls that settle the view a
    frame late, so its camera may move once as a riddle opens, straight to its view: a slow drift drawn late in
    software still shows as a second move. Held still is not faded: the hinted button is read gold, with no filter,
    opacity, blend, mask or clip on it or on any box that holds it, drawn (not hidden), and no other button gold, as
    the buttons are put on the page, at once and again six seconds on. With the setting off, the scene moves and the gold button pulses, and
    every other button over the jug holds still, so the measures are not blind and the pulse is where the hint is.
  - `e2e/tests/color-words.spec.ts`: what the jugs' foot colours, the gold label at the goal, the gold hinted
    button and the greyed buttons show is said in words too (each jug's label, the goal's pill, Hint's words, a
    greyed move's reason when tapped). Hint is asked where two or more of the jug's buttons are live (a riddle's first
    hint is a Fill, with the jug's other buttons greyed): the named button must be drawn gold, and no other button
    gold or with its ring. The riddle's first hint, the Fill at the start, is checked on its own: its button's own
    background must be gold (every colour of its gradient), as the greyed buttons beside it would make it stand out
    without its gold, and no other button gold or with its ring. In both, the pulse must sit on the hinted button
    (this spec runs with motion on): its animation running, and none on any other button, live or greyed, whatever
    its name, nor on anything inside one (its words, or its ::before and ::after). Gold greyed by a filter, faded
    by opacity, mixed with the scene under it by a blend (mix-blend-mode), or cut away by a mask or a clip, on the
    button or on a box that holds it, or a background that lets the scene through, is no gold; nor is a gold button
    that is not drawn (hidden, or with no box on the page). Each look is read three times, at once, 3 and 6 seconds
    on, so gold or a pulse that fades or comes late fails; and the gold is read as the buttons are put on the page
    too, before any frame draws them, as a read after they show comes a second or more later where the page is slow
    (an iPad's size, drawn in software), and gold that late passed it. (There the Overlay's root is still hidden and
    the menu pops in from nothing, so only how the button is drawn is judged, not whether.) Hint is also tapped with
    a jug already held, the jug its first hint names: the gold then comes to buttons already on the page, which no
    first look sees, so the buttons and Hint's words are read at every frame the page draws and at every change of a
    button's look. The named button must be gold, with nothing veiling it, within one frame of the words (on the clean
    game, the very frame), the change that turns it gold must give its whole gold at once (no fade-in), and every
    frame drawn in the 2.5 seconds after must keep it (no dimming a moment later); then its looks are read three
    times as above. All at both sideways iPhone sizes and at an iPad's smallest window.
  - `e2e/tests/contrast.spec.ts`: the riddle at its start, Hint's words with the jug's buttons up and the jugs one
    move before the win, at the four sizes; the rules and win cards at one size, as the levels' cards are; and the
    map's card with the levels'.

## Other kinds

This is one kind of riddle, to try the idea small. A kind needs: rules that take their numbers as data, a scene
that draws any such numbers, a check by `solve`, and a band of pars. Level 8's three flasks (pour only) is the
nearest next one; its pars are odd and even, and its riddles less alike than two jugs'.
