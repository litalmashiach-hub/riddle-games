# What's New for the first update

The text for the App Store's "What's New in This Version" field when the first update (the first version after 1.0)
is sent. It covers every pull request merged into `claude/first-update` up to #368, at head `bc75f5f`
(18 December 2026), and says only what a player of the 1.0 launch version (the launch branch at `87da314`) will notice.
Nothing has been sent to the store. The app's name is left out, since it isn't chosen yet.

## The text (3,980 characters)

Apple's limit is 4,000. Counted by a program, with each bullet sign as one character.

```
Thanks for playing! This update polishes taps, sounds and saving, and works better with larger text, Bold Text, Increase Contrast, VoiceOver and for colour-blind players.

TAPS AND SOUNDS
• Taps land where you mean them: name labels in level 5, hats in level 7, the raft in level 11, stones in levels 19 and 28.
• In levels 1, 2, 6, 7 and 11, a quick double tap no longer seats a rider and takes it straight back out.
• If your phone stalls mid-move, the moved piece has landed by the time you can tap again: levels 1, 2, 4–7, 9–13, 15, 18–20, 23, 24, 27, 28, 30.
• Figures in place no longer hop on the spot when you pick another (levels 1, 7) or after Undo or Restart (levels 1, 2, 7). In level 1's loss scene, the animal that crossed stays ashore.
• Taps beyond the six a move can hold now show "Too many taps at once", not just a sound.
• If a notification or swipe cuts a touch short, a one-finger slide turns the view again instead of zooming.
• On iOS older than 18.2, a quick run of taps no longer slips in an extra move.
• Undo and Restart hush the sounds of the move they take back; each win's fanfare plays once.
• When a call, Siri or an alarm ends with the game on screen, the music comes back by itself.
• Level 8: Undo and Restart end a gag at once; with Reduce Motion on, gags stay still and never hold up a tap.
• Level 10: putting a cog back after the "too big" gag no longer replays it, and Undo or Restart ends it at once.

SAVING AND COMING BACK
• If the app closes on a loss, you come back one Undo before it.
• A tap made just before you leave a level no longer reopens it the next time the app starts.
• Back from another app, no "This level can't be shown" card flashes while a level loads or its scene returns.

EASIER TO SEE
• Level 5's name tags keep apart as the explorers walk, as do level 9's time badges on smaller iPhones.
• Level 11's labels keep off Mom's parasol and the raft, and come back in place after each crossing.
• Speech bubbles stay apart and on screen in levels 5, 14, 18 and 27; level 14's also with Reduce Motion on.
• Level 12: "CUCKOO!" keeps off the top bar, it and the coins' bubbles keep clear of the "Oh no!" and "Solved!" cards, and at larger text Clues keeps clear of Hint.
• Levels 17 and 26: the unlit moon-flower bud is pale, glowing and outlined.
• Levels 15, 17, 24, 26 and 34: every board number is easy to read.
• Hints find room beside the pieces where they can (levels 22 and 29 at every text size, every level at larger text) and keep off level 33's owls and Nutkin.
• At the largest text, level 9's lantern note keeps clear of Undo.
• At larger text, the words over the 3D scenes grow too, clear of each other and the buttons, as does the hint's close button.
• With Bold Text on, most of the game's words get bolder, like iOS's own.
• Clearer words in levels 11, 20 and 30; frog hints in levels 13 and 23 say which way each frog goes; level 29's hints name its rows: back, mid-back, mid-front, front.

COLOURS
• With Increase Contrast on, faded words and dimmed buttons are stronger, and see-through panels nearly solid.
• With Smart Invert on, the scenes keep their true colours.
• The ring round a picked piece is dashed, unlike Hint's gold ring.
• Not by colour alone: level 11's Cast off says when a crew can't go, frogs in levels 13 and 23 are named by their flowers and crowns, and level 10's hints name cogs by number.
• Levels 17 and 26: a path that would wake the toad shows crosses, not dots of another colour.

VOICEOVER AND VOICE CONTROL
• VoiceOver keeps your place when you close a hint or skip level 1's guide, and back on the map lands on the level you left.
• Clearer spoken words: litres in full, level 9's lantern clock, level 11's Cast off saying which son or daughter is aboard, no emoji read by name.
• Level 12's empty ledger rows and Shelly's patience in levels 19 and 28 are read in one go.
• Voice Control: buttons' spoken names hold the words shown on them, in order.

Happy puzzling!
```

