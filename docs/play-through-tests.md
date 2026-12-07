# Play-through tests

`pnpm test` checks each riddle's rules. These tests check the game itself: they open the production
build in a phone-sized browser with a touch screen and play it.

```bash
pnpm install
pnpm test:e2e          # pnpm build and pnpm build:app, then the tests
pnpm test:e2e:built    # the tests alone, against the apps/web/dist and dist-app that are already there
```

Run one part:

```bash
pnpm test:e2e:built --project=iphone-landscape     # one screen size
pnpm test:e2e:built -g "level 12"                  # one level
pnpm test:e2e:built level-1-by-taps                # one file
```

The whole run takes about 50 minutes on four cores without a graphics card, since every scene is
drawn in software at a few frames a second and every move takes as long as its animation.
With a graphics card it is much faster.

## What is tested

Three screen sizes, all with touch and the phone held sideways:

| Project | Size | Stands for |
| --- | --- | --- |
| `iphone-landscape` | 852 by 393 | a current iPhone |
| `iphone-small-landscape` | 667 by 375 | a small iPhone |
| `app-iphone-landscape`, `app-iphone-small-landscape` | the same two | the app build (`apps/web/dist-app`), for `about.spec.ts`, `voiceover.spec.ts` and `contrast.spec.ts` only, and the About check of `touch-layout.spec.ts` |
| `ipad-landscape` | 1024 by 768 | an iPad held sideways, its smallest window; only `level-5-newcomer.spec.ts` runs here |
| `iphone-largest-landscape` | 956 by 440 | the largest iPhone; only `layout.spec.ts`, `larger-text.spec.ts`, `place-labels.spec.ts`, `crowded-spots.spec.ts` and `hint-names-in-view.spec.ts` run here |

All other files run against the website build. The app build differs from it on the About screen alone
(see `docs/about-screen.md`), so that screen's tests run against both.

