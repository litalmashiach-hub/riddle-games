# Spoken names (VoiceOver)

A blind or low-vision player moves round the game with VoiceOver, which reads each control's name and role.
The game's round glass buttons show icons only, so each one carries a name of its own in `aria-label`.

## The rules

- Every button, link, tab and switch has a name a player would say: "Undo", "Back to levels", "Hint".
  An icon alone is read as "button" and nothing more.
- A toggle is named for what it switches, and says its state: the sound button is "Sound" with
  `aria-pressed`, the About screen's switches are `role="switch"` with `aria-checked`.
- One setting has one name everywhere: the graphics switch is "HD graphics", `role="switch"` with `aria-checked`,
  on the play screen's top bar (which shows the word HD beside a small switch) as on the About screen.
- What a picture alone tells is said in words: a level card is "Level 7: Three Jealous Couples, 2 of 3 stars"
  (or "not solved yet", "locked"), the star total is "5 of 90 stars", the move counter is "3 moves, best 7".
  The words live in `apps/web/src/spoken.ts`. A label on a plain `div` is not read, so these carry `role="img"`.
- The 3D scene is one picture to VoiceOver, named after the level ("Level 1: Wolf and Two Sheep, the riddle's
  scene"). Taps inside the scene are not reachable by VoiceOver; a level's own HTML buttons over the scene are.
- The rules, win and lose cards are dialogs with a name, and take the focus when they open, so VoiceOver
  starts reading there. A hint, and the turn-your-phone tip, is spoken through a live region as well as shown.
- **The moves list** (levels 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21 and 22, with 23, which reuses level 13's rules, 24, which reuses 15's, 25, which reuses 16's, 26,
  which reuses 17's, 27, which reuses 18's, 28, which reuses 19's, 29, which reuses 21's, 30, which reuses level 4's, and 31 to 35 of Harvest Hollow): a level whose rules can say their state (`describeState`) gets a
  list of the moves the player can make now, as real buttons, and a live region that says the state after each
  move, and how the level ended ("Near bank: both sheep. Far bank: the boat and the wolf.", "Solved in 7
  crossings!"). It is built from the rules' own `legalMoves`, with each button named by `moveLabel`, or by the
  hint's `describeMove` where a level has none; two moves that lead to the same position are one button. A press is
  `play(move)`, as a tap in the scene is, and does nothing while a move still plays out (`aria-disabled`). It
  is `sr-only`, so a touch player sees no change; a keyboard user who tabs into it sees it as a small panel.
  The panel is never taller than the screen below the top bar, and a long list scrolls inside it: left to grow
  past the bottom of an iPhone held sideways, the focus scrolled the whole play screen up, and the next touch on
  Undo was lost (`e2e/tests/moves-list-fits-screen.spec.ts`).
  It has no buttons while a card is up. Its words live in `apps/web/src/movesList.ts`, the list in
  `components/MovesList.tsx`. **The hint says its move in its button's words**, the button's whole name, in every
  level and in Endless Jugs: a VoiceOver player hears the hint, then finds the button it means by ear. Where a
  button adds after a colon what its move would do (level 8's "Pour the 8 litre flask into the 5 litre flask: 5
  litres", levels 17 and 26's "…: 3 of 5 flowers would be lit"), the hint is the part before the colon, so that it
  keeps off the board at the largest text size on a small iPhone. A hint in
  other words ("Row the wolf across" beside "Take the wolf across", or level 16's "Move a blue bubble onto its own
  kind", which fitted up to six buttons) left the player guessing, and a wrong guess costs a move.
  `apps/web/src/hintIsButton.test.ts` holds every level to it, in every position it reads. Level 1 names its moves
  "Take the wolf across", not "Row the wolf across", as its scene already has a "Row across" button; level 2 does
  the same, and level 6 says "Take two guardians across", not "Sail …", beside its "Sail across" button. Level 3
  says "litre", not "L", which VoiceOver reads as a letter, and level 4 drops "from the left pillar": only a top
  disc can move. Levels 4 and 30 name a disc between the smallest and the biggest by its number, and level 10 its
  cogs ("Move cog 1 to the second pillar"), as their lines count them; the discs and cogs carry no numbers, so the
  rules cards say how they count, and Hint's ring shows a sighted player which one it is.
  Level 5 is the gate to the rest, as levels open in order. Its line says who stands on each side, where the
  torch is, and the torch clock as the scene shows it ("Near side: Pip. Temple side: the torch, Juno, Bram and
  Grandpa Mo. Torch time: 13 of 17 minutes."); its buttons say who walks, which way and for how long ("Send Bram
  and Grandpa Mo across, 10 minutes"), with "minutes" in full and never the scene's own names ("Pip, 1 minute" on
  a name tag, "Cross, 2 minutes"). The clock counts crossings' minutes, not real time, so a player may take as
  long as they like over each one. Level 8 says each flask's litres, level 10 its pillars' cogs by number, level
  13 (and 23) each pad's frog, green or orange, or empty, level 14 each row's lanterns, lit or dark, and the taps
  left, level 19 (and 28, with its own stones and 80 slides) each row of stones by its corner numbers
  and Shelly's patience, level 20 Bramble's islet with each islet's standing bridges on its buttons, level 21 (and 29) where
  each team of crickets sits ("Striped amber crickets: back left and back right. Spotted blue crickets: front left and
  front right."), with a map in words of the patch: the jar, each team's home and where a leap from each toadstool
  lands, as the L on the rules card makes it, and level 22
  the pancake sizes from the top and the flips left. A level with a limit says what is left of it, and its loss
  line says only where things were left: the loss card, which takes the focus, gives the reason.
- **Level 7's couples**: Three Jealous Couples says after each flight who is on each island and where the
  balloon is, a couple together named as one ("Near island: the balloon, the Teal couple, the Plum couple
  and Mr Coral. Far island: Mrs Coral."). Mr and Mrs Coral are the rules card's "Corals", a gent and his lady,
  so the line and the card are all a player needs: the patterns and the hats only show the
  same thing to the eye. A button, and the hint in its words, names who flies: "Send the Coral couple over", "Send Mrs
  Plum back", not "Fly … over", beside the scene's own "Fly over" button. Up to 21 buttons at the start (one or two of
  six birds), so they come in three groups, each under a heading VoiceOver's rotor jumps by: "One bird flies", "A
  couple flies" and "Two of different couples fly" (the rules' `moveGroups`), in the rules' order within each.
  `apps/web/src/movesList.level-7.test.ts` checks in every position that a
  listener who knows only the rules card rebuilds the islands from the line and foresees what each button
  does (a loss too), and wins the level from the words alone in 11 flights;
  `e2e/tests/level-7-screen-reader.spec.ts` wins it in the browser by the buttons, and loses and undoes.
- **Level 9's lantern**: Bridge of Five is level 5's riddle with five travellers and a 30-minute lantern. Its
  line says who stands on each island, where the lantern is, and the lantern's clock as the scene shows it
  ("Near island: Zip and Bo. Far island: the lantern, Mira, Granny Elm and Tuk. Lantern time: 16 of 30
  minutes."); its buttons say who walks, which way and for how long ("Send Granny Elm and Tuk across, 12
  minutes"), never the scene's own names ("Zip, 1 minute" on a time label, "Cross, 3 minutes"). The rules card
  gives the five paces but not whose each is, and a traveller away from the lantern has no button to say it, so
  its rules add `describeMap`: the list named "Map" says each traveller's pace ("Granny Elm crosses in 8
  minutes."), read when the player wishes. `apps/web/src/movesList.level-9.test.ts` checks in every position that
  a listener who knows only the rules card rebuilds the islands and the clock from the line, foresees each
  button's minutes from the map and what it does (a loss too), and wins the level from the words alone in 7
  crossings; `e2e/tests/level-9-screen-reader.spec.ts` wins it in the browser in 29 minutes by the buttons, and
  loses it at 32 and undoes.
- **Level 11's raft**: Family Crossing's line says who stands on each bank and where the raft is ("Near bank:
  Mom and both daughters. Far bank: the raft, Dad, both sons, the guard and the thief."), with the two sons and
  the two daughters counted ("a son", "both sons"), as the rules count them; its buttons say who rides, the one
  who steers first, and which way ("Send the guard and the thief across", "Send Mom back"), never the scene's own
  names ("Cast off, …", a name label "Son, the first"). The rules card says who may steer and who may not be left
  with whom, so the line and the buttons carry the rest. In the scene, the raft's own button says its written words
  first, the short names the labels show ("Cast off, Son + Guard"), then which son or daughter rides where only
  one of the two does ("Cast off, Son + Guard (the first son)"), so two of a kind aboard are told apart; the name
  labels say the written word, then which one ("Son, the first", "Daughter, the second"). `apps/web/src/movesList.level-11.test.ts` checks in every
  position that a listener who knows only the rules card rebuilds both banks from the line, foresees what each
  button does (a loss too), and wins from the words alone in 17 crossings; `e2e/tests/level-11-screen-reader.spec.ts`
  wins it in the browser by the buttons, and loses it and undoes.
- **Level 12's balance**: The Twelve Coins' line says how the last weighing fell, in the scene's own words, what
  the weighings prove of each coin, as "Clues on" shows it, and how many weighings are left ("Coins 1 to 4 against
  5 to 8: the left side is heavier. Could only be heavier: coins 1 to 4. Could only be lighter: coins 5 to 8.
  Genuine: coins 9 to 12. 2 weighings left."); the "Map" list is the ledger, a row per weighing. Its buttons name
  the coins on each pan ("Coins 1 to 4 against 5 to 8") and the 24 ways to name the fake ("Coin 7 is the fake,
  lighter"), never the scene's own "Weigh", "Name the fake", "Clear" or "Clues". The rules offer one weighing per
  pattern (coins the weighings have told the same of are alike), and the list makes one button per position the
  vault's answer leads to: its rules' `key` keeps only how many coins are known what way, so two patterns that
  leave the same counts are one button, the first. After the first weighing that leaves fewer weighing buttons
  than patterns in every position with a weighing left (51 of 52); a weighing that still finds the fake in time
  is always among them. The `key` keeps
  the coin and weight named, so the 23 wrong names are not one button beside the right one. `apps/web/src/movesList.level-12.test.ts`
  checks in every position that a listener who knows only the rules card rebuilds what each coin may be from
  the line, foresees what each weighing can show and whether a name wins, and wins from the words alone however
  the vault answers; `e2e/tests/level-12-screen-reader.spec.ts` wins it in the browser by the buttons, and loses
  it and undoes.
- **Level 15's pond map** (and level 24's): Slippery Pond's line says where Pip is, and on what ("Pip is on row 3, column 2, on a
  snow drift."), or the hole Pip fell into. The "Map" list is the pond a player who sees has in view: its size,
  each row's rocks, snow drifts, ice holes, basket and Pip, and then, for each of the four ways, the first thing
  in a straight line from Pip and the ice before it ("Left from Pip: an ice hole on row 7, column 2, after 1 tile
  of ice."), as an eye takes it in along the ice; it never says where a slide would end. Its buttons are the ways
  Pip can slide now, one per glowing arrow, always in the order up, down, left, right, and named by the way alone
  ("Slide up, toward the back", "Slide left"), never by where the slide ends or whether it ends in a hole. The
  words come from `pondWords(pond)` beside the rules, not from the shared `makePond`, so a level that reuses the
  pond gets the list only once its own words are looked at. Level 24, Frosty Maze, is level 15's scene and rules on
  another pond, and has had that look: the same words, said of its own rocks, two snow drifts and three holes. The
  hint names a slide as its button does ("Slide up, toward the back"), with no arrow sign, which VoiceOver would
  read as "upwards black arrow". `apps/web/src/movesList.levels-15-24.test.ts` checks on both ponds, in every
  position, that a listener who knows only the rules card rebuilds the pond and Pip from the map, foresees where
  each slide ends and whether it splashes or wins, hears every hint as the name of a button, and wins from the
  words alone in 7 slides (level 15) and 15 (level 24); `e2e/tests/level-15-screen-reader.spec.ts` and
  `e2e/tests/level-24-screen-reader.spec.ts` win them in the browser by the buttons, and lose in a hole and undo.
- **Level 16's jars**: Firefly Jars' first line says every jar from the top down, a run of one kind said once
  with its count, and the moves left ("Top first. Jar 1: 2 pink hearts, a gold star. Jar 2: 4 blue bubbles. Jar 3:
  empty. … 12 moves left."). After a move, an undo or a redo it says only the two jars that changed and the moves
  left ("Top first. Jar 1: a gold star. Jar 5: a blue bubble. 11 moves left.", the rules' `describeChange`); a
  restart says every jar again, and the "Map" list has every jar, read when the player wishes. The kinds are the rules card's: gold stars, pink hearts, green diamonds and blue bubbles, so
  the line and the card are all a player needs. A button, and the hint in the same words, names the firefly that
  flies and both jars ("Move the blue bubble from jar 1 to empty jar 5", "Move the pink heart from jar 2 onto jar
  6"), never whether the move helps; both jars' numbers stand on solid discs while the hint is up. Empty jars are alike, so a move into either of two is
  one button, into the first; and a lone firefly into an empty jar, which a tap can make but which changes nothing
  but the count, has none. The line's words come from `jarWords(patience)` beside the rules, not from the shared
  `makeRules`, so a level that reuses the jars gets the list only once its own words are looked at; the buttons'
  are the hint's, from `makeRules`. Level 25,
  Firefly Rainbow, is level 16's scene and rules with seven jars and a fifth kind, the purple triangles its rules
  card names, and has had that look: the same words, counted down from its own 36 moves. Its whole line, with
  seven jars, is up to 81 words, so it is said only at the start and after a restart; after a move, at most 30. `apps/web/src/movesList.levels-16-25.test.ts` checks on both levels, in every position,
  that a listener who knows only the rules card rebuilds the jars and the count from the line and from the map,
  keeps them true from what each move and undo says changed, foresees what each button does (a loss too), finds a
  button for every move a tap can make, and wins from the words alone in 16
  moves (level 16) and 20 (level 25); `e2e/tests/level-16-screen-reader.spec.ts` and
  `e2e/tests/level-25-screen-reader.spec.ts` win them in the browser by the buttons, and lose at 30 and 36 moves
  and undo.
- **Level 18's logs**: Log Jam's logs are named by their line ("the log in column 2", "the long log in row 1"),
  and where two share a line, by their order along it ("the back log in column 6", "the right log in row 1"): logs
  on one line never pass each other, so a name holds all game. A button names the log, the way, how far and the
  cells it ends on ("Slide the long log in column 5 down 2, to rows 4 to 6"), never whether the slide helps. The
  line after each slide says where the raft is, which logs lie between it and the gap, and the slides left ("The
  raft is on columns 1 and 2 of row 3. Between it and the gap: the long log in column 3, the long log in column 5
  and the back log in column 6. 50 slides left."). The map ("Map") gives the pond row by row, then where each log
  lies. A position can have up to 18 buttons. The words come from `jamWords(jam)` beside `makeJam`; level 27,
  Timber Tangle, uses them for its own jam. `apps/web/src/movesList.level-18.test.ts` checks, for both levels,
  that no two buttons in any position are alike, that a listener who knows only the rules card rebuilds the pond
  from the map and finds the very buttons a tap allows (in about 1,400 positions each), and that it wins from the
  words alone in the fewest slides (20 and 30); `e2e/tests/level-18-screen-reader.spec.ts` wins level 18 in the
  browser by the buttons, and loses it at 50 slides and undoes.
- **Level 17's pond map**: Moonbeam Mirrors can't be won from the beam's state alone, as its win turns five
  crystals the beam doesn't reach yet. Its rules add `describeMap`, the whole pond in words, which the moves list
  shows as a list named "Map" that the player reads when they wish (it is not spoken after each move, and stays
  `sr-only` even for a keyboard user, who sees the scene): the pond's size, where the beam comes in, each row's
  flowers (lit or dark), crystals (leaning right, like /, or left, like \), rock and toad, what a lean does to the
  beam, and the beam's way now. The line said after each turn is short ("Lit: 1 of 4 flowers. The beam leaves
  the pond at the back. 9 turns left."). A button names its crystal and the lean it would get, and, for a crystal
  in the beam, what the turn would do, as the scene's dots show it ("…: the beam would hit the toad"). The words
  come from `spokenWords(layout)` beside the rules, not from the shared `makeRules`, so level 26 got them only
  once its own words were looked at (see below). `apps/web/src/movesList.level-17.test.ts` checks every line in every position
  against the puzzle, and wins the level as a listener would, from the words alone;
  `e2e/tests/level-17-screen-reader.spec.ts` wins it in the browser by the buttons, with the map's words written
  out by hand.
- **Level 26's pond map**: Moonbeam Maze reuses level 17's rules and, since its words were looked at on its own
  pond, its `spokenWords(LAYOUT)` too: eleven crystals, five flowers, two rocks and the toad right beside the way
  in, so at the start both crystals in the beam say "the beam would hit the toad". Its buttons come in the
  level's own order of crystals, each naming its row and column. `apps/web/src/movesList.level-26.test.ts` and
  `e2e/tests/level-26-screen-reader.spec.ts` check and win it as level 17's do.
- Emoji that decorate a heading are `aria-hidden`.
- When a card closes, the focus goes back to the control that opened it. If that one is gone, switched off or
  was never there (the rules card opens by itself), it goes to the play screen's Rules button; from the lose
  card to Undo, where Undo can still be used. So VoiceOver and a keyboard read on from a control, not from
  the top of the page. The focus moves without scrolling, and shows a ring only after a key press, never
  after a tap (`apps/web/src/focusReturn.ts`).
- The "This level can't be shown" card lies over everything, the rules card too. While it is up it has the
  focus, and what lies under it is `inert`: out of reach for VoiceOver and the keyboard, as it is for a finger.
  That begins once the card has been on the screen for half a second: until then a touch, and the focus, are
  still where the player had them (`CARD_SETTLES_MS` in `SceneGuard.tsx`).

## Voice Control: the name starts with the words on the screen

A player who can't touch the screen uses Voice Control: they say "Tap" and the words they see, and iOS finds the
control whose spoken name starts with them (WCAG 2.5.3, Label in Name). So a control that shows words is named
starting with exactly those words, all of them, in the same order and as one unbroken run, and VoiceOver's extra
detail comes after them, never before or between them: the Row button that shows "Row across ➜ with wolf" is
"Row across, with wolf"; level 3's button that shows "Pour into 3 L" is "Pour into 3 L, the 3 litre jug", not
"Pour into the 3 litre jug"; level 5's dimmed button that shows "Pick 1 or 2 explorers" is "Pick 1 or 2
explorers first, then cross", not "Cross, pick 1 or 2 explorers first"; a button that shows "Undo" must never be
named "Take back last move". W3C's test for the rule (ACT rule 2ee8b8) fails a word put between the shown ones,
and testers of iOS Voice Control found that it answers only when the name starts with them. Case, punctuation,
arrows, emoji and signs don't count, so a name keeps a shown "+" as it stands ("Cast off, Son + Guard", which
VoiceOver reads as "plus"), rather than saying "and" in its place. Two exceptions, each listed with its reason in
`e2e/labelInName.ts` and nowhere else: a unit's short form may be said as its word, as the names say "minutes" in
full, since VoiceOver can read "min" as "minimum" ("Zip, 1 minute" for "Zip · 1 min"); and a level card on the
map says "Level" before the number its medallion shows ("Level 7: Three Jealous Couples, 2 of 3 stars"), so
VoiceOver never reads a bare number. Shown words that are not the label, like a switch's line of help or a level
card's tagline, are the control's description (`aria-describedby`), read after its name. A control that shows
only an icon has no words to hold, and is named as above.

## The tests

- `apps/web/src/spoken.test.ts` (with `pnpm test`, so on every change): reads the source of the shell, the
  shared packages and every level, and fails on a `button`, `Button`, `motion.button` or `a` that has neither
  a label nor words of its own that VoiceOver can read. Words that CSS hides at some screen size
  (`hidden sm:inline`) are no name: on a phone they are not read. It also holds the play screen to what it
  says without a button: the move counter's role and words, the hint's live region, the canvas's role and
  name, and the cards' dialog role.
- `e2e/tests/voiceover.spec.ts` (with the play-through tests, in both builds): opens the level map, each About
  page, the reset question, a level's rules card and play screen, and the lose and win cards, looks up every
  control in view in the browser's accessibility tree, and fails on any with no name. On the play screen it
  also asks for the counter as a named picture whose count follows the moves, the scene as a named picture,
  and the hint inside a live region that was in the page before the hint. It closes each card, by taps and
  by keys, and fails if the focus is left on the page, if a ring shows after a tap, or if anything scrolled.
  And it brings up the "can't be shown" card over the rules card, and fails if the focus or the Tab key can
  get under it.
- `e2e/tests/label-in-name.spec.ts` (both builds) and `e2e/taps/tests/label-in-name.spec.ts` (every level, won
  by taps, at an iPhone's size held sideways): Voice Control's rule, from `e2e/labelInName.ts`. The first walks the
  level map card by card, a locked level's note, every About page, the reset question, and level 1's rules card,
  guide, play screen, hint, lose and win cards; the second checks the screen before every touch of every level,
  after every move, with the hint up, and on the win card. Each fails on a control whose name doesn't start with
  the words it shows as one unbroken run (and says which way: a word missing, the words in another order, words between, or not first), and
  lists in its report the icon-only controls and the names that pass only by one of the two listed exceptions.
  `e2e/tests/label-in-name-rule.spec.ts` holds the rule itself to W3C's passed and failed examples, and holds
  that a name with the shown words swapped fails as "said in another order", not as words between or missing.
- `e2e/tests/level-1-screen-reader.spec.ts`: wins level 1 with the moves list alone, each button found by its
  role and name and pressed by key, with no tap on the scene and no `?debug` hook, and checks the live
  region's words after every move against words written out by hand. It also loses and undoes, and checks
  that the list takes no room on the screen until it has the focus. `apps/web/src/movesList.test.ts` holds
  the words, and that the list wins level 1 by the solver's moves.
- `e2e/tests/screen-reader-levels.spec.ts`: the same for levels 2, 3, 4 and 6, each won by its buttons alone
  with every state line written out by hand, and a loss and Undo on the two that can be lost (2 and 6).
  `e2e/tests/level-5-screen-reader.spec.ts` does it for level 5, in 17 minutes, and loses it at 19 and undoes;
  `levels-8-10-13-14-screen-reader.spec.ts` and `levels-19-20-22-screen-reader.spec.ts` for those levels, with a
  loss and Undo on 13, 14, 20 and 22. Their unit tests are `apps/web/src/movesList.level-5.test.ts`,
  `movesList.levels-8-10-13-14.test.ts` (with 23) and `movesList.levels-19-20-22.test.ts` (with 28, which
  `e2e/tests/level-28-screen-reader.spec.ts` wins by the buttons in 24 slides, and loses at 80 and undoes). The unit
  tests walk every position of each of these levels: each button's words differ from its neighbours' and from
  the scene's own buttons, and each state line is short.
- **Levels 31 to 35 (Harvest Hollow)**: each has its own words. The Last Acorn groups its buttons by row
  ("Top row", "Middle row", "Bottom row") and says Nutkin's reply after every turn; Pumpkin Shuffle says the
  row slot by slot and how many moves are left; Five Watchful Owls groups its stumps by row, with "Lift an owl"
  first, and says how many stumps no owl is watching; Bunny Hop names each leap by its three burrows and says
  where the bunnies are when no leap is left; The Lantern Lock says which lanterns glow and offers only the
  switches that will move. `apps/web/src/movesList.levels-31-35.test.ts` checks the words in every position, and
  `e2e/tests/levels-31-35-screen-reader.spec.ts` wins all five in the browser by the buttons alone, and loses
  31, 32 and 34 to hear the loss and take it back.
