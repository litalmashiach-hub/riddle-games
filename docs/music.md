# Background music

The game's music is made in code, like its sound effects: no audio file, sample or outside code, and no
network request. It lives in `packages/fx/src/music/` and is plugged into the page by `packages/fx/src/music.ts`.

| File | What it holds |
| --- | --- |
| `music/pieces.ts` | The seven pieces as data: the level map's, and one per world. Tempo, mode, two chord progressions, the voices' sounds and levels. |
| `music/compose.ts` | Turns a piece into notes, one bar at a time, the same notes for the same bar every time. |
| `music/engine.ts` | Plays those notes on a Web Audio context: pad, low note, bell-like melody with an echo; fades and dips. |
| `music/player.ts` | Decides when the music plays, and keeps its notes planned twelve seconds ahead, looking twice a second. |
| `music.ts` | Wires the player to the page: the first touch, the Sound and Music switches, the page hidden or shown, notes cut by `soundLife.ts`, the sound engine stopping or running again. |

## The pieces

| Scene | Piece | Mode | Tempo |
| --- | --- | --- | --- |
| Level map, About & settings | Harbour Lanterns | C major, with sevenths | 66, in four |
| Meadow River | Reed Boat | G major | 72, in three |
| Ancient Temple | Sandstone Steps | D Dorian | 56, in four |
| Sky Islands | Cloud Ferry | F Lydian, with sevenths | 62, in four |
| Clockwork Citadel | Lamplit Halls | A minor | 54, in four |
| Firefly Lagoon | Tide Pools | E-flat Mixolydian, with sevenths | 60, in four |
| Harvest Hollow | Ember Lanterns | E Dorian, with sevenths | 63, in four |

Each is a cycle of 32 bars in four blocks: a two-bar motif and its answer, free phrases over a second
progression, the motif varied, and a quiet "breath" of pad and low notes. Each cycle varies the motif and draws
new phrases from a seeded random number generator, so no two cycles are the same, and since notes are made bar
by bar there is no loop point and no seam. The pad sits at about 300 to 700 Hz, where a phone's own speaker
plays well; the melody an octave or two above it.

## How it behaves

- **Starts only after the first touch or key**, on the game's one AudioContext (`gameAudio()` in `sfx.ts`),
  which the effects and every level's own sounds use too, so the touch that lets the effects sound on an
  iPhone lets the music sound too, and the ring/silent switch treats them all alike. It fades in over three
  seconds.
- **Sound off** in any of the game's sound buttons silences everything, music included. **Music off** in About &
  settings silences the music only. The Music choice is saved in the settings entry beside quality and sound.
- **Nothing runs while it is off**: with Sound or Music off, before the first touch, or with the page hidden, no
  timer runs and no note is made.
- **Hidden page** (the app in the background, another tab): the music stops and its timer with it. Shown again,
  it waits for `soundLife.ts` to say sounds are heard (two drawn frames and 300 ms, or a touch), then fades in
  from the start of the next eight-bar block of the piece. An AudioContext that is interrupted while the page
  is shown (a call) gets no notes until it runs again.
- **An interruption, however short**: `soundLife.ts` cuts every planned note as the engine says "interrupted",
  and tells the player in that moment (`onSoundCut`, to `MusicPlayer.soundCut`), which gives the run up.
  `music.ts` also passes on each change of the engine's state (`MusicPlayer.look`), so a new run begins as soon
  as the engine runs again, and not at the timer's next turn. Without the first, an interruption that began
  and ended between two timer turns left the player believing in its twelve planned seconds, and silent for
  as long.
