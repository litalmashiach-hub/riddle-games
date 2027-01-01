# Adding a level

Each riddle is its own package in `levels/NN-name/`. Level 1 (`levels/01-wolf-two-sheep`) is the
reference: copy its structure.

## 1. Create the package

```
levels/02-wolf-goat-cabbage/
  package.json        name "@riddle/level-02-wolf-goat-cabbage", main "src/index.ts"
  src/rules.ts        pure logic, no React or Three.js
  src/rules.test.ts   proves it is solvable in bestMoves
  src/Scene.tsx       the 3D diorama
  src/index.ts        default-exports the RiddleLevel object
```

Dependencies: `@riddle/engine`, `@riddle/fx`, `@riddle/props` (all `workspace:*`), plus the same
`three`, `@react-three/fiber` and `@react-three/drei` versions as level 1.

## 2. Write the rules (`RiddleRules<State, Move>`)

See `packages/engine/src/types.ts`. State and Move are plain data.

- `initialState`, `legalMoves(state)`, `apply(state, move)` (never mutate), `status(state)` (won / lost with a
  player-facing reason / playing), `key(state)` (unique string; merge symmetric states like identical sheep),
  `describeMove(move, state)` (used by the Hint button, e.g. "Take the goat across"). The moves list's buttons use
  the same words (docs/voiceover.md), so a VoiceOver player who hears the hint finds its button by ear; a level may
  give its buttons other words (`moveLabel`) only where its hint says each move in a button's whole name, as
  `apps/web/src/hintIsButton.test.ts` checks for every level.
- The engine's BFS `solve(rules)` must find a solution of exactly `bestMoves` moves. The test enforces it.
- Name places by what the screen shows: "the left pillar", "the back middle lily pad", "the third lantern". Where
  the words name a place by number or letter ("row 3", "pad 5", "burrow 4", "D1"), the board must paint that name:
  list it in the level's `drawnLabels` and draw it with `PlaceLabels` from `@riddle/props`, from the same list.
  `apps/web/src/placeNames.test.ts` reads every hint and moves-list line and fails on a name the board doesn't paint.
  Where the board paints the same name twice (rows 1 to 5 and columns 1 to 5), give each label its `word` ("row",
  "column"): the hint's words keep clear of the numbers they name, and need to know which "5" that is.
- If a move is not legal, don't offer it in the scene (or play `sfx.denied()`); `play()` trusts the scene.
- Where the scene can send a move that `legalMoves` doesn't list exactly as it is sent (a pair picked in the other
  order, another of three like explorers, a move left out because it gets nowhere), the rules need `isLegal(state, move)`.
  An unfinished game is saved as the moves the scene sent, and opening it plays them again from the start
  (`packages/engine/src/levelSave.ts`). If neither `legalMoves` nor `isLegal` takes one of them, the level opens at its
  start with every move gone. So `isLegal` says yes to every such move, a losing one too (Redo needs it), and no to
  anything a player can't do: the move may come from a damaged save. `isPickOf` from `@riddle/engine` checks a pick of
  riders or coins (levels 6 and 12); level 16 checks another kind of move.
  `packages/engine/src/levelSave.everyMove.test.ts` closes and opens every level after random moves, but only moves from
  `legalMoves` unless its `SCENE_MOVES` says what your scene can send. Add the level there, and moves it must refuse to
  `IMPOSSIBLE`, in a small pull request after the level's own.

## 3. Build the scene (`SceneProps<State, Move>`)

The shell gives the scene `state`, `previous`, `lastMove`, `status`, `play(move)`, `busy`, `hint`,
`resetCount` and `moveCount`.

- Call `play(move)` for each player move. Input is locked (`busy`) for `moveDurationMs`.
- `moveCount` going up means animate the new move; going down (undo) or `resetCount` changing means move back
  quickly. Use `usePath` / `useHopTo` from `@riddle/fx` so nothing ever teleports.
- Show the `hint` move with `<HintRing>` from `@riddle/props`: a gold ring with a dark edge on the ground. Then press
  Hint at a small iPhone's size (667 by 375) and look: the mark must catch the eye at once. Where the ring is hidden
  or lost, add to it. A figure in a crowd, whose feet are behind the figures in front, gets a `<HintHalo>` round its
  body as well (levels 6 and 7). A figure or thing with a name label gets the hint's band round the label
  (`HINT_LABEL_STYLE`, levels 9 and 11; level 8 draws the same band round a plaque in the scene). Where a glow is
  drawn over the ground late, give the ring a `renderOrder` above the glow's (level 14). A hint mark takes no taps
  (`raycast={noHit}`), and a fill of gold or green stays free to mean "picked". The hint's words keep clear of
  Hint's marks and of what stands in a ring (`apps/web/src/hintNamed.ts`): a `HintRing` in another colour counts as a
  pick's, not Hint's, unless it says `hint`; a mark of your own (a mesh named `HINT_MARK`) counts as Hint's.
