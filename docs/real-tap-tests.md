# Real-tap tests

The play-through tests (`docs/play-through-tests.md`) win 34 of the 35 levels through the `?debug`
hook: they prove that the game works, not that a finger can play it. This second run wins every level
by touches on the 3D scene itself, and names each level and step where a touch does not do what a
player means.

It is a run of its own, with its own folder (`e2e/taps`), its own Playwright config and its own
commands. The play-through tests are unchanged and do not run it.

```bash
pnpm install
pnpm test:e2e:taps          # pnpm build, then every level at 852 by 393
pnpm test:e2e:taps:all      # pnpm build, then every level at all three sizes
pnpm test:e2e:taps:built    # no build: the tests against the apps/web/dist that is already there
```

Run one part (after a build):

```bash
pnpm test:e2e:taps:built --project=iphone-small-landscape    # one size
pnpm test:e2e:taps:built --project=iphone-landscape -g "level 18"
E2E_SYSTEM_BODY=53 pnpm test:e2e:taps:built --project=iphone-landscape -g "won by taps"   # at the largest text size
```

`E2E_SYSTEM_BODY` plays every level with the words grown as the device's Larger Text setting grows them: it is
the system body text size in pixels (`SYSTEM_BODY` in `e2e/textFit.ts`; 17 is the standard size, 53 the
largest). Grown, some levels move their words: level 12's line on what to do goes from over its buttons to the
head of the left column, so a player finds such a line by what it is, not by the panel it sits in.

| Project | Size | Stands for |
| --- | --- | --- |
| `iphone-landscape` | 852 by 393 | a current iPhone |
| `iphone-small-landscape` | 667 by 375 | a small iPhone |
| `iphone-large-landscape` | 956 by 440 | the largest iPhone |