- **A level of another world** cross-fades to that world's piece; a level of the same world keeps the music
  going. Back on the map, the map's piece comes back. A run's volume is zero from the moment it is made, not
  only from the time it is to begin: a piece given up before it began (out of a level to the map and into
  another world's level within the cross-fade) is never heard. A stop fades from the volume of that moment,
  worked out from the run's own fade-in (`MusicEngine.stop`), not read back from the browser.
- **While a level loads**, the music plays on. The timer that plans the notes runs on the page's main thread,
  which is busy for seconds while a level's scene is built, so the notes are planned twelve seconds ahead on the
  sound clock (`AHEAD_S` in `player.ts`), which the browser runs on a thread of its own. When a level of another
  world opens, the new piece's first twelve seconds are planned in that same moment, not at the timer's next
  turn. Planned notes are cut with the sounding ones, within the fade, when the music stops for any of the
  reasons above: `MusicEngine.stop` stops every note of the run, and `soundLife.ts` cuts every started note of
  a hidden page or an interrupted engine. A busy spell longer than the plan leaves a hole; the engine counts
  these (`ranDry`) and goes on from now. A piece that stops is picked up after the bar that was sounding
  (`position.heard`), not after the bars that were only planned.
- **Under the effects**: every sound of the game's, a level's own sounds too, dips the music by about
  6 dB for a moment (`soundLife.ts` tells `onSoundStart` listeners); a win or loss card dips it by about 12 dB for
  2.6 seconds, under the fanfare or trombone and the level's own end scene.

## Levels

Every piece plays at about the same loudness: RMS -38 dBFS, about -35.5 LUFS, peaks near -25 dBFS, measured
offline before the gain below. The game's effects peak at -17 to -27 dBFS there. A piece's `level` in `pieces.ts`
sets it; measure again after changing a voice.

## How loud the game is

All of the game's sound leaves through one gain in `packages/fx/src/loudness.ts`: 10 dB for the music, the effects
and the levels' own sounds alike, so their balance is the written one. The engine's `destination` is that gain, so a
level that connects its sound there needs to do nothing. The figures above and in the code are the written ones; add
10 for what reaches the speakers.

- **What it gives.** A level played through comes to about -25 LUFS, the music alone to -25.5, and the win
  fanfare to -15 in its loudest 0.4 seconds.
- **Why not louder.** Sony asks for -18 LUFS of portable games and -24 of those played at home, both give or take
  2. This is a calm game with silences, also played on headphones, so it sits at the home figure. At -18 a limiter
  would have to press on the fanfare and on most knocks and splashes, and the balance would go.
- **The limiter.** Many copies of one sound in the same instant add up: level 19's fifteen tiles click together
  after a Restart, level 12's coins land together after a weighing. Behind the gain, a limiter holds those about
  1 to 2 dB under full scale. It is a browser's own compressor, set so that nothing under -8 dBFS is touched, and it
  delays all sound by 6 thousandths of a second. Of the game's single sounds only level 12's clank of metal is
  heard less for it, by 1.5 dB. The first sound after the game opens, a tap's click, comes out as quiet
  as written, while the limiter starts.
- **No limiter.** Where a browser lacks the limiter or refuses it, the game plays at its written level, 10 dB softer.
  The gain is left out too, because the pile-ups above would clip. Every level still opens and sounds.
- **A new sound.** The limiter holds peaks, not loudness. Keep a sound's loudest 0.4 seconds no higher than about
  -23.5 LUFS as written, where the loudest ones are now (level 12's door, level 18's log splash). The win fanfare is
  at -25.
- **A sudden sound.** Noise that starts at full strength startles, so keep it a few decibels under the fanfare, most of
  all in a loss, which shouldn't be louder than a win. Against the fanfare (loudest 0.4 seconds): the toad's sneeze in
  levels 17 and 26 is at -3 dB, its sniffs at -6, level 12's steam at -2.5 and the pond splash of levels 15 and 24 at
  -2. Measure noise above all, since the numbers in the code mislead: at a gain of 0.35 behind a high-pass, the sneeze
  was 13 dB above the fanfare.

## Tests

- `packages/fx/src/music/music.test.ts`: the pieces (in mode, in range, a chord every two bars, sparse
  melody, no cycle repeated in twenty minutes), the engine (each bar once, no gap, fades, cuts, dips) and the
  player (first touch, both switches, hidden page, interrupted context, scenes; ten seconds with no timer turn
  and no hole; planned notes cut by both switches, a call and a change of world; a piece given up before it
  began stays at zero volume; an interruption between two timer turns ends the run at once and the next
  begins when the engine runs), on a stand-in context (`music/fakeAudio.ts`).
- `packages/fx/src/loudness.test.ts`: the gain and its limiter stand between the game's one engine and its
  speakers, once, and the music and every level get them; a limiter that is missing or throws leaves one engine that
  still plays. `e2e/tests/loudness.spec.ts`: at the real output of a
  browser, the map's music is 10 dB above its written level, and level 19's tiles, put back all at once, don't clip.
- `packages/fx/src/settings.test.ts`: the Music setting is saved, read back, and on for an older entry.
- `e2e/tests/music.spec.ts`, in the built website at both sideways iPhone sizes: no music before the first
  tap; the map's piece, then the world's; Sound off and Music off silence it (no note, no timer), Music off is
  remembered after a reload; a hidden page stops it and a shown one brings it back. Two more open a level on
  a page slowed four times and held busy for six seconds, once within a world and once from the map, and
  measure the music's level on the sound thread twenty times a second: it must not thin out, bar the
  cross-fade's own short dip between two pieces. With the same meter: the map's piece, given up before it
  began, is never heard (a meter of its own on that run); and after an interruption of 0 or 150 ms between two
  timer turns the music is back above -60 dBFS within two seconds. The tests that listen to
  the effects one by one (`undo-loss-sounds`, `undo-during-hops`, `back-from-background`) turn the music off
  first, so its notes are not counted with them.

What a browser cannot show: how it sounds on a real iPhone's speaker, and the ring/silent switch.
