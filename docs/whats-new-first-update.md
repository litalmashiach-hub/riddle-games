# What's New for the first update

The text for the App Store's "What's New in This Version" field when the first update (the first version after 1.0)
is sent. It covers every pull request merged into `claude/first-update` up to #305, at head `e3f53bf`
(13 December 2026). Nothing has been sent to the store. The app's name is left out, since it isn't chosen yet.

## The text (3,461 characters)

Apple's limit is 4,000. Counted by a program, with each bullet sign as one character.

```
Thanks for playing! This update polishes taps, sounds and saving, gives words, labels and hints more room, and makes the game easier to play with larger text and Bold Text, with VoiceOver and for colour-blind players.

TAPS AND SOUNDS
• Taps land where you mean them: name labels in level 5, hats in level 7, the raft in level 11, and stones in levels 19 and 28.
• On iOS older than 18.2, a quick run of taps no longer slips in an extra move.
• Undo and Restart hush the sounds of the move they take back, and each win's fanfare plays just once.
• When a call, Siri or an alarm ends with the game on screen, the music comes back by itself, with no tap needed.
• Level 8: Undo and Restart end a gag at once. With Reduce Motion on, gags stay still and never hold up your next tap.
• Restart in levels 18 and 27 puts back a view you turned before your first move.

YOUR PROGRESS
• A win is kept the moment you make the winning move, even if the app closes right after. If it closes on a loss, you come back one Undo before it. If saved progress is slow to read, the map still opens.

EASIER TO SEE
• Name tags keep apart while the explorers walk in level 5, and so do level 9's time badges on smaller iPhones.
• Level 11's name labels keep off Mom's parasol and the raft, and come back in their place after each crossing.
• Speech bubbles stay apart and on screen in levels 5, 14, 18 and 27.
• Levels 17 and 26: the unlit moon-flower bud is pale, glowing and outlined, so it's easy to spot.
• Levels 15, 17, 24, 26 and 34: every board number is easy to read.
• Hints keep out of the way: the note finds room beside the pieces where it can, in levels 22 and 29 at every text size, and in every level at larger text sizes, on iPhone and iPad. In level 33 it keeps off the owls and Nutkin too.
• At the largest text, level 9's lantern note keeps clear of Undo.
• At larger text sizes, the words over the 3D scenes grow with the rest: name tags, buttons like Row across and Cast off, jug amounts, clocks and level 12's ledger. They keep clear of each other and of the game's buttons, and the hint's close button grows too.
• Level 12: at larger text sizes, the Clues button keeps clear of Hint.
• With Bold Text on, most of the game's words get bolder too, as iOS's own words do.
• Clearer words in levels 11, 20 and 30; frog hints in levels 13 and 23 say which way each frog goes.

COLOURS
• With Smart Invert on, the scenes keep their true colours.
• The ring round a piece you picked is dashed, so it never looks like Hint's gold ring.
• Not by colour alone: level 11's Cast off button says when a crew can't go, the frogs in levels 13 and 23 are named by their flowers and crowns, and level 10's hints name each cog by its number.
• Levels 17 and 26: a path that would wake the toad shows little crosses, not dots of another colour.

VOICEOVER AND VOICE CONTROL
• VoiceOver keeps your place when you close a hint or skip level 1's guide, and back on the map it lands on the level you just left.
• Each hint names its move in the words of that move's button in the moves list.
• Clearer spoken words: litres said in full, level 9's lantern clock, level 11's Cast off button saying which son or daughter is aboard, and no emoji read out by name.
• Level 12's empty ledger rows and Shelly's patience in levels 19 and 28 are read in one go, not in pieces.
• For Voice Control: buttons' spoken names now hold the words shown on them, in the same order.

Happy puzzling!
```

## The iPad group: still open