| File | What it does |
| --- | --- |
| `e2e/tests/levels.spec.ts` | Every level: opens it as a player who solved the earlier ones, taps through the rules card, plays the shortest solution, and checks the top bar's counter while playing, the win card, three stars, the saved stars, the map's star count, and that the next level opens. Saves a screenshot of each win. |
| `e2e/tests/level-1-by-taps.spec.ts` | Level 1 by taps on the screen alone, from a fresh level map to the win card and on to level 2. Also a loss: the "Oh no!" card, and undo. |
| `e2e/tests/level-5-newcomer.spec.ts` | Level 5 as a newcomer meets it, by touches on the screen. A tap on each explorer's name label picks that explorer, on the start bank and on the far bank (there with Juno standing in front of Bram), a second tap puts them back, and a third label is refused while two are picked. The refusal note and the hint cover no label. The rules card says how to earn three stars by the torch, not the crossings, and the loss card gives the minutes the walk took; both fit, with their buttons in view, at the standard text size and at the largest. |
| `e2e/tests/crowded-spots.spec.ts` | Spots where two things on the play screen crowded each other on Apple's simulators, at 667 by 375 (iPhone SE, no safe area), 852 by 393 and 956 by 440, each with its iPhone's safe area held sideways (59 and 62 points at the sides, 21 at the bottom), played through Chromium's safe-area override. In every level, the hint's words keep 6 pixels from each control in the bottom corners (Hint; Undo, Redo and Restart), with the level's own first hint and with a longer one put in its place; levels 21 and 29 also at the largest text size. In levels 26 and 17, no seen letter of the sleeping toad's "z Z z" lies under the red "!", the moonset pill or the counter, looked at every 100 ms over a whole round of the letters. On every board that paints place numbers or letters (levels 13, 15, 16, 17, 18, 23 to 27, 32, 33, 34), nothing laid over the scene as page HTML (the toad's snore, the red "!", the moonset pill, Dottie's grumpy note, the bubbles and comic words) that can be seen meets the disc of any label: looked at every 100 ms for 3.2 seconds at the start and six times after each move of the shortest win but the last (level 17's snore once passed over row 5's number). (The bunny burrow that a hint leaps over stands on a solid disc: `place-labels.spec.ts`.) |
| `e2e/tests/hint-names-in-view.spec.ts` | The hint's words never lie over what they name, at the largest text size, at 667 by 375, 852 by 393 and 956 by 440, each with its iPhone's safe area. Every level is played along the win that Hint itself leads to, with Hint tapped before each move. Once the toast has come to rest, it must cover none of the marks that came up with the hint (the meshes named `hint-mark`, each at the top of its pulse; a ring that was there before the tap, round a pick, is not Hint's; every hint must have one), no board number or letter that its words name (on a board that numbers rows and columns alike, the one the words mean, told by how the labels stand: column numbers in a line across, row numbers in a line from back to front), nothing else its words name that Hint draws no mark on (every box a level gives for such a thing, the objects named `hint-named`; and in level 8, read from the scene and the page as drawn, the glass of both flasks the words name and the number plates of all three flasks, "0 / 5 L", which must all be found), and no button of the scene or the bars; it must be whole on the screen, under the top bar and inside the iPhone's safe area at the left, the right and the bottom, with words no smaller than the standard 16 pixels. A toast that never holds still for three looks fails the play-through. In the levels that give such boxes (8, 10 and 22), every hint must show one. All this is read from the scene and the page as drawn, not from what the game says it keeps clear of. Every cover along a level's way is gathered into one failure. The moves go through the debug hook, so nothing is picked up on that way: a second group opens each level once more, takes its first hint and taps what the hint rings. Where that picks the piece up and Hint's mark moves on or a new one comes (the ring goes from the jug to the pump), the toast, still up, is looked at again, without the rings the game marks as a pick's own; the levels where that must happen are listed in the file (`PICK_BRINGS_A_MARK`). A third group plays level 8 once more at an iPad mini's size held sideways (1133 by 744, set in the test, on the `iphone-landscape` project only): there the toast stands over the bottom bar, where the flasks' plates are. A fourth takes a hint in level 30 and turns the scene quickly by one finger with the toast up (the hint's five seconds are stretched for this test alone, as a scene drawn in software is often still turning when they end). The turn must have made the words smaller on the way. Once the scene has come to rest, the toast must cover nothing; then the camera is put back where it was, the same hint still up, and the words must be as large again as before the turn (they used to shrink on the way and stay small). Last, the camera is put where the turn ended and a new hint asked there: the words of the hint that was turned under, at rest there, must have been no smaller than the new hint's. The page's safe area is read back, so a browser that did not take it fails the test. Level 17's hint once hid the pond's front row, the ringed crystal and the column numbers it named. It plays every move of every level, so it takes about as long as `levels.spec.ts`; run one level with `-g "level 17 "`. |
| `e2e/tests/level-5-torch-clock.spec.ts` | Level 5: no explorer's name label is drawn over the torch clock while explorers cross, at the size it runs at and at the largest iPhone (956 by 440). It plays the shortest win and looks every 120 ms through every crossing: a label whose box meets the clock's must lie under it. Mid-bridge the walkers stand just under the clock; their labels keep off it where they can and pass under it where they can't. |
| `e2e/tests/level-9-11-newcomer.spec.ts` | Levels 9 and 11 as a newcomer meets them, by touches on the screen. A tap on each name label picks its own traveller, on the start bank and on the far bank (level 11's most crowded far bank on its shortest win), a second tap puts them back, and a third is refused while two are picked. In level 9, the Cross button says "too long" when the pair would outlast the lantern, the rules card says how to earn three stars by the lantern, not the crossings, and the loss card gives the minutes the walk took; both fit, with their buttons in view, at the standard text size and at the largest. Before each tap the test waits, on the page's own drawn frames, until every label is switched on and has held still: after a move the labels come back on one at a time, and a touch on one still off goes to its neighbour. |
| `e2e/tests/level-9-11-label-relight.spec.ts` | Levels 9 and 11: a touch on a name label right after a move, while the labels are still coming back one at a time (level 9's are drawn but switched off until their turn; level 11's come back already on). After each move a touch lands on a label of the side that may move next, one that has held still for a frame, and it picks that label's owner or nobody, never a neighbour whose label was already on. A touch is judged only if the finger was on that label when it came down (a label can slide away first, and then the touch is on the scene). In level 9 the touch is made only on a label still off, at a point of its drawing that a lit neighbour's unseen touch pad reaches over, the touch that went to that neighbour before the fix; if every label comes back first, that move has no touch. The test plays on, starting the level again when its round of moves is done (six in level 9, the shortest win but its last move in level 11), until enough judged touches have landed in the gap: in level 9 two whose finger came down on another traveller's label button while the touched label was still off (one is enough to catch the old fault), in level 11 three while some label was still missing. It gives up after 40 moves in level 9, 30 in level 11, and fails, so it cannot pass by tapping too late or by touches that could not show the fault. How many touches land in the gap depends on the machine's load (with three browsers at once, a third or fewer can), so the number of moves is not fixed; the move, the wait for the game and the choice of label are one call into the page, so that only one trip to the test and back comes between the end of a move and the touch. |
| `e2e/tests/first-play-guide.spec.ts` | Level 1's first-play guide, by taps alone. On a fresh start its ring is over the wolf, then over the boat, and a tap in the ring's middle reaches each through it; its words and Skip keep clear of every button and the counter. With a sheep in the boat it rings that sheep where it sits and says "Take it out"; a tap there takes it out and the guide is back on the wolf. It steps aside while the boat is away and comes back at the start after an early loss and Undo, or a crossing alone and back, until the wolf has crossed first; after that it stays gone, after an undo and a restart of the app too. Skip and leaving the level end it for good. It stays a quiet note for a screen reader as its words change. No other level shows one on a fresh start. |
| `e2e/tests/locked-level-note.spec.ts` | A new player's taps on locked levels on the map: each brings up a note that names what opens the level ("Solve level 1 to open level 2.", or for one further on, where the player is up to), wholly on the screen, clear of the header, in a live region; the level does not open, and the note goes by itself. |
| `e2e/tests/progress.spec.ts` | Stars and the sound setting survive a restart of the app; locked levels stay locked; the map lists every level. |
| `e2e/tests/scene-loading.spec.ts` | A level is never a blank screen. The app's loading mark shows until the game has started. A level's loading sign stays until its scene is drawn (the test holds the shaders back). A scene that is still not drawn after the game's 30 second wait gets the card over the sign, never a bare screen, and the card goes by itself if the scene is drawn late. A device that gives no 3D context, or a dead one, gets a card with "Try again" and "All levels", and both work. A context lost while playing brings the same card if it stays lost, and nothing, not even for an instant, if it comes back within a second. |
| `e2e/tests/one-sound-engine.spec.ts` | One sound engine for a whole sitting. One page is opened once, and every level and then Endless Jugs is entered from it and played for a move or two, with no reload. The engines made are counted twice over: the page's `AudioContext` constructor is watched from before the game starts, and the browser's developer tools report every engine it creates. A second engine fails the test, which names the level it was made after. Played twice: with the music on (one engine, running, its clock going, the music on it, and the level at the one output, where music, effects and level sounds now meet, stays under full scale), and with the music off, where a meter at the engine's output (an AudioWorklet that reads every sample on its way to the speakers) must hear each level's moves, and every sound started must be on that engine and reach the output. Level 8's tap on an empty flask ("plip"), which no move makes, is tapped through the touch screen, and the pond levels (15 and 24) are played by the arrow keys: the otter's push-off sound belongs to the press, and the slide's other sounds are started in drawn frames, which a slow test machine can miss. The count of Web Audio nodes alive is taken on the map after each level: its middle value in the second half of the sitting must not be well above that of the first half (with the music on it swings from reading to reading, since the music plans twelve seconds ahead), and with the music off the sitting must end with none of a level's nodes left. Played at 852 by 393 only; each sitting takes about fifteen minutes. `packages/fx/src/oneSoundEngine.test.ts` holds the same rule in `pnpm test`, by reading the source. What it cannot show: how the sounds sound, and how iOS treats the one engine around a call or the silent switch. |
| `e2e/tests/back-from-background.spec.ts` | Leaving the game and coming back, in every level: at rest (in both orders of leaving: hidden first, then the sound stops; and the usual order on an iPhone, the sound interrupted first, then hidden), in the middle of a move, in the middle of a loss, in the middle of the winning move (its four-note fanfare must be heard once the game has caught up), and a call that comes in during a loss. A test browser's page cannot really be sent away, so the test stands in for the system inside the page: it tells the page that it is hidden, stops every timer and frame while the clock goes on, stops the sound engines from outside, and after five seconds lets all of it go on at once. After each return nothing may be heard of what the game asked for while away or while it caught up, no sound that was cut short may go on, the move or the loss must be finished and Undo must work by touch, and the next tap must sound on an engine whose clock is going. The engines come back "suspended" in one return and "interrupted" in the others (the two states WebKit's own tests show after an interruption). Played at 852 by 393 only. What it cannot show: how iOS itself stops and restarts sound; `packages/fx/src/soundLife.ts` rests there on the Web Audio standard and WebKit's tests, as read. |
| `e2e/tests/one-3d-context.spec.ts` | One 3D context for a whole sitting (`docs/one-3d-context.md`). The test counts the canvases that are handed a WebGL context and fails if a second one is made while the first is good: map, level 1, "Next level" to level 2 (the same canvas element), a third level with SD to HD and back, two Endless Jugs riddles in a row, and a level after that. On the map no canvas is in the page, and the kept context holds the same few objects after each level. "Try again" on a scene that was only slow keeps the context. A context lost for good while playing, or taken away on the map and not handed back, is replaced by exactly one new one, which is then kept; one that is handed back is drawn in again. A device that gives no context is asked again at each try. A context lost in a level and handed back only after the "can't be shown" card has come: the card goes by itself and the same context draws. A context lost while the page is hidden (an iPhone app in the background), handed back while hidden, after the return, or never: the level comes back with its moves, in the same context, or in one new one after "Try again". A context lost at the tap on "Next level": the next level draws in one new context. And the real-tap harness (`e2e/taps/harness.ts`) reads the open level's scene, not an earlier level's, in a sitting of three levels. Played at 852 by 393 only. |
| `e2e/tests/left-screens-freed.spec.ts` | A screen the player has left is taken apart a moment later (`apps/web/src/freeLeftScreens.ts`), so that Safari's Reader check keeps one element of it, not the whole screen. The test holds one element each of the map, level 1 and About, leaves each screen, and checks that the held element was taken out of it; the map in use stays whole and still opens a level. Chromium frees left screens anyway, so this is how the fault shows here. |
| `e2e/tests/reflections-after-lost-context.spec.ts` | A context lost and handed back while level 1 is played, twice: the level is as bright as before the loss (before the fix it stayed about 14% darker, its world's reflections gone), the reflections are drawn again once for each return and not at every frame, the renderer holds as many textures as before, and the level still plays. |
| `e2e/tests/quality-switch.spec.ts` | The HD graphics switch pressed in the middle of a level, on and off again, with Reduce Motion on and off, in every level whose sparkles have more dots in HD (found from the levels' source). drei makes new sparkle points with a fresh shader when the count changes; the test records every shader handed to WebGL and fails if drei's unguarded sparkle shader, which can blank the whole scene, is ever among them, and checks that the scene is drawn after each press. Played at 852 by 393 only. |
| `e2e/tests/rotate-tip.spec.ts` | The "Turn your phone sideways" tip: shown on the website in an upright window up to 600 wide (an iPhone held upright, and iPad windows of 590 and 320 by 820); never shown in the app build, whose upright windows are always an iPad's. Played in `iphone-landscape` and `app-iphone-landscape`. |
| `e2e/tests/layout.spec.ts` | Levels 1 to 3 at all three sizes: the rules card's button is whole without scrolling, and no button, counter or hint text overlaps another or leaves the screen, also with level 3's jug menu open, which must keep clear of both jugs' labels too. |
| `e2e/tests/touch-layout.spec.ts` | Touch areas, at all three sizes, at an iPad's two (1024 by 768, 768 by 1024) and at an upright phone's (393 by 852). Apple asks for 44 by 44 points; some buttons are drawn smaller, and carry an unseen pad (`.touch-44` in `index.css`; levels 3 and 12 pad their own buttons in their `Scene.tsx`). For every button of the play screen's two bars, the rules card, the first-play guide and the "Oh no!" card, the map's two corner buttons, the About screen's back button, its tabs (each chosen in turn; the app build's four are checked in the app projects), Reset progress, and the scenes' own buttons of levels 1, 2, 3, 5, 6, 7, 9, 11 and 12: each point of the 44 by 44 square about the button's middle must reach that button and no neighbour, and no touch more than 4 points beyond the drawing may reach it (7 in level 12, whose "Clues" button is drawn 32 high; 1 for the buttons that are drawn large enough and carry no pad). Each screen is measured once the buttons it names are in view and at rest, with up to 20 seconds to get there. |
| `e2e/tests/level-3-win-after-pour.spec.ts` | Level 3's win celebration (the gold sign, ring and sparkles) and that of two Endless Jugs riddles in a row come once the winning pour has played, never in the winning move's first drawings. The moves are played from the moves list by the keyboard; the open scene and the page are read after every React commit and in every frame, so a celebration put in by one commit and taken out by the next is seen. Once it has come it must stay. |
| `e2e/tests/hint.spec.ts` | Hint where no win is left: in level 20, after a start that cannot win, a tap on Hint shows the line that says so, whole on the screen and clear of every button, at the project's size and at 956 by 440 (the largest iPhone); no hint is counted. Also: a restart forgets the hints, so the run after it earns three stars. |
| `e2e/tests/contrast.spec.ts` | Text contrast, from pictures of the page (see `docs/text-contrast.md`): every text, number and line icon of the level map (a new player's, with locked cards, and with every level open), of every About page and the reset question, and of the rules, hint, "Oh no!" and "Solved!" cards reads at 4.5 to 1, or 3 to 1 for large text and icons. It sets its own four sizes (three iPhones sideways and an iPad), so it runs in `iphone-landscape` and `app-iphone-landscape` only. |
| `e2e/tests/undo-during-loss.spec.ts` | Every level that can be lost (23 of them): the losing move, then a tap on the bottom bar's Undo through the touch screen as the loss scene begins. The tap must land on Undo and undo before the "Oh no!" card comes; afterwards the level must be exactly as before the losing move (position, move count, the camera on the whole scene), with Redo ready, no card even after the card's time, and no saved stars. The way to each loss is found from the level's own rules. Drawn in software a frame can take a second, so this test alone makes the card wait 20 s longer than in the game; the loss scene itself plays as it does in the game. |
| `e2e/tests/undo-loss-sounds.spec.ts` | What is heard after an undone loss, in every level that can be lost and in both kinds of loss where a level has two (the Moonbeam levels: the toad's sneeze, and the moon setting). Nobody listens: the test watches the browser start each sound, and the page's timers. It plays the loss once to learn which timers start a sound, plays it again with those timers held, taps Undo through the touch screen, and then lets every timer run that the game did not cancel. No sound may start from a timer set during the loss, and no other sound either, bar the ones pieces make going back (listed in the file by level). It hears tones and noise sounds (a splash, a poof) alike. Holding the timers makes the result the same on every run: without it, it would hang on where in a fifth of a second the tap lands. No leftover is let through. |
| `e2e/tests/undo-during-hops.spec.ts` | Levels 18 and 27 only (one scene): Undo while the duck of the loss scene is still hopping, where each hop has a boing. The loss is played once and left alone, then brought back with Redo and undone at several moments of the hops: by a click that a script makes at a set moment, which React treats as no input and so redraws the scene a moment later, and by the Z key, a real input. No boing may start after the undo, and a loss left alone, before the undos and after them, must have one boing for each hop the scene began: on a test page that sets `window.__hopsBegun`, the scene notes each hop as it begins (a page without that list, every player's, skips it). Boings are counted once the scene's sad trombone has played, since the boing of a last hop can come after the loss card. The test hears tones only (the boing is one), not the noise sounds such as the splash. It runs at the phone's sizes and once on a very small page, which draws about twenty frames a second here instead of six. Nothing is held: timers and frames run as they do. A hop begins in a drawn frame, so beside other browsers drawn in software a frame can take two seconds and a hop, with its boing, is never drawn: right for the scene, but nothing to judge. Drawn slowly, the scene also leaves out a last hop that would come after the slip, with its boing: right for the scene, so the count of hops begun is not held to the hops due. The file's tests take turns across workers (a lock in the system's temporary folder), and before each loss the test waits until the page draws at least four frames a second for two seconds on end (up to three minutes); a loss left alone with no hop begun is played again, up to eight times. Every try is judged, so a boing missing only once fails. Other heavy test files beside it can still starve it; then it fails saying the machine was too busy, not that a boing was missing. |
| `e2e/tests/levels-31-35-screen-reader.spec.ts` | Harvest Hollow, levels 31 to 35, won with the moves list alone, with the words after every move written out in the test; the losses of 31, 32 and 34 and the dead end of 33 as they are said, and the way back. |
| `e2e/tests/moves-list-fits-screen.spec.ts` | Level 7 only, where the moves list is longest: with the focus on the list's last button the panel stays on the screen and scrolls inside itself, the play screen is not scrolled, the top bar is still there, and a touch on Undo then undoes. |
| `e2e/tests/levels-31-35-larger-text.spec.ts` | The same five levels at the largest text size: rules card, play screen with a hint, and the loss or win card all fit. |

Every test fails if the page throws an error, logs a console error, has a request fail, or asks
anything of another host (the game should make no such request). The few console messages that
are not the game's fault are listed with their reason in `e2e/tests/fixtures.ts`.

## How a level is played

- The moves come from the game's own solver (`packages/engine/src/solver.ts`), run on the level's
  own `rules.ts`. The test also checks that the solution is as long as the level's `bestMoves`.
- The moves are played through the `?debug` hook, `window.__riddle.getState().play(move)`, one at a
  time, each after the last one's animation. Cards and buttons around them are tapped for real.
- `e2e/levels.ts` finds the levels by their folders under `levels/`. A new level needs no change to
  the tests, as long as its `rules.ts` exports `rules`.
  A level that plays in another level's scene (23 to 30) keeps its own puzzle in its own `rules.ts`
  too, built from the first level's `@riddle/level-NN-name/rules` entry, which loads no React or
  Three.js.
- A level folder that the tests cannot load (no `rules.ts`, no `rules` export, no solution) fails
  one test that names the folder and says why. The other levels are still listed and played.
- `?quality=low` is set for the level tests, as on a real phone, where the game picks it by itself.

Only level 1 is played by taps on the 3D scene. A tap needs to know where on the screen an animal
stands, and that is different for every level's scene. Level 1's test reads the camera from the
`?debug` hook to work that out and then taps the touch screen; it copies the animals' places from
the scene's code, so it needs a change if they move.

## Checks that do not depend on the layout

The tests ask the game what it says rather than where it puts it, so they hold when the shell's
layout changes:

- Titles, the best number of moves and the word for a move (`moveNoun`) are read from the running
  level, through the `?debug` hook. Texts on the screen are then compared with them.
- The top bar's counter is found by its "best N" text and must be in view. It is read while the level
  is being played (0 moves after the rules card, 1 after the first move), never under a card: the
  shell may hide the bars while a card is up.
- The win card must say "N <moveNoun>. Perfect, that is the shortest solution!" with the level's own
  numbers and words.
- A level's button on the map is found by "Level N: Title". A locked one may add " (locked)".
  Nothing else may follow the title.
- Nothing but level 1's animals and level 3's jugs is tapped by position. Level 1's test asks the page what lies on
  top at the spot before it taps, so a bar that moves over an animal fails the test.

## Results

- `test-results/wins/<project>/NN-<level id>.png`: a screenshot of each level's win card.
- `playwright-report/index.html`: the report, with the screenshots attached
  (`pnpm exec playwright show-report`). `playwright-report/results.json` holds the same as data.
- A failed test leaves a screenshot under `test-results/`. For a step-by-step recording, run it
  again with `--trace on`.

Both folders are in `.gitignore`.

## When a test shows a real fault in the game

Do not skip the test, and do not widen the list of ignored console messages for it. Add the level to
`e2e/known-faults.ts`, with one sentence on what is wrong, a pattern for the page error it throws, and
when it comes (`start`: from the tap on "Let's go!" to the end of the first move; `leave`: after the
tap on "All levels"). One such error in that part is set apart. A second one, the same error at any
other moment, and every other error still fail the test. The level also has to play through to its
win. Its test ends as an expected failure (a cross in the list, counted as passed), and turns red
("Expected to fail, but passed") once the fault is fixed, which is the reminder to remove the entry.

Listed today: none. Levels 9, 19 and 28 were listed until pull request 50 fixed their page error (a
failed removal of a page element, from the scenes' `<Html>` labels); their entries went with that fix.

## Browser version

`@playwright/test` is pinned in the root `package.json`. Each Playwright version drives one Chromium
build: install it once with `pnpm exec playwright install chromium`, or use a machine where the
matching one is already present.

## In GitHub's checks

`.github/workflows/app-checks.yml` ("App checks") runs on every pull request and every merge to main, on a
Linux runner, with no secret. It guards the app, where `ci.yml` guards the website:

1. The privacy manifest: `apps/mobile/scripts/check-privacy-manifest.py` (see `docs/ios-app.md`).
2. The app's web build and Capacitor's sync, `pnpm ios:sync`: the build must hold the privacy policy and the
   contact line and no service worker, and the sync must leave the committed iOS files as they are.
3. The short play-through, `pnpm test:e2e:short:built` (`e2e/short.config.ts`), five to six minutes there:

| Build | Size | Tests |
| --- | --- | --- |
| website | 852 by 393 | level 1 by taps alone, to a win and to a loss with undo; levels 3 and 12 to a three-star win; stars and settings after a restart; the map lists every level; no level folder that the tests cannot load |
| app | 852 by 393 | `about.spec.ts`: the About screen, with the privacy policy, the contact line and reset |

The short set runs one browser at a time, and a failed test gets one more try: a real fault fails twice, a
hiccup of the runner shows as "flaky" and does not stop a merge. To run it here: `pnpm test:e2e:short`.

It is a sample. It does not play the other levels, the small or the largest iPhone, the loss and undo checks
of every level, contrast, VoiceOver names or the loading cards; levels are played on the website build, since
the app build has no `?debug` hook. And nothing here builds the native app: that needs a Mac.

The whole suite runs by hand only: on GitHub, Actions, "App checks", "Run workflow", tick "Run the whole
play-through suite". It then runs once per screen size, side by side, one browser at a time each, and keeps
each part's report and win pictures as artifacts. Expect a few hours for the largest part.

## Limits

This is Chromium with a phone's screen size and touch, not Safari and not an iPhone. It does not
show frame rate, heat, sound, the notch's safe areas, or how touch feels. Those need a real device.
