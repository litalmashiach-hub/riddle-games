# Accessibility Nutrition Labels: the answers for App Store Connect

App Store Connect asks each app which accessibility features it supports, device by device, and shows the answers on
its store page. This file holds the answers for the first update (`claude/first-update` at `0830b6c`, 11 December
2026; Sufficient Contrast on iPad judged again on 12 December, on the iPad contrast pull request, based on `c76a18b`),
judged by Apple's own criteria, with the evidence for each. Nothing has been entered in App Store Connect.

Apple's rule for every feature: "To indicate support for an accessibility feature in the Accessibility Nutrition
Labels, users must be able to complete all of the common tasks of your app using that feature." A feature that is
not ticked is simply not claimed; there is no "not applicable". Answers can be entered and saved as a draft before
launch, while the version is in an editable state such as Prepare for Submission; only publishing them waits, as
Apple says: "You can only publish support for devices that have a live version on the App Store." Once published
they show on the store page within 24 hours, and can be changed at any time without a new build. A label claimed
but not earned can draw App Review's request to change it (guideline 2.3).

## When to publish

The labels must describe the version players can download, so publish each one only once a live version earns it:

- **With the launch version (1.0, pull request #204):** only Differentiate Without Color Alone, on iPhone and iPad.
- **Only once the first update is live on the App Store** (not when it is submitted or approved): Sufficient
  Contrast and Reduced Motion, and VoiceOver on each device where a level has been won with it on a real device.
  The launch version lacks what they rest on: the bud and board-number contrast fixes (#247, #248, #262,
  #281), level 8's Reduce Motion fix (#230), and VoiceOver's focus and spoken-name fixes (#263, #266 to
  #269, #271).

Save the draft with only the ticks the live version earns, and press Publish yourself. Apple's
[Manage Accessibility Nutrition Labels](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/manage-accessibility-nutrition-labels/)
page settles how publishing works: answers are given device by device, and Publish asks which devices to publish
("Select each applicable device, then click Publish again"); it describes no way to publish one feature alone. It names only
Publish as what publishes a saved draft ("Click Publish to publish your responses to the App Store"), and says
nothing of a draft going live by itself at release. Who may publish, per that page: Account Holder, Admin,
Finance, App Manager or Marketing.

## The answers, ready to copy

In App Store Connect: the app, **App Accessibility** in the sidebar, then **Get Started**, then one device at a
time. Answer **Yes** to "Does your app support accessibility features on iPhone/iPad?" only once at least one feature below is ticked; then tick exactly
the features marked **Tick**.

| Feature | iPhone | iPad | What would change a "Leave unticked" |
| --- | --- | --- | --- |
| VoiceOver | Leave unticked for now | Leave unticked for now | Tick once someone has won a level with VoiceOver on a real iPhone, and on a real iPad (all 35 levels win by spoken buttons in tests), and only with the first update live |
| Voice Control | Leave unticked | Leave unticked | Spoken names now start with each button's visible words (#274); still needed: a visible way to reach the moves list, as the 3D scene's figures can't be named or numbered |
| Larger Text | Leave unticked | Leave unticked | The words drawn over the 3D scenes must grow too (name tags, readouts like level 5's torch clock, the scene's own buttons like level 1's "Row back") |
| Dark Interface | Leave unticked | Leave unticked | The play screens are bright daytime scenes and there is no dark setting; a dark or night look for every level would be needed |
| Differentiate Without Color Alone | **Tick** | **Tick** | – |
| Sufficient Contrast | **Tick** | **Tick** | – |
| Reduced Motion | **Tick** | **Tick** | – |
| Captions | Leave unticked | Leave unticked | Nothing to caption: no video, no speech |
| Audio Descriptions | Leave unticked | Leave unticked | Nothing to describe: no video |

So the first update earns **three on iPhone and three on iPad (Differentiate Without Color Alone, Sufficient
Contrast, Reduced Motion)**, published once the first update is live (see "When to publish"). VoiceOver is one
device check away on both.

## The common tasks

Apple counts the app's primary functions plus the first launch, login, purchase and settings. This game has no
login and sells nothing. Its common tasks:

1. **First launch**: the level map opens; level 1 opens with its rules card and the first-play guide (which can be
   skipped).
2. **Pick a level** on the level map (35 levels in six worlds, opened in order, and Endless Jugs, always open, after the last world).
3. **Play and win a level**: read the rules card, make moves, undo, redo, restart, lose and try again, win and
   see the stars.
4. **Hints**: the Hint button, its words and its marks in the scene.
5. **Settings**: About & settings (Sound, Music, HD graphics, Reset progress), and the Privacy and Contact pages.
6. **The guide**: the first-play guide on level 1, and the turn-your-phone tip.

## The evidence, feature by feature

Apple's criteria are quoted from its App Store Connect Help pages, read on 11 December 2026 (the pages carry no
date; links at the end).

### VoiceOver: leave unticked until heard on a device

Apple: "users are able to navigate and interact with visual elements, including text, media, buttons, and
controls, using only VoiceOver", and complete "all of the common tasks … without sighted assistance". Focus must
move into new screens and modals in a logical order.

What holds, in the code and the tests:

- Every level, 1 to 35, has a **moves list** a screen reader sees: real buttons for the moves that can be made
  now, and a line that says the puzzle's state after each move (see `docs/voiceover.md`). Each level is won from
  the words alone in its unit test (`apps/web/src/movesList*.test.ts`) and in the browser by the buttons alone,
  with no tap on the scene (`e2e/tests/level-1-screen-reader.spec.ts`, `screen-reader-levels.spec.ts` and the
  other `*-screen-reader.spec.ts` files).
- Every control has a name: `apps/web/src/spoken.test.ts` fails on any button without one, and
  `e2e/tests/voiceover.spec.ts` checks every control in view on the map, About, the rules, win and lose cards and
  the play screen.
- The focus moves into each card and back to the control that opened it, and keeps its place after a hint's Close,
  Back to levels and Skip the guide (#268, #269). The spoken names and hints were mended in #263, #266, #267 and
  #271, after a read of all 35 levels found unclear words in 22 of them (none stopped play).
- Apple's own accessibility audit (Xcode's) in the iPhone app on the simulator, on 9 December, found no missing
  description, element or trait fault on 11 screens at two iPhone sizes and two text sizes.
- On this head (`0830b6c`), the checks I ran pass (see "Runs on this head" below).

Why not yet: **nobody has used VoiceOver on a real iPhone or iPad.** The simulator cannot run VoiceOver, so every
check reads what VoiceOver would be given (Chromium's accessibility tree, the simulator's tree), not what it says
or how its cursor moves through the web view. The moves list is visually hidden; WebKit normally reads such
buttons, but that is unconfirmed here. Apple asks that the common tasks be completed "using only VoiceOver"; one
level won that way on each device is the evidence missing. Then tick it on both.

### Voice Control: leave unticked

Apple: "Users should be able to complete all of the common tasks … using only Voice Control, without touching the
display", "activate all tappable or clickable elements on the screen", "Show numbers" and "Show names" must reach
every interactive element, and labels should match the visible text.

- Visible text and spoken names: the VoiceOver fixes changed many spoken names; #274 adds a test that each visible
  control's name holds its visible words, and fixes the gaps. That part holds; the scene's figures below still keep
  the label unticked.
- **The scene's figures:** most levels are played by tapping figures in the 3D scene (an animal to board the boat,
  a disc, a jug). These are drawn, not page elements, so "Show numbers" and "Show names" give them nothing to say.
  The moves list has a button for every move, but it is hidden from sight, so a Voice Control player can't see what
  to say. Voice Control's grid ("Show grid", then a number) can still tap any point, but Apple names numbers and
  names, not the grid. I take that as a fail until there is a visible way to reach the moves list (for example a
  "Moves" button that shows it as the small panel keyboard users already get).
- Nothing has been tried with Voice Control, on a simulator or a device.

### Larger Text: leave unticked

Apple: "users can enlarge text to at least 200% or the maximum font size for the system"; body text should grow
"without affecting readability through overlapping layouts or severe truncation"; "If text is truncated, ensure
that users are still able to access the same information". Zoom does not count.

- What grows: every word of the map, the rules, win and loss cards, the top bar, the hint, the first-play guide and
  About & settings, up to **twice** at the three largest accessibility sizes (titles half as much, as iOS's own do).
  How: `apps/web/src/textSize.ts`, `docs/larger-text.md`. Checked by `e2e/tests/larger-text.spec.ts`, the layout
  and hint-placement suites at the largest size, Apple's audit on 9 December (no text-size or cut-off text fault at
  the largest size), and a first-time player's walk on 11 December that won all 35 levels by taps in the iPhone app
  at the largest text.
- What does not: **the words drawn over the 3D scenes** (`docs/larger-text.md`, "What does not grow"). Level 5's
  name tags ("Pip, 1 minute") and torch clock, level 9's, the jug amounts of levels 3 and 8, level 12's coin ledger
  and the scenes' own buttons ("Row back" in levels 1 and 2, level 6's "Sail") keep their pixel size, 12 to 17
  points. Only level 3's jug buttons, level 11's Cast off and the refused-tap notes grow. Several of these carry what
  a player needs to solve the level (who crosses in how many minutes, how full a jug is), and nothing visible
  repeats it in grown words. So a player who needs 200% can't play those levels by reading, and the common task
  "play and win a level" fails.