One size takes about 30 to 41 minutes on four cores without a graphics card (measured on main after #57: 852 wide 34 to 35 min, 667 wide 30 to 33, 956 wide 41), so run one size per command where a command has a time limit. The browser version is
the one the play-through tests use (see that guide).

## What a test does

For each level, `e2e/taps/tests/levels-by-taps.spec.ts`:

1. opens the level as a player who has solved the earlier ones, and taps the rules card away;
2. waits until the camera has landed;
3. takes the shortest solution from the game's own solver, and for each move asks the level's
   *player* (`e2e/taps/players/NN-name.ts`) to make the touches for it;
4. checks that the session then holds exactly one more move, and that it leads to the same state as
   the move aimed at; then waits for the game's own move lock;
5. at the end expects the win card, three stars, the shortest move count, no hint used, and the
   stars saved.

Like the play-through tests it fails on a page error, a console error, a failed request or a request
to another host.

## What counts as a real touch

- A move is only ever made by `page.touchscreen.tap`, by a finger-down, move, finger-up sequence
  (a drag), or by a tap on a button that the level itself puts on the page (level 1's "Row across").
- The `?debug` hook is only read (the state, the moves made). `play`, `undo`, `redo`, `restart` and
  the hint are never called.
- A touch is aimed where a player would aim: the middle of the thing as it is drawn. A player finds
  the thing as the listening 3D object that stands at the thing's place (the place comes from the
  level's own layout code) and taps the middle of the screen box of what that object draws. Where the
  object that listens draws nothing (an unseen pad on an islet, a ring on the water), the tap goes to
  the middle of the drawn thing it stands for; each such case is said in a comment in its player.
- Two players aim another way, and say why. Level 7 taps each bird on its visible middle (see below).
  Level 2 taps each passenger on its *clear middle*
  (`tapClear` in `harness.ts`), the middle of the part of it that lies outside the other figures'
  drawn boxes. On the left bank the goat stands close in front of the cabbage; its head turns all the
  time and its unseen tap sphere ends right at the middle of the cabbage's box, so a tap on that middle
  picked the cabbage in some runs and the goat in others. A person taps the cabbage where it is clear
  of the goat. The point is worked out from what the scene draws, never from where a tap lands.
- No spot is found by trial, no offset is tuned until a tap lands, and no touch is tried twice.
- Before each touch the run asks the page what lies on top at that point. If it is not the scene
  (a bar, a button, a label), that is a fault: `covered`.

To learn where things are, the run reads the 3D scene of the untouched build: it puts a
devtools-style hook on the page before the game starts, to which React hands the 3D root
(`READ_SCENE` in `e2e/taps/harness.ts`). Nothing in the game was changed for this run, and nothing
was added to the `?debug` hook. Every level of a sitting has a root of its own on the one kept canvas
(`docs/one-3d-context.md`), so the hook reads the newest root that is still active: the open level's,
also in a run that plays several levels in one page (`one-3d-context.spec.ts` checks this).

## When a touch fails

A player stops the level with a `TapFault`: the step (the move's number), a kind, and what happened.

| Kind | Meaning |
| --- | --- |
| `covered` | A page element lies over the spot. |
| `off-screen` | The spot is outside the screen. |
| `wrong-pick` | The touch picked another thing than the one aimed at, before any move. |
| `no-response` | The touch did nothing that shows. |
| `no-move` | All touches for the move were made, and no move followed. |
| `wrong-move` | A move followed, but another one. |
| `no-win` | Every move was made and the win card did not show. |

The test attaches every touch it made (where, what was on top, which listening object a ray from that
point reaches first) and a screenshot, and writes both under
`test-results/taps/results/<project>/NN-<level id>.json` and `...-fault.png`.

**Do not mend the player to get past a real fault, and do not skip the test.** If the aim was honest
and the game lost the touch, add the level to `e2e/taps/known-tap-faults.ts` with the sizes, the step,
the kind and one or two sentences on what happens. The test then ends as an expected failure (a cross
in the list, counted as passed). A fault at another step or of another kind still fails. Once the
level is mended, the test turns red ("Expected to fail, but passed"): remove the entry.

A fault that comes only now and then, so that the level is won in most runs, is listed with
`sometimes: true`. Then a win passes (with a note in the report that the listed fault did not come),
and a fault at a listed step of the listed kind is an expected failure.

A listed level stops at its first fault, so the steps after it are not proven by this run.

No level is listed today: every level is won by taps at every size. The accounts are in the project's
reports "real-taps", "real-taps/fault-list-update" and "log-ring-taps/after-the-fix".

Levels 18 and 27, Log Jam and Timber Tangle, are no longer listed. A tap on the picked log's ring used
to be lost to a log in front of it, or to the picked log itself (level 18 at move 3, 17 or 19, level 27
at move 2 or 9). Since the ring fix of pull request #64 a tap on a ring goes to the ring, and both levels
win by taps at every size: 18 runs of 18 on main after that fix, three of each level at each size.

Level 7's player taps each bird on its *visible middle* (`tapVisible` in `harness.ts`): the middle of
the part of the bird that the screen shows, found by casting a ray through each point of the bird's box
and keeping the points where the first drawn mesh met is the bird's own. The birds stand in a bunch, and
the middle of a bird's box can be drawn over by the bird in front, so a tap there would test a spot
where the bird does not show. The player reads each bird's place from the level's own
`levels/07-jealous-couples/src/places.ts`: nothing is copied.

Level 7, Jealous Couples, is no longer listed. It was listed as "only sometimes" (3 runs in about 50):
a tap on the sliver of Mrs Coral that shows beside Mr Teal's top hat put Mr Teal in the basket. His hat
sways with his head, and its brim swept over the spot between the aim and the touch. A tap on a hat's
brim now goes to the bird whose body lies behind it (`levels/07-jealous-couples/src/brim.ts`), and the
level wins by taps at every size. No level uses `sometimes` today. The birds have since been stood
further apart (`places.ts`), so that each shows a part about 20 points across on a small iPhone;
`Bird.test.ts` fails if the brim loses its rule, and `places.test.ts` if two birds are bunched again.

Level 12, Twelve Coins, is no longer listed: it wins by taps at every size since the tap fix of pull
request #70.

Level 2, Wolf, Goat and Cabbage, is no longer listed: its player taps the cabbage where it is clear of
the goat, and wins at every size. The fault in the game stays: the goat's unseen tap sphere reaches to
the middle of the cabbage on the left bank, so a tap there may pick the goat. That is for a fix in the
level, not in this run.

Level 11, Family Crossing, is no longer listed: pull request 55 makes a tap pick the character the
player sees, and the level is won by taps at every size.

## Adding a level

A new level needs a player. `e2e/taps/players/index.ts` loads every `NN-name.ts` in its folder that
exports `players`, a record from level id to player; the run's last test fails by name for a level
without one. A level that plays in another level's scene is added to that scene's file (as level 30
is to level 4's). `01-wolf-two-sheep.ts` is the shortest example, and `harness.ts` says what a player
may use.

Waits follow the game, not the clock: the move lock after each move, and inside a move a sign that a
touch took (a button's text, a ring that appears, a figure that reaches its seat). Three players keep
one short fixed pause where the scene gives no sign that can be read (levels 4 and 30, 16 and 25,
21 and 29); each says so.

## Not in CI

`.github/workflows/ci.yml` does not run this. To add it, a job needs, after
`pnpm install --frozen-lockfile`: `pnpm exec playwright install --with-deps chromium`, then
`pnpm test:e2e:taps`, then an upload of `playwright-report/taps/` and `test-results/taps/` as
artifacts (`if: always()`), with a time limit of about 60 minutes. `CI=true` makes the run start its
own server. It could share a job with the play-through tests if both run from one build
(`pnpm build`, `pnpm test:e2e:built`, `pnpm test:e2e:taps:built --project=iphone-landscape`).

## Limits

- Chromium with a phone's size and touch, not Safari on an iPhone. A touch here is one point; a
  finger is a blot about 40 points wide, which may be kinder or harsher than the middle point.
- Only the shortest solution of each level, in the solver's order. Other positions may hide other
  faults.
- Where a level offers a tap and a drag (the logs of levels 18 and 27), the player taps.
- SD graphics (`?quality=low`), as a phone picks by itself.

## With Hint's mark up

`e2e/taps/tests/hint-marks.spec.ts` runs with the commands above. In seven levels it presses Hint by a
real touch and then makes the hinted move by touches on the scene, with the level's own player from
`e2e/taps/players`, while Hint's mark is up. The mark is drawn over or round the very thing to tap: a
halo round a figure (levels 6 and 7), a band round a name label or a plaque (8, 9 and 11), a ring drawn
over a lantern's glow (14), and the plain ring on the ground (2). The mark must take no touch: the move
that follows has to be the hinted one. Run it alone with `-g "Hint's mark"`.

Before the move, each mark is touched on its own band, where nothing that listens lies under it. The marks
pulse (`HINT_SWELL` in `packages/props/src/hintMark.ts`), and the touch lands about a second after the
point is picked, at another moment of the pulse. So the point is picked where the band lies at both ends
of the swell, not only at the size the mark has when it is picked. A point picked at the mark's size of the
moment alone once missed level 6's ring at its rim, when the ring had swelled between the aim and the touch.

## Level 7's hats

`e2e/taps/tests/level-7-hat-taps.spec.ts` runs with the commands above (about two minutes a size). The
birds sway as they stand, and a gent's top hat sways with his head, by about the width of its crown. A
finger put on the hat could find it gone a moment later, and the tap then went to a neighbour or to
nobody. Each hat now has a still, unseen reach over every place its crown can be (`HatReach` in
`levels/07-jealous-couples/src/Bird.tsx`), tapped as a brim is: behind everything drawn, ahead of every
padding.

The file stops the scene's clock at eight moments of the sway. At each it finds where each gent's crown
shows, and where Mrs Coral shows, then asks at every other moment whom the game gives a tap there: the
bird aimed at, unless another bird is drawn on top at that spot by then (the finger is on that bird). Then
a real touch, at a moment when a hat has swayed off its spot, must name its wearer on the Fly button. It
does this at the start and before move 10, when the bunch stands on the right island; that state is
reached through the debug hook.

## A click that comes late

`e2e/taps/tests/late-click.spec.ts` runs with the commands above (about six minutes at one size; run it
with one worker, `E2E_WORKERS=1`, as it is timed by the clock). A tap on the scene counts when the finger
lifts, and the click that the browser sends afterwards for the same touch is held off
(`packages/fx/src/pressOnLift.ts`). On an iPad the click of a level's first tap once came 2964 ms after
the lift, stamped that late, got through, and undid the tap. The file checks that one touch is one tap
however late its click comes, on level 1's wolf, level 5's Pip, a lily pad of level 14 (where taps can be
counted as moves) and an arrow of level 15, and that nothing else is held off by mistake: two quick taps
are two, a mouse click is one, a key on a button and a click that no pointer made get through long after
a press, and a touch that was cancelled, or slid off, owes nothing.

Chromium keeps the lift's time stamp on its own click even when the page was busy for seconds in
between, so it cannot show the iPad's case by itself. The file takes the browser's real click off the
page before the game sees it and gives it back later as a click of the same pointer at the same place,
stamped with the late time, as iOS does. Each test's name says how its touches and clicks were made.
For each click it gives back, the file notes whether the game stopped it, and a late-click test fails
where one was let through, also where the figure has moved away and the click would do nothing to see.

iOS before 18.2 (the app allows 16.4) sends a touch's click as a plain mouse event, with no number of its
touch, so there the click is told by the order of things alone. The file's last level 14 group begins the
next touch before the first touch's late click comes: open sky then a pad, two or three quick touches, two
pads, and a pad then Undo, with every click, Undo's too, handed over 3 s late and in turn, with no number, or
with the number 1 (a number that is not the touch's), and each touch must make exactly one move. The same orders, and every other order
of up to four touches on two pads, open sky and Undo with their clicks coming or not, are played through the
real guard in `packages/fx/src/lateClickOrders.test.ts` (67,336 orders for each kind of click), with the 46
patterns of the 5 December look in the orders they were recorded in.

## Level 11's raft

`e2e/taps/tests/level-11-raft-taps.spec.ts` runs with the commands above (about three minutes a size).
Two raft faults, both judged by what the game does after each touch, in order, never by how long it took.
The front paddle wheel turns even while the raft waits, low on the screen next to the Cast off button, and a
touch that landed between two blades did nothing. The raft's unseen hit box now reaches over the whole sweep
of both wheels (`levels/11-family-crossing/src/Scene.tsx`). Beside a rider's knees, as they stand on the
raft, the finger sees the deck, so the touch went to the raft: no rider stood up, and a crew that may sail
cast off. A rider's padding on the raft is now solid, at the depth of the rider's middle line
(`levels/11-family-crossing/src/tapTargets.ts`): the deck behind them loses, and the deck in front of their
feet still wins.

The file reads what lies under each screen point from the live scene by three.js's own mesh test, past the
level's picking rules, at several moments of the wheel's turn. It touches the wheel where blades are drawn at
some moments and not at others, and where they always are, and each touch must give the raft's warning with
no move made. With the thief, then the thief and a son aboard, it touches beside each rider's knees, where
the deck is drawn and the rider's padding lies, within 10 pixels of the figure on both sides: each touch
must stand that rider up and cast nothing off. Then it checks that nothing else lost its room: each rider's
figure still picks them, the Cast off button answers all over, rim included, and with the guard and the
thief aboard a touch on the deck clear of them casts off. Run it alone with `-g "paddle wheel"`.

`e2e/taps/tests/level-11-raft-middle.spec.ts` (about four to six minutes a size) covers a touch on the scene
next to a name label. On a small iPhone held sideways the middle of the empty raft lies 8 points off the Son's
unseen touch pad, and Chromium moved a tap there onto the Son's label ("touch adjustment" moves the press as
well as the click): the Son boarded where the raft's warning belongs. A label now hands a press that lies on
no label's drawing and no label's touch area on to the scene (`scene` in
`levels/11-family-crossing/src/labelTaps.tsx`). The file taps the empty deck at nine spots (each must warn and
board nobody), then spots just outside each label's touch area where the scene, with the same pick three looks
running, has the raft, a person or nothing: each touch must do what the scene has there. Last, each person's
figure and each name label must pick that person and nobody else. Run it alone with `-g "empty raft"`.

`e2e/taps/tests/level-5-9-beside-labels.spec.ts` (one test a level) covers the same on levels 5 and 9, whose
name labels have their own copies of that code (level 5's in its `Scene.tsx`, level 9's in its `labelTaps.tsx`).
Chromium moved taps on open ground just outside a label's touch area onto the label, which then picked its owner
(small iPhone held sideways: 8 such taps in 8 on level 5, 13 in 13 on level 9). Their labels now hand such a press
on to the scene, as level 11's do. The file taps spots 5 and 12 points outside each label's 44-point touch area,
where the scene is on top, twice: first with the labels taking no touches (what the scene alone does), then as
played. The two must agree on who is picked, any move and any refusal note. Then each label must pick its owner,
and put them back, by a tap on its drawing, a mouse click, Enter, Space and a press with no finger. Run it alone
with `-g "beside the name labels"`.

`e2e/taps/tests/label-moved-touches.spec.ts` (one test a level, levels 5, 9 and 11) checks that such a hand-over
leaves nothing behind. The first hand-over sent on the lift of whichever finger next lifted from that label, so a
thumb held beside a label while the other thumb tapped a label left the camera waiting for a finger that had gone
(level 11 and 9 with the same label, level 5 with any): every later one-finger drag zoomed. Level 5 also kept one
record for all its labels, so a tap beside one label and a quick tap on another, with late clicks, picked both. The
labels now hand on each finger's own lift, by its pointer's number, wherever it lands, and level 5 keeps a record
per label and knows a moved touch's click by its number. The file finds, on the page, spots on open ground whose
press Chromium moves onto a label, then checks: a tap there and a quick tap on another label, clicks 400 ms late,
picks only the second; a thumb held there while the other taps the same label, or another, leaves a one-finger drag
turning the view; and (level 5) after a tap beside a label that the scene took, a no-finger press with a click count
of 1 on that label still picks its owner.

## A finger held while the window changes size

`e2e/taps/tests/held-press-resize.spec.ts` (three tests, under a minute; one size is enough, as it sets its own
window sizes). A browser sends a tap's click to whatever is under the finger when it lifts. On level 20 a finger
held on the board at the iPad Pro's full size (1376 by 1032), while the window shrank to the largest iPhone's held
sideways (956 by 440), lifted over the Hint button that the short layout puts in that corner, and Chromium pressed
Hint: a hint was counted and the win gave 2 stars (8 times in 8, in the launch version's window check). A page
control (a button, a switch, a tab, a link) now takes a finger's or a mouse's click only if its press began on it
or within 32 points of it, as the page was drawn when the finger went down (`apps/web/src/pressOrigin.ts`); the
32 points keep a tap just beside a small button, which iOS moves onto it, the player's own. Clicks that no finger
pressed (Enter, Space, VoiceOver, a switch, a script) and clicks on the scene are let be. The file presses the
scene where the short layout's Hint will be, shrinks the window while the finger is held, and lifts: three tries,
no hint may be counted. Then a tap on Hint, and Enter and Space on it, must still show the hint. The rules, with
the cases a browser here can't make (a click with no pointer number, as iOS before 18.2 sends, a click long after
its lift, two fingers), are held in `apps/web/src/pressOrigin.test.ts`. A click with no pointer number can't name
its press, and a busy iPhone can send a tap's click after the next touch has begun; so such a click on a control
goes through when an earlier press, lifted under 1.5 s ago and not yet spent by its own click, began on or within
32 points of that control. Of several such presses, the one that lifted first is taken, since a browser sends
clicks in the order fingers lift. Only with no such press is it judged by the latest press.

## Level 12 on a screen with a border on one side

`e2e/taps/tests/level-12-one-sided-border.spec.ts` (six tests, about two minutes each; it sets its own window,
so one size is enough). An app built with Xcode 27 fills both screens of Apple's folding iPhone, 678 by 466 and
951 by 669 points, with 84 kept free on the right alone. The buttons' panel stood 84 points further in there:
over coins 6 and 12 on the outer screen, where the level could be won only after the view was turned with a
finger, and over coin 6 on the inner one at the largest text size. Now level 12 draws its scene in the middle of
the room between its side panels, and the panels are narrower there. The file wins the level by touches at the
standard and the largest text size, never turning the view. Before each touch it looks for a coin under a panel or
a button or less than 5 points beside one, for a pan that reaches under one, and for a button under another thing.
It first checks that the page has the borders in force. Chromium stands in for the phone. The borders are other
developers' readings, not measured in an app built with Xcode 27.

## A tap held during a move, then Back to levels

`e2e/taps/tests/left-level-held-tap.spec.ts` (three tests, about a minute a size). A scene tap made while a move
still runs is held and acted on when the move ends (`packages/fx/src/heldTaps.tsx`). Back to levels pressed before
then leaves the level, and App.tsx clears its save; the level's screen then fades out for 0.4 s or more. A held tap
that came due in the fade was acted on all the same, as a move of the level just left, and wrote its save back: the
next start of the app with no address (as after iOS ended it) opened that level again, with its moves, in place of
the map. Now, from the moment the player leaves, the level's screen takes no tap, lets its held taps go, and its
session writes no save (`left` in PlayScreen.tsx and `keepLevelSaved`). On levels 35 and 14 the file puts a finger
down on the second move's place, makes the first move through the debug hook, lifts during it, and presses Back at
once: no save may be left, the held tap may not be played, and a start with no address must open the map. A third
test makes level 35's winning move and presses Back in the same moment: the three stars are kept. It runs on the
real clock: with the page clock held and stepped, the leaving screen goes in the same frame as Back, and the fault
can't show. The rules are also held in `packages/fx/src/heldTaps.test.ts` and `packages/engine/src/levelSave.test.ts`.