- On a loss, play a short, funny, kid-friendly fail scene (cartoon slapstick, never gore). See
  [Fail scenes](#fail-scenes) below and level 1. Set `endDelayMs` so it plays before the "Oh no!" screen.
- On a win, fire `<Burst>` confetti and make the characters celebrate (`mood="happy"`).
- Do not add lights, sky, fog or post-processing: `WorldStage` does that per world. Add only local lights
  (torches, glowing potions).
- Make tap targets big (add an invisible hit sphere) so it works on phones. Give that invisible mesh `raycast={pad}`, with `const pad = tapPadRaycast()` from `@riddle/fx` made once outside the component: the padding then never takes a tap from a figure drawn behind it. A big thing that others stand on (a boat, a bridge) goes in a `<group raycast={tapBackdropRaycast()}>`, so a tap beside a passenger still picks the passenger.
- Where a piece's tap target leaves the scene with the piece (a taken acorn, a pumpkin that moved), read the tap through
  `useHeldTap` from `@riddle/fx`, called in the scene itself. A tap made during a move is held until the move is over,
  and by then an earlier held tap may have used up the piece; the target's own `onClick` still knows only the old board.
  So pass on what was tapped, not the move, and work the move out from `state` inside the handler: on a piece that has
  gone, the tap does nothing. See `take` in level 31's scene and `tap` in level 32's.
  `e2e/taps/tests/quick-taps-gone-piece.spec.ts` shows it in both with real touches; CI runs no tap tests, so run it by
  hand ([real-tap-tests.md](real-tap-tests.md)).
- UI that belongs to the level (like the "Row across" button) can be drawn with drei's `<Html>`.
- Words that change, or that come and go, are one string and the only thing in their element: `<span>{`${n} min`}</span>`,
  not `{n} min` beside other children. A browser that translates the page takes each piece of text out and puts its own
  in, and React then writes to the piece that is gone: the old words stay, or the whole label disappears. A space
  between two such elements goes inside a string (`{'🐢 '}`). Loose words that never change are fine, but where their
  element gives way to another of the same kind (a `<span>` for a `<span>`), give it a `key`: else React keeps the
  element and takes the words out. `e2e/tests/translated-page.spec.ts` plays the levels that have such words.

## 4. Register it

1. Add `"@riddle/level-NN-name": "workspace:*"` to `apps/web/package.json`.
2. In `apps/web/src/levels.ts`, import it and add it to `BUILT`. The `PLAN` entry already exists.
3. Update the status column in `README.md`.

## 5. Check it

```bash
pnpm install && pnpm typecheck && pnpm test && pnpm build
pnpm dev   # open http://localhost:5173/?all#/level/<id>
pnpm test:e2e   # plays every level, yours included, to a win in a phone-sized browser
```

The play-through tests find a new level by its folder and play it with the solver's moves: see
[play-through-tests.md](play-through-tests.md).

For scripted checks: `?debug&quality=low#/level/<id>` exposes `window.__riddle`, so
`window.__riddle.getState().play(move)` plays a move. Headless Chromium renders slowly, so use
`quality=low` and small viewports for screenshots.

## Rules for parallel work

- Only change files in your own `levels/NN-name/` folder, plus the one import line in `levels.ts`,
  your line in `apps/web/package.json`, and your README row.
- New reusable models (e.g. a jug, a rope bridge) can live in your level first. If another level needs it,
  move it to `packages/props` in a separate, small pull request.
- Don't change the engine contract (`packages/engine/src/types.ts`) in a level PR. Propose it separately.
- Follow [art-direction.md](art-direction.md).

## Fail scenes

Losing should make kids laugh. `@riddle/fx` has a cartoon kit (`packages/fx/src/cartoon.tsx`):

| Piece | What it does |
| --- | --- |
| `usePhases(start, [['windup', 800], ['fight', 1600], ['after', 60000]])` | Runs a timed sequence of beats and returns the current one. Start it with `status.kind === 'lost' && !busy`, so it waits for the move to finish. |
| `<FightCloud position active limbColors>` | The classic boiling dust ball with stars, arms and tails popping out. Hide the fighters while it is active. |
| `<ComicWord position text>` | A big bouncy comic word: "CHOMP!", "MUNCH!", "SPLASH!", "Oops!". |
| `<DizzyStars position>` | Stars circling a dazed head. |
| `<Shake trigger>` | Wrap the scene in it, and bump `trigger` to shake everything on an impact. |
| `<FocusCam target active>` | A dramatic zoom toward the action, which glides back on undo or restart. |
| `<Burst colors power size>` | The confetti burst, reused for flying wool, leaves, feathers and the like. |
| `sfx.boing / scuffle / chomp / burp / poof / squeak / sadTrombone` | Cartoon sounds. |

Props also have gag states, e.g. `<Sheep shorn />` (pink and blushing) and `<Wolf woolBeard />`.

Level 1's beat sheet, as a model: **windup** (the wolf growls, the sheep shows "!", the camera zooms in), then
**fight** (the wolf leaps into a `FightCloud`, "CHOMP!", shake, wool flies), then **after** (the cloud clears:
the sheep is shorn and dizzy, the wolf has a wool beard and burps). Then the "Oh no!" screen. Make the outcome
silly and reversible-looking, never hurt.

Testing tip: headless Chromium renders slowly, so screenshots lag behind the timers. Before playing the losing
move, set `window.__riddle.getState().level.endDelayMs = 60000`. The scene then stays in its final beat
long enough to capture.