## The iPad group: still open

Two merged fixes help only an iPad that runs the game in a window that truly resizes. The text above leaves them out.
If the update is built with Xcode 27 (#243, not merged) and they are seen working there, add this just above
"Happy puzzling!" (+233 characters). The text is now 3,980 characters, so with this paragraph it would be
4,213, over Apple's 4,000: cut at least 213 characters first. The two lines to drop, by least loss to players, are
"If a notification or swipe cuts a touch short…" (109 with its line break) and "Level 10: putting a cog back after the
"too big" gag…" (114), which leaves 3,990 with the iPad paragraph in. Move both to "Dropped for length" below:

```
ON IPAD
• On iPad, when the game runs in a smaller window, its buttons and the map's title stay clear of the window's own controls, and in the smallest windows at the largest text, "Let's go!" keeps clear of the rules card's words.
```

Why it is open: on iPadOS 26 a player can already put today's game in a window, but iPadOS 26 shrinks the whole game
and still tells it it has the full screen, so the window-controls fix (#242) never switches on there, and the
"Let's go!" fix (#252) acts only in windows narrower than about 590 points, which only a resizing window gives. Both
have been seen working only on iPadOS 27 with an Xcode 27 build, in Apple's simulator.
#283 also keeps the hint note off the board in the two resized iPad windows its test uses (589 by 491 and 486 by 375);
like the two fixes above, that part acts only in a window that truly resizes, and the hint line in the text claims it
only for the full screen, where #283 was measured at 1024 by 768 and 1366 by 1024.
#333 (level 17's hint off row 4's card in an iPad's smallest window, 486 by 375) is the same kind: it acts only where
no place clears the board, which on iPad needs a window that truly resizes. The full screen keeps its old place.

## Each line, and the pull requests behind it

Every pull request named here is merged into `claude/first-update`. Their checks ran in a test browser or Apple's
simulator, not on a real iPhone or iPad, and spoken words were read from the browser's accessibility tree, not
heard under real VoiceOver (each pull request says what it ran).

| Line | Pull requests | What changed for a player |
| --- | --- | --- |
| Taps land where you mean them | #215, #216, #217, #220 | Level 5's name labels answer again after a crossing; level 7's hats pick the gent mid-sway; level 11's paddle wheel and seated riders take taps; in levels 19 and 28 a stone tapped during a slide shows it is waiting, and a double tap no longer slides it back. #328 (merged 15 Dec) closes a one-frame gap in level 19's rule: a tap in the very frame a kept slide starts no longer slides the stone back |
| Double tap in levels 1, 2, 6, 7 and 11 | #315 | A quick second tap (about 80 ms, on a slow phone up to 400 ms) on a figure just seated took it straight back out, or now and then boarded the figure behind; the launch version does this in all five of these crossing levels (boat, barge, balloon and raft; its own probe). A tap within 500 ms of a seating tap that would unseat the same figure, or lands on the same spot, is now let go; a calm second tap, a tap on another figure, and VoiceOver, switch or key presses act as before |
| A slow moment mid-move | #347, #349, #351, #352, #354, #355, #356, #357, #359 | A phone can hold one frame for about half a second. A move's animation counted from the frame or the drawing after it, while the game's tap lock counted from the move itself, so the piece could still be moving (up to about 5 scene units away, for about half a second) when taps came back, and a tap where it stops met nothing. Every moved piece now counts from the move itself: level 1 (#349, #356), 2, 7 and 20 (#349, #359), 4, 9 and 10 (#347, #357), 5, 13 and 18 (#354, #359), 6, 11 and 12 (#359; level 12's coins also all land before the lock lifts even at normal speed, #351), 15 and 19 (#357), with the levels that reuse those scenes (23, 24, 27, 28 and 30). #352 and #355 are the shared clock they use. Measured in a test browser with a 650 ms hold, not on a phone. Levels not named were not changed, so the line names its levels. In levels 4, 20 and 30 the moving piece takes no taps itself, so the line says the piece "has landed" rather than promising a tap on it. Levels 1 and 2's rider (by about 30 ms) and level 12's last coins (by up to 0.2 s) were late even with no stall; that is fixed too |
| Figures no longer hop on the spot; level 1's loss scene | #364, #365, #366, #367 | Each figure's path was keyed to the whole boat or basket, so a pick, an Undo or a Restart restarted every figure's path and those already in place hopped on the spot (0.4 to 0.7 high, for about 400 to 500 ms); a quick tap on a figure in the air could miss it (level 1: after picking the wolf; level 2: 2 of 7 taps after Undo). Level 1 (#364): picks and Undo/Restart; level 7 (#365): picks and Undo/Restart; level 2 (#366): Undo/Restart only (its picks were already per figure). In level 1's loss scene the animal that just crossed snapped back into the boat at each beat, and a sheep with the farmer hopped; now only the two in the scuffle move (#367). The launch version has the same keys (read in its level 1 scene). Hops as the boat sets off and in loss scenes elsewhere stay, since taps wait then |
| Too many taps at once | #362 | While a move plays the game keeps up to six taps waiting and turns one more away (`HELD_TAPS_MAX`, 6), so the line says "beyond the six". In 1.0 that refusal was only the short "no" sound, so with sound off the tap did nothing. Now it also shows the red refused-tap note "Too many taps at once" over the spot, on every level, read by VoiceOver like the other notes; a quick run of turned-away taps shares one note |
| One-finger slide after a cut-off touch | #317 | When a notification or system gesture swallowed a finger's lift, the camera kept counting that finger, so every later one-finger slide was taken for a pinch (level 1: turned 0 degrees and zoomed out to the limit, where a plain slide turns 38.9 degrees) until the player left the level. The launch version is untouched by it. Checked in a test browser, not on an iPhone |
| iOS older than 18.2, no extra move | #227 | A touch's late click could count as a second tap; now it is matched to its own touch |
| Undo and Restart hush sounds; fanfare once | #224, #240, #222 | A loss sound stops on Undo or Restart in every level; levels 17 and 26 no longer ping after undoing the first turn; the win fanfare plays once |
| Music back after a call | #295 | On an iPhone a call, Siri or an alarm stops the game's sound. If it ended while the game stayed on screen, the iPhone's web engine could leave the game's sound engine paused, and the music stayed off until the next touch (1.0's code does the same). Now the game asks it to resume at once; the Sound and Music switches still decide what plays. Checked in a test browser with a stand-in for that engine (8 of 8 cases pass; the paused case failed on 1.0's code), not on an iPhone or in the simulator: what iOS does rests on WebKit's code and tests as read |
| Level 8 gags | #230, #225 | Undo or Restart during a gag ends it; with Reduce Motion on nothing of a gag flies, and a tap right after it is taken |
| Level 10's "too big" gag | #348, #350, #353 | In 1.0 the gag stays set after it plays: a tap putting the cog back on its own pillar played the whole gag again and left the cog hovering (#348), and the next move skimmed low for a drawing. Undo or Restart now takes the gag's word and stars away in the same drawing (#350) and reopens taps at once instead of up to 1.29 s later (#353; 1.0 keeps that lock too). The line says "ends it at once", which covers both |
| Saving: a loss closed | #226, #235 | A closed app on a loss reopens one Undo before it. The win half of #226 (a win saved at the winning move) and #218's one-second start are in the launch version since #311 (14 Dec), so the line no longer claims them |
| Leaving a level mid-move | #324 | A tap made while a move runs is held and played when the move ends. In 1.0, if the player pressed Back to levels first, a held tap that came due while the level faded out was still played, wrote the left level's save back, and the next cold start reopened that level with its moves in place of the map (seen on levels 35 and 14 at two iPhone sizes, every time on the real clock). From the moment the player leaves, held taps are let go and nothing is saved. The line says "a tap made just before you leave": the tap is one made while a move still ran |
| No false "This level can't be shown" card | #334, #336 | The 30-second give-up timer for a loading level, and the 2.5-second grace for a lost 3D scene, counted time spent in another app. Back after 35 s or more away during a load, the card flashed for 1 to 4 s (210 of 210 runs on the launch version); a scene lost while away showed the card while away and on return until restored. Both timers now count only time on screen. A scene still lost 2.5 s after the return still shows the card, so the line says "flashes" |
| Level 5 tags; level 9 badges on smaller iPhones | #253, #255 | Tags and badges were measured a frame late and could be drawn over each other; now none overlap. Level 9 overlapped only at the smallest iPhone size, so the line says "smaller iPhones" |
| Level 11's labels: parasol, raft, back in place | #246, #258 | Labels lay over Mom's parasol and the raft (#246). After a crossing, a returning label first stood at its old place for a frame or more, so on a slow phone a quick tap could pick the wrong person; now each comes back where it stays (#258) |
| Speech bubbles apart and on screen; with Reduce Motion | #245 (#254 mends its slip); #331, #332, #335 | Level 5 after Restart from the dark, level 14's splash words, and "hee hee!" at the screen's edge in levels 18 and 27. With Reduce Motion on, the shared bubble code (also in 1.0) told frames apart by a clock that Reduce Motion holds still, so bubbles were pushed apart once at most and could lie on each other (level 14's "*yaaawn*" over "Zzz…"); #331 counts frames another way, and #332 and #335 keep pushed-down bubbles off each other and in order. Only level 14's loss was measured with Reduce Motion (level 5 spreads its own bubbles, and 18 and 27's "hee hee!" is drawn another way), so the line names level 14 alone for it |
| Level 12: CUCKOO and the coins' bubbles | #338, #340, #342 (Clues/Hint: see its own row) | After a wrong naming, "CUCKOO!" sprang in over the HD switch at the top and the "Oh no!" card over it (the launch version does the same); it now keeps off the top bar and beside the card, or steps away where nothing leaves room (#338). The fake coin's "Hehe!" bubble lay under "Oh no!" (#340) and the gold "Coin 9: lighter!" bubble under "Solved!" (#342); each now moves over, under or beside the card, or hides while the card is up where none has room. The line names those two cards |
| Moon-flower buds, levels 17 and 26 | #247, #262, #281 | The unlit bud is pale lilac with a soft glow (#247), then a thin dark outline and a little more glow (#262). #281 deepens the green of the pads under the flowers and keeps a lit flower's light on its own pad, so on iPad at full graphics level 26's weakest bud went from about 1.7 to 1.8 to 1 against its pad to about 3.3 to 3.5 to 1, and on iPhone to about 3.6 to 3.75 to 1 (Apple's bar for such a mark is 3 to 1). Measured in a test browser without a graphics card, not on a device. So the line now holds on iPhone and iPad, and still names neither |
| Board numbers, levels 15, 17, 24, 26 and 34 | #248, #281 | Level 34's numbers stand on a solid disc (#248). #281 puts every row and column number of levels 15, 17, 24 and 26 on a solid disc too, and lifts levels 15 and 24's row numbers, where a snowbank hid the foot of row 2's disc (2.4 to 1 on iPhone, now at least 11 to 1). On iPad at full graphics level 26's numbers went from 1.7–2.6 to at least 7 to 1 |
| Hints keep out of the way | #249, #254, #251, #257, #264 | Levels 22 and 29: the note keeps off the pieces at every size (#249, #254). At larger text: off level 34's numbers (#251), off the pond in levels 18 and 27 (#257), and, by one shared rule, off every other level's pieces and number cards where a place allows (#264; levels 3, 15, 17, 20, 21, 24, 26 and 33 were covered before). On iPad at the largest text this used to be measured but not kept: #283 makes the shared rule hold on iPad too (level 15 and 24's arrows and otter, level 34's numbers), and holds level 29 to it. Where no place clears the board (level 21 on the smallest iPhone; the ice of levels 15 and 24 on iPad) it covers the least it can, so the line says "where it can". Level 33: at the standard size on the 852-wide iPhone the note stood over the front row's stumps and an owl, and now keeps off the stumps and the owls waiting on the branch (#284); at the largest text it covered most of Nutkin the squirrel on every iPhone, and Nutkin now stands further back, a little smaller, with the note clear of him (#285) |
| Level 9's lantern note | #219, #322 | At the largest text it sits clear of Undo. #277's larger scene words had pushed it over HD, Sound and Rules on the 852-wide iPhone; #322 tries narrower shapes until one fits, so the line holds again (the launch version still lays it over Undo) |
| Scene words grow with the text | #277 | The words a level writes over its 3D scene stayed at their size while the rest grew: the go buttons ("Row across", "Sail", "Fly over"), the name tags of levels 5, 9 and 11, level 5's torch clock, level 9's lantern clock, the jug amounts of levels 3 and 8, level 12's ledger and buttons, and the readouts of levels 10, 14, 16, 17, 18 and 19. They now grow up to twice their size (comic words by half), and at the standard size nothing changes. Its test plays every level at the standard and largest size on three iPhone and two iPad sizes, and checks each word grows, no two grown words overlap, and none runs under the top bar, the undo buttons or Hint, off the screen or into the safe area. Checked in a test browser, not on a device. Painted board numbers and level 19's plaque keep their size (they are drawn on the scene), so the line names words, not every number. Two places where grown words didn't keep clear yet were mended after it merged, before any player had them (#300, #301; see "Left out") |
| Level 12's Clues keeps clear of Hint | #287, then #277 | At larger text the Hint button grows and reached up under level 12's column of buttons, so the bottom of "Clues on"'s touch area lay on Hint and a tap there could open a hint (on the 667- and 852-wide iPhones; level 12's layout and the Hint button were the same in 1.0). #287 moved Clear beside Clues; #277 then gave grown level 12 two side columns, with Clues at the head of the left one and Clear, Weigh and Name the fake on the right. That layout is what ships. #287's touch test passes on it |
| Bold Text | #303 | In Apple's simulator, Bold Text reached only the system font: no word of the game, which uses its own fonts (Nunito and Fredoka), changed. The app now marks the page while Bold Text is on, and the words of the map, cards, menus and buttons step up a weight. Fredoka's bold words are already at its heaviest and keep it, and words a 3D scene draws with a weight of its own keep it (most are already bold), so the line says "most". Checked in a test browser (weights off and on; the map, every About page and every level's rules card still fit, with "Let's go!" in view, at the standard and largest text on three iPhone sizes) by a unit test of the app's page script, and in Apple's simulator at iPhone SE and iPhone 17 Pro Max sizes, 11 screens each (with Bold Text on, the app marks the page on every screen and the words weigh 700, 700 and 800 at the standard and largest text; Apple's accessibility audit found no clipped text). Not seen on a real iPhone, and a change of the setting while the game is open can't be played from a script |
| Close button and Cast off grow | #238, #263 | The hint's ✕ grows with Larger Text (#238). Level 11's "Cast off" words grow up to twice their size and the button grows down into the canal, off the raft (#263) |
| Clearer words; frog hints; level 29's rows | #237, #358, #360 | Level 30's rules card and place name, level 20's move count, level 11's loss card; frog hints in 13 and 23 say "leaps right" or "hops left". Level 29's first hint said "the second right one" on a patch of four rows; its rows are now named back, mid-back, mid-front and front in the hints, the moves list's buttons (VoiceOver) and the map in words (#358), and a hyphenated row name is never split across two lines (#360) |
| Increase Contrast | #307 | With Increase Contrast on, 1.0 looked exactly the same. Now faded words take their full colour (map, About pages, play screen, cards, loading and error screens, and the levels' own faded words), the frosted glass panels turn a deep, nearly solid blue, switched-off buttons dim to 0.7 instead of 0.4 and off switches get a darker track. Colour only, nothing moves; with the setting off nothing changes (0 pixels differ on 8 screens). The 3D scenes, decoration and the gold hint toast are left alone, so the line names words, buttons and panels. Measured in a test browser |
| Smart Invert | #259 | iOS's Smart Invert turned every level's 3D scene into a negative; now the scene keeps its true colours and the rest follows the setting |
| Picked ring dashed | #260 | The green "picked" ring looked like Hint's gold ring to red-green colour-blind players; rings that are not Hint's are now dashed. Hint's own ring is unchanged |
| Not by colour alone | #261 | Level 11's pink Cast off button now also says "✕ can't go"; frogs in levels 13 and 23 are named by their flowers and crowns on the rules card and in hints |
| ... level 10's hints by number | #267 | Level 10's hints and move buttons name cogs by number ("Move cog 1 to the second pillar"), not by colour |
| Crosses for the toad's path | #265 | In levels 17 and 26 the look-ahead path that wakes the toad was pink against lilac; it is now small dark-edged crosses against round dots, and the rules card's tip says so |
| VoiceOver keeps your place | #268, #269 | After a hint's Close the focus goes to Hint; after Back to levels it goes to the card of the level just left (also Endless Jugs and About); after Skip on level 1's guide it goes to Rules |
| Clearer spoken words | #266, #271, #263, #274 | Litres in full (the rules cards of levels 3, 8 and Endless Jugs also show "litre"); level 9's lantern clock read as a time; emoji no longer read by name. Level 11's Cast off used to say "Cast off, Son and Guard" whichever son rode; it now says its shown words and, where only one of two sons or daughters is aboard, which one: "Cast off, Son + Guard (the first son)"; two daughters stay "Daughter + Daughter" |
| Empty ledger rows and Shelly's patience in one go | #294 | Found by Apple's accessibility audit in the simulator. Level 12's empty ledger rows were read "Weighing", then "1", and the patience meter of levels 19 and 28 "Shelly's patience:", then "60" (1.0's code splits them the same way). Each is now one stop with the whole words (a row that holds a weighing is still its coin numbers and sign, read one by one, so the line says "empty"), and the plaque's lone "Shelly" or "Family" is no longer read. Nothing changes on screen. Checked in a test browser's accessibility tree, not heard under VoiceOver on a device |
| For Voice Control | #274 | Every control that shows words now has a spoken name that holds those words as one unbroken run, in the same order, at its start, bar the two exceptions below, so the name holds what a player sees (for example level 5's dimmed button "Pick 1 or 2 explorers first, then cross", level 7's "Fly over, Mr Coral + Mrs Coral", About's "Levels, back to the map"); a test checks it on every screen of every level. Two exceptions, listed in the fix: short units are said in full ("Cross ➜ 10 min" is spoken "Cross, 10 minutes"; "L" as "litres"), and the compact level cards on the sideways phone map show "7" but are spoken "Level 7: Three Jealous Couples, …", so VoiceOver doesn't read a bare number. So the line says the names hold the shown words in the same order, not that they start with them or match exactly. Checked in a test browser's accessibility tree, not under real Voice Control, and Apple doesn't document how Voice Control matches names, so the line says only what changed |

## Left out on purpose

- **Tests, docs and build changes no player sees:** #229, #231, #241, #244, #250, #256, #270 (a test that 1.0's saves load in this update: nothing was lost, so no fix), #272, #273 (the App Store accessibility answers), #275, #276, #278, #279 (this text), #280, #282, #286, #288 (when each accessibility label may be published), the test fix in #219, the tip test in #290, #291 (the tip test), #292 (this text), #293 (the scene words test waits for words to settle), #296 (level 12's tap player at larger text), #305 (the speech bubble test counts the first-play guide's words), #306 (this text), #309, #321, #330, #337, #339, #341 and #363 (tests only), and the notes added straight to the branch.
- **#289:** a larger keep-off box round Nutkin in level 33 and its test. The note's place and word size don't change, and nothing Nutkin does changes.
- **Level 12's reading order (#290):** #287 moved Clear on screen only, so with larger text a screen reader read Clear first while it showed third. #290 mended that, and #277's two columns keep Clear first both on screen and when read. In 1.0 the order already matched the screen, so players never had it wrong.
- **Slips #277 made and mended before it merged:** level 9 after a live text-size change, level 14's "Blub!" under a grown "SPLOOSH!", and level 12's grown Clues switch on the light wall.
- **Upright phones only:** #299 (level 12's Weigh, Heavier and Lighter whole in the narrow right column), #302 (level 12's ledger whole in the narrow left column) and #304 (level 12's status words whole there) act only where level 12's columns are under 160 points wide, which is a phone held upright at the largest text, on the website. The app is always held sideways, so on iPhone and on a full-screen iPad its players never see that layout.
- **The optional age check (#236):** it ships switched off, and while off nothing changes for players.
- **Label taps only Chrome's engine needed:** #228 and #234. The iPhone's engine takes a path they leave unchanged.
- **Website-only fixes:** #223 and part of #237 change the "Turn your phone sideways" tip, which the app never shows; #298 keeps that tip off level 12's ledger on an upright phone.
- **Slips this update made and mended itself:** "hee hee!" under the loss card and the hint on Chef Pom's face (#254); level 12's ledger title read in two VoiceOver stops after #277 (#297; 1.0 read it in one); the grown moonset banner over the back row of levels 17 and 26 at the largest text on 667- and 852-wide iPhones (#300; 1.0's banner didn't grow); level 1's grown "GRRR!" under the first-play guide's Skip button and the move counter (#301; 1.0's bubbles didn't grow).
- **Already in the launch version:** #311 (a win kept at the winning move, a start that waits at most a second for the app's copy), #312 (stars kept on a full device), #314 (the app reloads a page that died before its first load), #316 (cut-off touches in levels 15 and 18), #343 (iOS 16 and 17: a tap on a figure no longer toggles a name label beside it), #378 (an unfinished game in levels 6, 7, 9, 11, 12, 16 and 25 comes back whole) and #380 (levels 31 and 32: a quick second tap on a piece that an earlier tap took away no longer wastes a move, makes a pumpkin vanish or takes acorns nobody picked) went into the launch branch, so 1.0 players have them; #313, #318, #346, #379 and #381 bring them into this branch, and #344 is #343's twin here. The old progress line's win and slow-start parts were cut for this reason.
- **The update's own tap guard, mended before any player had it:** #345 closes two limits that a separate check found in this branch's rewritten guard for iOS 16 and 17 (a long-pressed name label, Undo's icon); its order probes compare against this branch's earlier guard, not 1.0's. #323 and #325 mend #320 for older iPhones.
- **A finger lifting over a button it wasn't on (#320):** the case seen needs a window that shrinks mid-touch (an iPad's resizing windows, at 1376 by 1032 shrunk to 956 by 440 in Chromium); the app runs full screen, and the other case it names (a card opening under a held finger) was not shown in the app on iPhone.
- **Sound that can't be made (#319):** with every sound call forced to fail in a test browser, taps and a win card were lost; now a failing sound is just not heard, and the win is saved before the fanfare. Such a failure wasn't seen on an iPhone, so no line promises it.
- **Reflections drawn once per level (#361) and the first script (#368):** #361 stops the scene's reflections being drawn again at every move (about 0.9 s a move on the test machines, which draw in software; not measured on a phone). It also put the whole 3D library into the first script, and #368 put it back, to about the launch version's size (493,664 bytes against 477,511). Next to 1.0 neither is something a player is shown to notice.
- **Damaged saved data (#327) and leftovers (#329):** #327 opens the game when saved data is damaged in ways the game's own writes can't make. #329: level 19's waiting mark on a stone tapped as the level fades out after Back, keys Z, Y, R and H acting on a leaving level, and text star counts kept by the start's merge.
- **Slips this update made and mended:** the firefly jars' "Full jar" cheer under the top bar and off the screen at the largest text on the small iPhone (#310; 1.0's cheer has a fixed size, it grew only with #277); level 9's lantern note over HD, Sound and Rules after #277 (#322 mends it, and the line keeps its 1.0-to-1.1 claim).
- **Dropped for length on 18 December:** "Restart in levels 18 and 27 puts back a view you turned before your first move" (#221) and "Each hint names its move in the words of that move's button in the moves list" (#267). Both still hold; add them back if room frees up.
- **Too small for the list:** level 1's "GRRR!" touching the move counter on 3 of its 28 frames at the standard size on the smallest iPhone (#308); level 7's win hearts (#222); level 11's labels fading as they pass (#246); level 9's dimmed Cross showing "Pick 1 or 2 travellers", as level 5's does (#271); level 6's state line saying "barge"; the level map's cards reading each level's pitch to VoiceOver (#266).

## Not in yet

Every pull request merged into `claude/first-update` up to #368 (`bc75f5f`) is accounted for above. None was open into it when this was written. Add a line for any later fix only once it merges.

## Before pasting

- If any fix is taken out of the update, cut its words from its line.
- If the update's own look on a real device finds a line untrue, cut it.
- If anything merges into `claude/first-update` after `bc75f5f`, this text needs one more look.
