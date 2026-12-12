# What's New for the first update

The text for the App Store's "What's New in This Version" field when the first update (the first version after 1.0)
is sent. It covers every pull request merged into `claude/first-update` up to #274, at head `5cfd2c2`
(12 December 2026). Nothing has been sent to the store. The app's name is left out, since it isn't chosen yet.

## The text (2,800 characters)

Apple's limit is 4,000. Counted by a program, with each bullet sign as one character.

```
Thanks for playing! This update polishes taps, sounds and saving, gives words, labels and hints more room, and makes the game easier to play with VoiceOver and for colour-blind players.

TAPS AND SOUNDS
• Taps land where you mean them: name labels in level 5, hats in level 7, the raft in level 11, and stones in levels 19 and 28.
• On iOS older than 18.2, a quick run of taps no longer slips in an extra move.
• Undo and Restart hush the sounds of the move they take back, and each win's fanfare plays just once.
• Level 8: Undo and Restart end a gag at once. With Reduce Motion on, gags stay still and never hold up your next tap.
• Restart in levels 18 and 27 puts back a view you turned before your first move.

YOUR PROGRESS
• A win is kept the moment you make the winning move, even if the app closes right after. If it closes on a loss, you come back one Undo before it. If saved progress is slow to read, the map still opens.

EASIER TO SEE
• Name tags keep apart while the explorers walk in level 5, and so do level 9's time badges on smaller iPhones.
• Level 11's name labels keep off Mom's parasol and the raft, and come back in their place after each crossing.
• Speech bubbles stay apart and on screen in levels 5, 14, 18 and 27.
• Levels 17 and 26: the unlit moon-flower bud is pale, glowing and outlined, so it's easy to spot.
• Level 34: every burrow number is easy to read.
• Hints keep out of the way: the note finds room beside the pieces where it can, in levels 22 and 29 at every text size, and in every level at larger text sizes.
• At the largest text, level 9's lantern note keeps clear of Undo.
• At larger text sizes, the hint's close button and level 11's Cast off button grow with the words.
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

## Each line, and the pull requests behind it

Every pull request named here is merged into `claude/first-update`. Their checks ran in a test browser or Apple's
simulator, not on a real iPhone or iPad, and spoken words were read from the browser's accessibility tree, not
heard under real VoiceOver (each pull request says what it ran).

| Line | Pull requests | What changed for a player |
| --- | --- | --- |
| Taps land where you mean them | #215, #216, #217, #220 | Level 5's name labels answer again after a crossing; level 7's hats pick the gent mid-sway; level 11's paddle wheel and seated riders take taps; in levels 19 and 28 a stone tapped during a slide shows it is waiting, and a double tap no longer slides it back |
| iOS older than 18.2, no extra move | #227 | A touch's late click could count as a second tap; now it is matched to its own touch |
| Undo and Restart hush sounds; fanfare once | #224, #240, #222 | A loss sound stops on Undo or Restart in every level; levels 17 and 26 no longer ping after undoing the first turn; the win fanfare plays once |
| Level 8 gags | #230, #225 | Undo or Restart during a gag ends it; with Reduce Motion on nothing of a gag flies, and a tap right after it is taken |
| Restart in levels 18 and 27 | #221 | Restart puts back only a view turned before the first move |
| Your progress | #226, #235, #218 (also #232, #233) | A win is saved at the winning move; a closed app on a loss reopens one Undo before it; the start waits at most a second for slow saved progress |
| Level 5 tags; level 9 badges on smaller iPhones | #253, #255 | Tags and badges were measured a frame late and could be drawn over each other; now none overlap. Level 9 overlapped only at the smallest iPhone size, so the line says "smaller iPhones" |
| Level 11's labels: parasol, raft, back in place | #246, #258 | Labels lay over Mom's parasol and the raft (#246). After a crossing, a returning label first stood at its old place for a frame or more, so on a slow phone a quick tap could pick the wrong person; now each comes back where it stays (#258) |
| Speech bubbles apart and on screen | #245 (#254 mends its slip) | Level 5 after Restart from the dark, level 14's splash words, and "hee hee!" at the screen's edge in levels 18 and 27 |
| Moon-flower buds, levels 17 and 26 | #247, #262 | The unlit bud is pale lilac with a soft glow (#247), and now a thin dark outline and a little more glow (#262). On iPhone graphics every closed bud reads at least 3 to 1 against its pad; at iPad graphics one bud in level 26, from halfway on, stays below that against its pad, so the outline carries its edge there. The text says nothing of iPad here |
| Level 34's burrow numbers | #248 | Every number stands on a solid disc |
| Hints keep out of the way | #249, #254, #251, #257, #264 | Levels 22 and 29: the note keeps off the pieces at every size (#249, #254). At larger text: off level 34's numbers (#251), off the pond in levels 18 and 27 (#257), and, by one shared rule, off every other level's pieces and number cards where a place allows (#264; levels 3, 15, 17, 20, 21, 24, 26 and 33 were covered before). Where no place clears the board (level 21 on the smallest iPhone; level 15 on iPad) it covers the least it can, so the line says "where it can" |
| Level 9's lantern note | #219 | At the largest text it sits clear of every button |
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
| For Voice Control | #274 | Every control that shows words now has a spoken name that holds those words as one unbroken run, in the same order, at its start, bar the two exceptions below, so the name holds what a player sees (for example level 5's dimmed button "Pick 1 or 2 explorers first, then cross", level 7's "Fly over, Mr Coral + Mrs Coral", About's "Levels, back to the map"); a test checks it on every screen of every level. Two exceptions, listed in the fix: short units are said in full ("Cross ➜ 10 min" is spoken "Cross, 10 minutes"; "L" as "litres"), and the compact level cards on the sideways phone map show "7" but are spoken "Level 7: Three Jealous Couples, …", so VoiceOver doesn't read a bare number. So the line says the names hold the shown words in the same order, not that they start with them or match exactly. Checked in a test browser's accessibility tree, not under real Voice Control, and Apple doesn't document how Voice Control matches names, so the line says only what changed |

## Left out on purpose

- **Tests, docs and build changes no player sees:** #229, #231, #241, #244, #250, #256, #270 (a test that 1.0's saves load in this update: nothing was lost, so no fix), #272, #273 (the App Store accessibility answers), #275, #276, #278, the test fix in #219, and the notes added straight to the branch.
- **The optional age check (#236):** it ships switched off, and while off nothing changes for players.
- **Label taps only Chrome's engine needed:** #228 and #234. The iPhone's engine takes a path they leave unchanged.
- **Website-only fixes:** #223 and part of #237 change the "Turn your phone sideways" tip, which the app never shows.
- **Slips this update made and mended itself:** "hee hee!" under the loss card and the hint on Chef Pom's face (#254).
- **Too small for the list:** level 7's win hearts (#222); level 11's labels fading as they pass (#246); level 9's dimmed Cross showing "Pick 1 or 2 travellers", as level 5's does (#271); level 6's state line saying "barge"; the level map's cards reading each level's pitch to VoiceOver (#266).

## Not in yet

Open pull requests into `claude/first-update`, not merged at `5cfd2c2`, and not in the text: #277 (the words over the 3D
scenes grow with the text size). Other fixes are still being made (hint notes on iPad, level 26's buds on iPad). Add a
line for each only once it merges.

## Before pasting

- If any fix is taken out of the update, cut its words from its line.
- If the update's own look on a real device finds a line untrue, cut it.
- If anything merges into `claude/first-update` after `5cfd2c2`, this text needs one more look.