- To earn it: those words grow with the setting, as level 3's and 11's buttons do, clear of the pieces, on a small
  iPhone held sideways; then a look on a real device (`how-to/check-larger-text-on-device.md` in the project files).

This is a judgment call: one could read Apple's "body text" as the menus and cards alone, which pass. I read the
scene's labels as the text of the main task, and leave it unticked.

### Dark Interface: leave unticked

Apple: support it if "your app is dark by default for all common tasks", or lets the user keep the interface dark
(system Dark Mode, a custom dark scheme, or "as a last resort" Smart Invert). "Even temporary flashes of bright
content may cause discomfort."

- The menus, cards and settings are dark navy (`#0f2236`) by default. The play screens are not: most levels are
  bright daytime scenes, grass, river, sand, sky, filling the screen while the player plays.
- The game does not follow Dark Mode and has no dark setting.
- Smart Invert: since #259 it turns the menus, cards and text light and keeps the 3D scene in its true colours, as
  Apple wants for pictures. So under Smart Invert the play screen stays bright, and the menus turn light. That
  fits Smart Invert, but not the purpose of this label.
- To earn it: a dark or night look for every level's scene (a large art change), not planned.

### Differentiate Without Color Alone: tick on iPhone and iPad

Apple: "the common tasks of your app don't rely on color as the only way to convey information"; "a game may
distinguish teams using symbols, in addition to representing them with colors". No setting is needed.

