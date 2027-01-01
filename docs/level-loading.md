# Loading on demand

The game is not one script. Its first script holds the level map, the About screen and what they share
(React, the page's animation library, the sound and music, the saved stars). Everything a level needs comes
in files of its own, fetched when a level is opened, or a little before:

| File of the build | What is in it | When it is fetched |
| --- | --- | --- |
| `assets/index-*.js` | The first script: map, About screen, settings, sound, music. | With the page. |
| `assets/PlayScreen-*.js`, `assets/three-*.js` | The play screen, the 3D library (three.js) and its React binding. | Once: in the map's first idle moment, or with the first level opened. |
| `assets/level-NN-name-*.js` | One level: its scene, its rules, the art it makes in code. | When the level is opened, or just before (below). |
| a few more `assets/*.js` | Pieces that several levels share (the hint ring, the river valley, the cartoon kit). | With the first level that needs them. |

Every one of these is a file of the build itself, asked for by a path beside the asking file (`./level-…js`).
So they load from the app's own bundle in the iPhone and iPad app, with no network, and from whatever folder
the website is served from. Nothing is fetched from another host, and nothing is fetched that the build does
not hold. On the website the offline service worker lists every built file, these too (`vite.config.ts`).

## Where it is done

- `apps/web/src/levels.ts` is the one list of levels. `PLAN` says what the map shows of each level (number,
  id, title, world, tagline) and `BUILT` has one `import()` per built level. An entry's `level` is not the
  level but a handle: `level.load()` fetches it (once; later calls join the first), `level.loaded()` gives it
  if it is here. An entry with a `level` is a built level, as before.
- `apps/web/src/levelPreload.ts` fetches the play screen, and fetches ahead.
- `apps/web/src/screens/LevelGate.tsx` stands before the play screen: it waits for the play screen's code and
  the level's, and shows the loading sign or the "didn't open" card meanwhile.
- `apps/web/src/silentLine.ts` notices when nothing arrives any more.
- `apps/web/vite.config.ts` names the files. Which module goes in which file is the bundler's own choice.

The map and the music go by `PLAN` alone, since the level itself may not be here yet. A test holds the two
together (`packages/engine/src/levels.test.ts`: the list says of each level what the level says of itself).

## Fetching ahead

Most levels open at once, because their code was fetched before the tap:

- On the map (and the About screen), once the screen has settled: the play screen, and then the level the
  player is up to, the first one without a star. One file at a time, each in an idle moment.
- A finger down on an open level card, or the keyboard's focus on it: that level.
- The tap itself: the load starts with the tap. The level's screen comes at once, over the map as it fades
  out, so its scene is built during the fade, not after it.
- A win: the next level, while the win is celebrated.
- A start that opens a level directly (an address that names one, or a level left unfinished): at once, before
  the first screen is drawn.

Nothing is fetched ahead while a level's scene is being built: that is when the page is busiest.

## The loading sign

If a level's code is not here when its screen opens, the screen shows the world's colours and the level's
number, as the play screen's own curtain does (one takes over from the other unseen). After 300 ms
(`LOADING_SIGN_AFTER_MS`) it also says "Opening level N", with the game's three dots and the way back to the
map. A level that arrives sooner shows no sign, and a level that is already here shows not even the colours:
the play screen is drawn directly.

- For a screen reader the sign is a status (`role="status"`), which is polite: the words are said after what
  is being said, once. The region is in the page, empty, before the words are put in it. The focus is not moved
  and nothing is closed off: it is no dialog.
- With Reduce Motion the dots stand still and the words are simply there (`index.css`).
- Then the play screen takes over, with its own "Setting the scene" sign while the 3D scene is built.

## A level that can't be fetched

It should not happen in the app, where the files are in the bundle. On the website it happens in three ways.

**The connection drops** between the map and a level that was not fetched ahead. A card says "This level
didn't open", with **Try again** and **All levels**. Never a blank screen. A failed fetch is forgotten, so the
next try is a new one.

**The connection dies unnoticed** (`apps/web/src/silentLine.ts`). A phone that changes its network can leave the page
with a connection that never answers again and never breaks. All of a level's files wait on that one connection, and
nothing fails, so there was no card: "Opening level" stood for good, though the line was long back. Chromium tests a
quiet connection only when something new is asked for, and the game asked for nothing. So while a level is on its way
the website listens:

- 15 seconds in which no file arrived: it asks its own address for something new, by HEAD. If the connection is dead,
  Chromium finds that out about 10 seconds later, and gives the waiting files up (the card) or fetches them again by
  itself.
- 45 seconds with no file and no answer: the card. If the files come after all, the level still opens by itself.
- An answer means that the line works, and the wait starts anew: on a slow line one file can take longer than 45
  seconds. After about three minutes of answers without a file the card comes all the same.
- "Try again" gives the game's page 15 seconds (`freshPage.ts`), since a browser may first have to find out about its
  connection. If the level comes after all while the page is asked for, it opens and nothing reloads.
- With the card goes one POST, which sends nothing. Safari's engine on Linux puts everything else on the dead
  connection, a reload too, and a POST on a new one, which "Try again" then uses. What Safari on an iPhone does with a
  dead connection is not known.

Time in which the page is hidden doesn't count. The app does none of this.

**The connection dies at the first dots.** The same fault, one step earlier: the first script never comes, so none of
the code above runs and the three dots stood for good. A few lines in `apps/web/index.html` see to it, on the website
only (`vite.config.ts` leaves them out of the app). While the dots stand they ask the website's address every 15
seconds, by HEAD, which fetches nothing. The page is reloaded, once the website has just answered, when

- the first script or the style has failed, which is also how Chromium ends a connection that it finds dead (by the
  files' own names: a script that a browser's add-on puts into the page is no reason);
- a minute has passed with no answer at all, and one comes after a POST (Safari's engine on Linux, as above);
- or three minutes have passed with answers and still no script. A line needs less than about 8 kbit/s to be that slow.

Without an answer nothing is reloaded, so the browser's own error page is not brought up. The fresh page brings no
other: it finds a note in the tab's history (`history.state`), which also works where the browser stores nothing.

**A level that didn't open keeps its moves.** Leaving a level ends its run and clears its saved moves, but only
a level that opened has a run. Going back from the card's **All levels**, or from the loading sign's way back,
before the level's code came, keeps a save of that level, and it comes back when the level opens later. A
different level that opens ends that run, as leaving for another level always has (`apps/web/src/App.tsx`).

**Safari's engine keeps a failure.** WebKit (every browser on iPhone, and the iPhone and iPad app) remembers a
module script that failed to load for the life of the page: asking again for the same address fails at once,
without reading the file, even once the file is there again. Chromium asks again, so its tests never showed
it; the whole-game play in Apple's iPhone simulator did (level 20's file hidden, then put back: **Try again**
and the map's card both failed until the app was closed). So a new try asks for the level's own file under a
new address: `level-…js?retry=1`, then `?retry=2`. The first try is the very address the bundler gave, so
while all goes well nothing changes. It is the same file of the build, from beside the asking file: the app's
bundle and static hosts ignore the query, and the offline worker finds it in its cache whatever the query.
This is done in the build (`apps/web/freshImports.ts`), for each level's own file and Endless Jugs'. The
play screen's file and the pieces several levels share are never asked for under a second address (two copies
of them would be two games in one page): when one of those failed, only a fresh page mends it (below).

**The website is published again while the game is open in a tab.** Every script's name carries a hash and
the first script names the others, so a new version renames all of them; and once the new version is opened
anywhere in the browser, its offline worker drops the old version's files. The open page then asks for names
that nobody holds any more, and asking again can never work. So after a load that failed, the gate reads the
game's page afresh (`freshPage.ts`): if it names another first script than the one running, the page reloads
itself, once. The address names the level, and stars, settings and a level's moves are kept by the browser,
so the player lands in the level they asked for, in the new version.

The rules, which keep it from reloading in circles or into nothing:

- A reload is only made when the game's page has just been read from where it lives. With no network there is
  no reload: the card stays, and "Try again" asks for the files again in place.
- By itself the page reloads at most once for each newer version (remembered for the tab's life).
- "Try again" is a fresh page where one can be read: one reload for one press. That also mends a browser that
  won't ask twice for a script that failed once.
- The app's build never reloads by itself: nothing is published under an open app, and its "Try again" asks
  in place, under a new address. Only when that new try fails too does the press bring a fresh page, as the
  last resort: once for the press, back on the same level (the address names it), with stars, settings and the
  level's moves kept on the device. A file that is really missing brings the card back, never a reload in
  circles.

## A level left unfinished

The save (`packages/engine/src/levelSave.ts`) names the level and its moves. On a start it is read as before;
the level's code is asked for at once; the save waits, untouched, until the code is here; then the play screen
replays the moves on the level's own rules, exactly as before.

## Adding a level

One line in `BUILT` in `levels.ts`, under the level's number (docs/adding-a-level.md). Never import a level's
package anywhere else in `apps/web/src` outside a test: a plain `import` would put that level, and the 3D
library with it, back into the first script. The same goes for `three`, `@react-three/*` and `@riddle/props`
in a file the map uses. `e2e/tests/level-loading.spec.ts` fails if the first script comes to need a level, the
play screen or the 3D library, or grows past 650 kB.

A shared package that the map imports from (`@riddle/fx`) holds 3D modules too, such as `WorldStage.tsx`. The
bundler leaves such a module out of the first script only if it can tell that the module does nothing on import. A
call at the module's top level, like `const Reflections = memo(...)`, it must assume does something, and then it
keeps the module, and the whole 3D library with it. Mark such a call `/* @__PURE__ */`. Every build checks this
(`apps/web/firstScript.ts`): one whose first script needs the 3D library, a level, the play screen or the endless
mode fails and names what got in, so the repository's checks catch it on the pull request.

## Tests

- `e2e/tests/first-dots.spec.ts`: the first script fails, never comes, or is slow; the style fails before the dots are
  there; a foreign script fails; one fresh page at most, also where nothing is stored; and the app's page holds none of it.
- `packages/engine/src/levels.test.ts`, `levelSave.test.ts`, `apps/web/src/movesList.test.ts`: load every
  level through the list, as the game does.
- `e2e/tests/level-loading.spec.ts`, in the built game at both sideways iPhone sizes: the map works with every
  other script held back, then fetches ahead; a slow level shows the sign after a moment, as a polite status,
  with the way back; a level that is here shows none; Reduce Motion; a refused file brings the card, and both
  its buttons work; the website published again under an open page (old tab, new files, new worker) brings the
  new page once and opens the level, and Endless Jugs likewise; with no network nothing reloads; a file that never
  arrives and never fails brings the card, but not while the line still answers, and never in the app; a level that
  arrives while a pressed "Try again" still asks for the page is not reloaded away; a level left
  unfinished keeps its moves through every new try, and when the player goes back to the map from its card or
  its loading sign, until another level opens; a level file that failed once, with the browser keeping the
  failure as Safari's engine does, opens once it is back, from the map (both builds) and from "Try again" in
  place (the app); the app's "Try again" that fails in place too brings one fresh page, with the moves kept,
  and that page mends a shared file that failed once; a level left unfinished comes back exactly when its code arrives late; both builds hold
  every script they name, by a path beside the asking file; and each build, served from a folder, opens a level
  from its own files and asks for nothing outside the folder.