Two merged fixes help only an iPad that runs the game in a window that truly resizes. The text above leaves them out.
If the update is built with Xcode 27 (#243, not merged) and they are seen working there, add this just above
"Happy puzzling!" (+233 characters):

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

## Each line, and the pull requests behind it

Every pull request named here is merged into `claude/first-update`. Their checks ran in a test browser or Apple's
simulator, not on a real iPhone or iPad, and spoken words were read from the browser's accessibility tree, not
heard under real VoiceOver (each pull request says what it ran).

| Line | Pull requests | What changed for a player |
| --- | --- | --- |
| Taps land where you mean them | #215, #216, #217, #220 | Level 5's name labels answer again after a crossing; level 7's hats pick the gent mid-sway; level 11's paddle wheel and seated riders take taps; in levels 19 and 28 a stone tapped during a slide shows it is waiting, and a double tap no longer slides it back |
| iOS older than 18.2, no extra move | #227 | A touch's late click could count as a second tap; now it is matched to its own touch |
| Undo and Restart hush sounds; fanfare once | #224, #240, #222 | A loss sound stops on Undo or Restart in every level; levels 17 and 26 no longer ping after undoing the first turn; the win fanfare plays once |
| Music back after a call | #295 | On an iPhone a call, Siri or an alarm stops the game's sound. If it ended while the game stayed on screen, the iPhone's web engine could leave the game's sound engine paused, and the music stayed off until the next touch (1.0's code does the same). Now the game asks it to resume at once; the Sound and Music switches still decide what plays. Checked in a test browser with a stand-in for that engine (8 of 8 cases pass; the paused case failed on 1.0's code), not on an iPhone or in the simulator: what iOS does rests on WebKit's code and tests as read |
| Level 8 gags | #230, #225 | Undo or Restart during a gag ends it; with Reduce Motion on nothing of a gag flies, and a tap right after it is taken |
| Restart in levels 18 and 27 | #221 | Restart puts back only a view turned before the first move |
| Your progress | #226, #235, #218 (also #232, #233) | A win is saved at the winning move; a closed app on a loss reopens one Undo before it; the start waits at most a second for slow saved progress |
| Level 5 tags; level 9 badges on smaller iPhones | #253, #255 | Tags and badges were measured a frame late and could be drawn over each other; now none overlap. Level 9 overlapped only at the smallest iPhone size, so the line says "smaller iPhones" |
| Level 11's labels: parasol, raft, back in place | #246, #258 | Labels lay over Mom's parasol and the raft (#246). After a crossing, a returning label first stood at its old place for a frame or more, so on a slow phone a quick tap could pick the wrong person; now each comes back where it stays (#258) |
| Speech bubbles apart and on screen | #245 (#254 mends its slip) | Level 5 after Restart from the dark, level 14's splash words, and "hee hee!" at the screen's edge in levels 18 and 27 |
| Moon-flower buds, levels 17 and 26 | #247, #262, #281 | The unlit bud is pale lilac with a soft glow (#247), then a thin dark outline and a little more glow (#262). #281 deepens the green of the pads under the flowers and keeps a lit flower's light on its own pad, so on iPad at full graphics level 26's weakest bud went from about 1.7 to 1.8 to 1 against its pad to about 3.3 to 3.5 to 1, and on iPhone to about 3.6 to 3.75 to 1 (Apple's bar for such a mark is 3 to 1). Measured in a test browser without a graphics card, not on a device. So the line now holds on iPhone and iPad, and still names neither |
| Board numbers, levels 15, 17, 24, 26 and 34 | #248, #281 | Level 34's numbers stand on a solid disc (#248). #281 puts every row and column number of levels 15, 17, 24 and 26 on a solid disc too, and lifts levels 15 and 24's row numbers, where a snowbank hid the foot of row 2's disc (2.4 to 1 on iPhone, now at least 11 to 1). On iPad at full graphics level 26's numbers went from 1.7–2.6 to at least 7 to 1 |
| Hints keep out of the way | #249, #254, #251, #257, #264 | Levels 22 and 29: the note keeps off the pieces at every size (#249, #254). At larger text: off level 34's numbers (#251), off the pond in levels 18 and 27 (#257), and, by one shared rule, off every other level's pieces and number cards where a place allows (#264; levels 3, 15, 17, 20, 21, 24, 26 and 33 were covered before). On iPad at the largest text this used to be measured but not kept: #283 makes the shared rule hold on iPad too (level 15 and 24's arrows and otter, level 34's numbers), and holds level 29 to it. Where no place clears the board (level 21 on the smallest iPhone; the ice of levels 15 and 24 on iPad) it covers the least it can, so the line says "where it can". Level 33: at the standard size on the 852-wide iPhone the note stood over the front row's stumps and an owl, and now keeps off the stumps and the owls waiting on the branch (#284); at the largest text it covered most of Nutkin the squirrel on every iPhone, and Nutkin now stands further back, a little smaller, with the note clear of him (#285) |
| Level 9's lantern note | #219 | At the largest text it sits clear of every button |
| Scene words grow with the text | #277 | The words a level writes over its 3D scene stayed at their size while the rest grew: the go buttons ("Row across", "Sail", "Fly over"), the name tags of levels 5, 9 and 11, level 5's torch clock, level 9's lantern clock, the jug amounts of levels 3 and 8, level 12's ledger and buttons, and the readouts of levels 10, 14, 16, 17, 18 and 19. They now grow up to twice their size (comic words by half), and at the standard size nothing changes. Its test plays every level at the standard and largest size on three iPhone and two iPad sizes, and checks each word grows, no two grown words overlap, and none runs under the top bar, the undo buttons or Hint, off the screen or into the safe area. Checked in a test browser, not on a device. Painted board numbers and level 19's plaque keep their size (they are drawn on the scene), so the line names words, not every number. Two places where grown words didn't keep clear yet were mended after it merged, before any player had them (#300, #301; see "Left out") |
| Level 12's Clues keeps clear of Hint | #287, then #277 | At larger text the Hint button grows and reached up under level 12's column of buttons, so the bottom of "Clues on"'s touch area lay on Hint and a tap there could open a hint (on the 667- and 852-wide iPhones; level 12's layout and the Hint button were the same in 1.0). #287 moved Clear beside Clues; #277 then gave grown level 12 two side columns, with Clues at the head of the left one and Clear, Weigh and Name the fake on the right. That layout is what ships. #287's touch test passes on it |
| Bold Text | #303 | In Apple's simulator, Bold Text reached only the system font: no word of the game, which uses its own fonts (Nunito and Fredoka), changed. The app now marks the page while Bold Text is on, and the words of the map, cards, menus and buttons step up a weight. Fredoka's bold words are already at its heaviest and keep it, and words a 3D scene draws with a weight of its own keep it (most are already bold), so the line says "most". Checked in a test browser (weights off and on; the map, every About page and every level's rules card still fit, with "Let's go!" in view, at the standard and largest text on three iPhone sizes) by a unit test of the app's page script, and in Apple's simulator at iPhone SE and iPhone 17 Pro Max sizes, 11 screens each (with Bold Text on, the app marks the page on every screen and the words weigh 700, 700 and 800 at the standard and largest text; Apple's accessibility audit found no clipped text). Not seen on a real iPhone, and a change of the setting while the game is open can't be played from a script |
| Close button and Cast off grow | #238, #263 | The hint's ✕ grows with Larger Text (#238). Level 11's "Cast off" words grow up to twice their size and the button grows down into the canal, off the raft (#263) |
| Clearer words; frog hints | #237 | Level 30's rules card and place name, level 20's move count, level 11's loss card; frog hints in 13 and 23 say "leaps right" or "hops left" |
| Smart Invert | #259 | iOS's Smart Invert turned every level's 3D scene into a negative; now the scene keeps its true colours and the rest follows the setting |
| Picked ring dashed | #260 | The green "picked" ring looked like Hint's gold ring to red-green colour-blind players; rings that are not Hint's are now dashed. Hint's own ring is unchanged |
| Not by colour alone | #261 | Level 11's pink Cast off button now also says "✕ can't go"; frogs in levels 13 and 23 are named by their flowers and crowns on the rules card and in hints |
| ... level 10's hints by number | #267 | Level 10's hints and move buttons name cogs by number ("Move cog 1 to the second pillar"), not by colour |
| Crosses for the toad's path | #265 | In levels 17 and 26 the look-ahead path that wakes the toad was pink against lilac; it is now small dark-edged crosses against round dots, and the rules card's tip says so |
| VoiceOver keeps your place | #268, #269 | After a hint's Close the focus goes to Hint; after Back to levels it goes to the card of the level just left (also Endless Jugs and About); after Skip on level 1's guide it goes to Rules |
| Each hint names its button | #267 | In 20 levels the hint's words matched no button of the moves list; now every hint names exactly one button, in that button's words |
| Clearer spoken words | #266, #271, #263, #274 | Litres in full (the rules cards of levels 3, 8 and Endless Jugs also show "litre"); level 9's lantern clock read as a time; emoji no longer read by name. Level 11's Cast off used to say "Cast off, Son and Guard" whichever son rode; it now says its shown words and, where only one of two sons or daughters is aboard, which one: "Cast off, Son + Guard (the first son)"; two daughters stay "Daughter + Daughter" |
| Empty ledger rows and Shelly's patience in one go | #294 | Found by Apple's accessibility audit in the simulator. Level 12's empty ledger rows were read "Weighing", then "1", and the patience meter of levels 19 and 28 "Shelly's patience:", then "60" (1.0's code splits them the same way). Each is now one stop with the whole words (a row that holds a weighing is still its coin numbers and sign, read one by one, so the line says "empty"), and the plaque's lone "Shelly" or "Family" is no longer read. Nothing changes on screen. Checked in a test browser's accessibility tree, not heard under VoiceOver on a device |
| For Voice Control | #274 | Every control that shows words now has a spoken name that holds those words as one unbroken run, in the same order, at its start, bar the two exceptions below, so the name holds what a player sees (for example level 5's dimmed button "Pick 1 or 2 explorers first, then cross", level 7's "Fly over, Mr Coral + Mrs Coral", About's "Levels, back to the map"); a test checks it on every screen of every level. Two exceptions, listed in the fix: short units are said in full ("Cross ➜ 10 min" is spoken "Cross, 10 minutes"; "L" as "litres"), and the compact level cards on the sideways phone map show "7" but are spoken "Level 7: Three Jealous Couples, …", so VoiceOver doesn't read a bare number. So the line says the names hold the shown words in the same order, not that they start with them or match exactly. Checked in a test browser's accessibility tree, not under real Voice Control, and Apple doesn't document how Voice Control matches names, so the line says only what changed |

## Left out on purpose

- **Tests, docs and build changes no player sees:** #229, #231, #241, #244, #250, #256, #270 (a test that 1.0's saves load in this update: nothing was lost, so no fix), #272, #273 (the App Store accessibility answers), #275, #276, #278, #279 (this text), #280, #282, #286, #288 (when each accessibility label may be published), the test fix in #219, the tip test in #290, #291 (the tip test), #292 (this text), #293 (the scene words test waits for words to settle), #296 (level 12's tap player at larger text), #305 (the speech bubble test counts the first-play guide's words), and the notes added straight to the branch.
- **#289:** a larger keep-off box round Nutkin in level 33 and its test. The note's place and word size don't change, and nothing Nutkin does changes.
- **Level 12's reading order (#290):** #287 moved Clear on screen only, so with larger text a screen reader read Clear first while it showed third. #290 mended that, and #277's two columns keep Clear first both on screen and when read. In 1.0 the order already matched the screen, so players never had it wrong.
- **Slips #277 made and mended before it merged:** level 9 after a live text-size change, level 14's "Blub!" under a grown "SPLOOSH!", and level 12's grown Clues switch on the light wall.
- **Upright phones only:** #299 (level 12's Weigh, Heavier and Lighter whole in the narrow right column), #302 (level 12's ledger whole in the narrow left column) and #304 (level 12's status words whole there) act only where level 12's columns are under 160 points wide, which is a phone held upright at the largest text, on the website. The app is always held sideways, so on iPhone and on a full-screen iPad its players never see that layout.
- **The optional age check (#236):** it ships switched off, and while off nothing changes for players.
- **Label taps only Chrome's engine needed:** #228 and #234. The iPhone's engine takes a path they leave unchanged.
- **Website-only fixes:** #223 and part of #237 change the "Turn your phone sideways" tip, which the app never shows; #298 keeps that tip off level 12's ledger on an upright phone.
- **Slips this update made and mended itself:** "hee hee!" under the loss card and the hint on Chef Pom's face (#254); level 12's ledger title read in two VoiceOver stops after #277 (#297; 1.0 read it in one); the grown moonset banner over the back row of levels 17 and 26 at the largest text on 667- and 852-wide iPhones (#300; 1.0's banner didn't grow); level 1's grown "GRRR!" under the first-play guide's Skip button and the move counter (#301; 1.0's bubbles didn't grow).
- **Too small for the list:** level 7's win hearts (#222); level 11's labels fading as they pass (#246); level 9's dimmed Cross showing "Pick 1 or 2 travellers", as level 5's does (#271); level 6's state line saying "barge"; the level map's cards reading each level's pitch to VoiceOver (#266).

## Not in yet

#303, #304 and #305 merged by `e3f53bf`, and their lines are in. Still open into `claude/first-update` and not in the text: #307 (Increase Contrast strengthens the game's faded and see-through colours), under a separate check. Add a line for it, or any later fix, only once it merges.

## Before pasting

- If any fix is taken out of the update, cut its words from its line.
- If the update's own look on a real device finds a line untrue, cut it.
- If anything merges into `claude/first-update` after `e3f53bf`, this text needs one more look.