- A check on 11 December (first-update branch, `1f9a015`) won every level by taps and viewed each one as red-green
  (protanopia, deuteranopia) and blue-yellow (tritanopia) color-blind players see it: **no level blocked**, seven
  at risk in small ways (10, 11, 13, 17, 23, 26, 34).
- All seven are now mended on this branch: words beside color in levels 10, 11, 13 and 23 (#261: "medium yellow
  cog", "✕ can't go", frogs "with flowers" and "with crowns"), the picked ring dashed so it differs from Hint's ring
  by shape (#260, level 34 and others), and the toad's warning dots as dark-edged crosses in levels 17 and 26
  (#265). Tests: `e2e/tests/color-words.spec.ts`, `place-labels.spec.ts`.
- Endless Jugs: its jugs' green and red feet, the gold label at the goal, Hint's gold button and the greyed buttons
  are each said in words too (each jug's label, the goal's pill, Hint's words, a greyed move's reason when tapped),
  held by `color-words.spec.ts`.
- An earlier play of all 30 levels then in grey (27 November) found none that turns on color alone.
- Limits: test browsers only, no color-blind player has tried it.

### Sufficient Contrast: tick on iPhone and iPad

Apple: the user interface of the common tasks, "including text, buttons, and other controls, meets general contrast
guidelines by default — usually 4.5 to 1 for most text elements"; for "interactive controls and non-text
representations of a state", "meeting a 3:1 minimum contrast ratio is commonly recommended". The bar used here is
therefore 4.5 to 1 for words and numbers and 3 to 1 for icons and for a state shown by look alone (an unlit bud),
from Apple's Sufficient Contrast criteria page, read again on 12 December 2026. "By default" means the look a player
gets without changing a setting: phone graphics on iPhone, full graphics ("HD graphics" on) on iPad. The game has no
light and dark modes, so one look is checked per device.

- `e2e/tests/contrast.spec.ts` measures every text, number and line icon of the level map, About and the rules,
  hint, loss and win cards against what is drawn behind it, from pictures of the real page, at four sizes (three
  iPhones and the iPad held sideways), at WCAG's 4.5 to 1 and 3 to 1. Method: `docs/text-contrast.md`. It measures
  Endless Jugs the same way: its map card, and at the four sizes the riddle at its start, Hint's words with a jug's
  buttons up and one move before the win (phone graphics on the iPad size too); its rules and win cards at one size,
  as the levels' cards are.
- Inside the levels, eleven labels in nine levels read under their bar on 27 November; all eleven were lifted to
  5.3 to 1 or more and checked again (launch version). Level 34's numbers (`level-34-numbers-contrast.spec.ts`) and
  the moon-flower buds of levels 17 and 26 (`moonflower-bud-edges.spec.ts`, #247, #262) have tests of their own.
  Levels 31 to 35's play screens, measured on this head, pass (see "Runs on this head").
- Apple's audit on 9 December found no contrast fault on 11 screens of the iPhone app (it may check web content less
  thoroughly than native screens).
- **iPad, at full graphics (its default), 12 December:** every level and Endless Jugs pass at the 11-inch and
  13-inch iPad sizes held sideways (1180 by 820 and 1366 by 1024), measured from pictures of the real game. Two
  things failed and were fixed in the iPad contrast pull request:
  - Level 26's unlit buds read 1.81 to 1 against their pad near the end, as the lit flowers' light and bloom
    brightened it. The pads under the flowers are now a deeper green, a lit flower's light reaches only its own pad,
    and a lit crystal glows half as bright at full graphics. The weakest bud now reads 3.34 to 1 (iPad Pro 13-inch)
    to 3.50 to 1 (iPad 11-inch) against its pad at all five iPad sizes, and 3.63 to 3.75 on iPhone; its fill reads
    4.75 to 1 or more against its own dark outline. Lit flowers still glow and bloom, so lit and unlit stay apart.
    Held by `moonflower-bud-edges.spec.ts`, which now runs the five iPad sizes at full graphics.
  - The row and column numbers painted on the boards of levels 15 and 24 (the ice) and 17 and 26 (the lagoon) stood
    on a see-through disc, and at full graphics some read 1.7 to 4.5 to 1. Every number on those boards now stands on
    a solid disc, as level 34's do (Hint's two numbers in levels 17 and 26 get its gold band round the disc). Level
    15's row numbers also stand a little higher: a snowbank hid the bottom of row 2's disc up to the foot of the
    "2", which then met pale snow at 2.4 to 1, on iPhone as well. Now every number on those boards reads 7 to 1 or
    more against its disc, at both iPad sizes and on iPhone.
- Measured on the iPad sizes, each level at its start, halfway with a hint up, and (11-inch) at the win: the lowest
  text reads 5.15 to 1, the lowest icon 6.45 to 1. Two probe readings were wrong, not the game: level 8's jug
  plates and level 28's "Family" plaque are drawn in the 3D scene, where the probe can't find the letters; measured
  from the pixels they read 5.6 to 10.3 to 1 and 9.0 to 1.

### Reduced Motion: tick on iPhone and iPad

Apple: the app qualifies once it "no longer displays problematic motion triggers to users whose setting indicates a
need or preference for reduced motion": scaling, spinning, depth effects, multi-axis motion, ongoing motion.

- With iOS's Reduce Motion on, the game holds still unless the player moves something: no camera fly-in, no shake
  or zoom on a loss, no confetti, no spinning stars, no ambient loops (water, bobbing, twinkling, pulsing hint
  marks); the cards fade instead of sliding or swelling. The puzzle's own moves still play (a boat crossing).
  Code: `packages/fx/src/reducedMotion.ts`. Test: `e2e/tests/reduced-motion.spec.ts`, which compares two pictures
  of every level a second apart (at most 0.2% of pixels may differ), watches the camera from the page's first frame
  for a fly-in, and checks every loss's camera; every level is won by taps with the setting on in the real-tap run.
  Endless Jugs is held to the same (its first riddle and the next, Hint's gold button, the scene behind its win
  card), also at the iPad's size.
- In the built iPhone app on the simulator (26 November), the web view reported the setting correctly, followed a
  change without a restart, and six levels and the map held still (0.0% of pixels changed).
- Limits: not yet seen on a real device (`how-to/check-reduce-motion-on-device.md` in the project files).

### Captions and Audio Descriptions: leave unticked

Apple: Captions are for "video played through your app, including game interstitials and audible dialogue", or
transcripts of audio-only content; Audio Descriptions narrate video. "If … very little or no captioned content is
available on your app, don't indicate support."

- The game has no video, no cut scenes and no speech. Its sound is music and effects made in code
  (`docs/music.md`). Every sound that tells something has a visual twin: a refused move shows a "✕" note with words
  (`RefusalMark`), a loss shows its card, a win its stars. So there is nothing to caption or describe, and both
  stay unticked.

## Runs on this head

On `claude/first-update` at `0830b6c` (11 December 2026), in this container (Chromium, no graphics card):

- `pnpm typecheck` and `pnpm test`: pass, 1,739 tests in 124 files (1 skipped).
- `pnpm build` and `pnpm build:app`: pass.
- The browser suites behind these answers, against both builds at the iPhone sizes (852 by 393, 667 by 375, and the
  app build at 852 by 393), in 57 minutes: **314 passed, 0 failed**; 99 were skipped by the files' own rules (a
  file that runs once per build, or sets its own sizes). The files: `voiceover.spec.ts`,
  `level-1-screen-reader.spec.ts`, `screen-reader-levels.spec.ts` (levels 2, 3, 4, 6),
  `levels-31-35-screen-reader.spec.ts`, `larger-text.spec.ts`, `level-11-cast-off-larger-text.spec.ts`,
  `levels-31-35-larger-text.spec.ts`, `reduced-motion.spec.ts` (every level), `color-words.spec.ts`,
  `contrast.spec.ts` (four sizes, iPad included) and `level-34-numbers-contrast.spec.ts`.
- The play screens of the five newest levels (31 to 35), which came after the November contrast measurements: a
  one-off probe kept from the 27 November measurement (not in the suite) measured the top bar, the move counter, every button, the hint's words and
  the win card at the start, halfway with a hint up, and at the win, at 852 by 393 with phone graphics: **all 15
  screens pass**, the lowest text reads 8.4 to 1 (bar 4.5), the lowest icon 7.5 to 1 (bar 3). Only
  the disabled Redo button reads under its bar, which WCAG leaves out. The probe does not read the letters and numbers painted on the boards (level 33's A to E and
  1 to 5); by eye they are white on dark discs.

### Runs for the iPad contrast pull request (12 December 2026)

On the iPad contrast branch, in this container: the browser suites on its merge of `claude/first-update` at
`9380da8`; typecheck, unit tests, build and level 33's play screens (its hint moved in #284) again on its merge of
`c76a18b`, which added only that, test files and docs.

- `pnpm typecheck`: pass. `pnpm test`: 1,739 passed, 1 skipped (124 files). `pnpm build` and `pnpm build:app`: pass.
- The browser suites behind these answers (the files listed above, with `moonflower-bud-edges.spec.ts`,
  `place-labels.spec.ts`, `label-in-name.spec.ts` and `label-in-name-rule.spec.ts`), against both builds at every
  size the config gives them: **460 passed, 0 failed**, 210 skipped by the files' own rules.
- `hint-off-board.spec.ts` and `crowded-spots.spec.ts` for the four boards whose numbers changed (levels 15, 17, 24,
  26): **64 passed, 0 failed**, 32 skipped.
- The specs that the Voice Control names (#274) touch: **249 passed, 0 failed**, 92 skipped.
- Every level and Endless Jugs at full graphics at 1180 by 820 (start, halfway with Hint, win: 107 screens) and
  1366 by 1024 (start, halfway with Hint: 72 screens), and the painted numbers and letters on all 13 boards at both
  sizes and at 852 by 393 with phone graphics: one-off probes, not in the suite (kept in the project files). All
  pass; readings above.

## Findings for the team

- **Voice Control:** the moves list is the only way to move pieces without touching the scene, and it is hidden
  from sight. A visible "Moves" button that shows it would give Voice Control (and Switch Control) players a route.
- **Larger Text:** the words drawn over the 3D scenes don't grow. Those that carry what a player needs to solve the
  level (levels 3, 5, 8, 9, 12 and the scene buttons) are the gap.
- **Sufficient Contrast on iPad:** fixed in the iPad contrast pull request (level 26's buds, and the board
  numbers of levels 15, 17, 24 and 26). The every-level iPad measurement is a one-off probe, not in the suite; the
  buds have a test of their own at the iPad sizes, the board numbers don't yet.

## Apple's pages

- Overview: https://developer.apple.com/help/app-store-connect/manage-app-accessibility/overview-of-accessibility-nutrition-labels
- Managing the labels: https://developer.apple.com/help/app-store-connect/manage-app-accessibility/manage-accessibility-nutrition-labels
- Criteria, one page each: `voiceover-evaluation-criteria`, `voice-control-evaluation-criteria`,
  `larger-text-evaluation-criteria`, `dark-interface-evaluation-criteria`,
  `differentiate-without-color-alone-evaluation-criteria`, `sufficient-contrast-evaluation-criteria`,
  `reduced-motion-evaluation-criteria`, `captions-evaluation-criteria`, `audio-descriptions-evaluation-criteria`,
  all under https://developer.apple.com/help/app-store-connect/manage-app-accessibility/
