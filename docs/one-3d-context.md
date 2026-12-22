# One 3D context for a sitting

The play screen draws every level in the same `<canvas>` and the same WebGL context. They are made when the
first level opens and kept until the page goes.

## Why

WebKit keeps memory for every 3D context a page has opened, also after the page has let it go. In the iPhone
app its graphics process grew by about 21 MB with each level a player opened, from 60 MB to 400 MB at the
sixteenth, and the page's own process by about 8 MB a level. The game had freed all of its own 3D objects by
then: what stayed belonged to the contexts themselves. A page that opens one context has no second one for
WebKit to keep.

## How it is built

- `apps/web/src/components/sceneStage.ts` holds the **stage**: the one canvas and the one
  `THREE.WebGLRenderer`. `takeStage()` hands out the same stage every time. Nothing else in the game makes a
  renderer or asks a canvas for a 3D context, and no screen or level uses `<Canvas>` from
  `@react-three/fiber`: a unit test reads the source and fails if one does.
- `apps/web/src/components/SceneCanvas.tsx` stands where `<Canvas>` stood in the play screen. Each level still
  gets a root of its own from the 3D layer (its own scene, camera, clock and pointer events), made when it
  opens and taken down when it closes. Only the renderer under them is shared. The canvas is put into the play
  screen while a level is open; on the map and the other screens it is out of the page and nothing is drawn.
- The 3D layer ends a root by telling its renderer to lose its context. On the stage's renderer that call
  does nothing.
- A level that opens while the one before is still being taken down ("Next level", the next Endless Jugs
  riddle) waits for that, a few milliseconds, so two scenes never draw with one renderer.
- One play screen at a time has the stage: the one that took it, until it hands it back as it closes. Today two
  play screens are never up together, since `App.tsx` lets the old screen leave before the next one comes
  (`AnimatePresence mode="wait"` around the levels, Endless Jugs and the About screen; a unit test pins it).
  Only the map fades on a layer of its own, under them, so that a level opened from it is built while it
  fades: the map holds no scene. Should that change (a cross-fade between levels), a
  second screen that asks for the stage while another has it is refused: in development with an error and the
  "can't be shown" card, in a build for players with a warning, and it waits until the first screen hands the
  stage back, so the new level is drawn a moment later.

## What a level must free

With a context of its own, whatever a level left behind went with the context. Now it would stay, level after
level. `ReleaseOnLeave.tsx` frees it when the level closes: every geometry, material and texture in the
level's scene, and everything else the renderer came to hold graphics memory for while the level was open,
whether or not the scene still holds it (`noteUploads` catches the moment three.js starts to hold something).
A level's scene needs to do nothing for this.

One thing a level can still leave behind: the old buffer of a geometry's attribute that was **replaced** more
than once after it was drawn (`geometry.setAttribute('position', new ...)` on a live geometry, or a
`<bufferAttribute>` given a new array at each drawing). three.js frees the buffers a geometry has when it is
disposed, not the ones it had; `freeDetachedAttributes` adds those it had when it was first drawn, and no others.
Change the numbers in the attribute you have and set `needsUpdate`, or make a new geometry and dispose of the
old one.

Five more things stayed that disposing does not reach, and each is now freed:

| What stayed | Why | Where it is freed |
| --- | --- | --- |
| The blurred copy of the world's reflections: 1 texture of about 4 MB, 36 frame buffers | three.js (0.187) does not free the copy when the picture it was made from was drawn, not loaded | `sceneStage.ts`, `freeWith` |
| 2 shaders for each program that was compiled ahead and never drawn with | three.js lets a program's shaders go at its first use | `ReleaseOnLeave.tsx`, `settlePrograms` |
| 1 buffer for each time a `Sparkles` was drawn again by React, and for each change of its size or speed, while the level was open | drei makes a new list of numbers for a new value, and for a colour at each drawing; the buffer of the old list is the kind three.js does not free (see above) | `packages/fx/src/Sparkles.tsx`, `steadyLists` |
| 6 buffers for each `Sparkles` (or drei `Stars`) that left the scene while its level was open: built anew at each SD/HD press on the many levels whose sparkles have more dots in HD, or put away, as level 3's win sparkles can be when they flash on for one frame before the winning pour | the 3D layer takes a `<bufferGeometry>`'s `<bufferAttribute>`s off it before it disposes it, so three.js finds nothing on it to free | `ReleaseOnLeave.tsx`, `freeDetachedAttributes` |
| 2 shaders at the first SD/HD press on such a level: the SD sparkles' program, compiled ahead and let go before it was drawn with | the program went while the level was open, so `settlePrograms` never saw it | `ReleaseOnLeave.tsx`, `settleBeforeRelease` |

After every level the kept context holds the same few objects, all the renderer's own: 4 textures and 3 frame
buffers, well under 1 MB, and no buffer, program, shader or vertex array. `docs/memory-check.md` says how to
check all levels for that.

## When the context is lost

- Lost while a level is open and handed back within 2.5 seconds: three.js sets itself up again in the same
  context, as before. The world's soft reflections, drawn once as the level opens, are lost with the context:
  `WorldStage.tsx` makes and draws them again once for each return, and lets the old ones go
  (`e2e/tests/reflections-after-lost-context.spec.ts`).
- Lost and not handed back: the card "This level can't be shown" comes (`SceneGuard.tsx`). "Try again"
  builds the scene again; `takeStage()` sees that the kept context is lost, lets the stage go and makes one
  new one, which is then kept like the first.
- Lost while a level's scene is being made (on an iPhone when WebKit's graphics process does not answer for 15
  seconds, as on a swamped test Mac): WebKit hands back nothing for a new shader or buffer, and three.js throws.
  While the context is lost the stage's renderer draws and sets up nothing (`holdWhileLost()` in
  `sceneStage.ts`), the level compiles its scene again once the context is handed back (`FirstFrames` in
  `PlayScreen.tsx`), and a scene that threw while the context was lost is built again when it comes back, with
  the card only if that takes longer than 2.5 seconds (`SceneGuard.tsx`). If the graphics process goes away
  just as the stage's context is made (the simulator's did, as the music started), three.js cannot set itself
  up in it and lets the canvas go: the stage asks for that context back itself, and once it is back gives it up
  and builds the scene on a new canvas (`waitForBirth()` in `sceneStage.ts`).
- Lost while no level is open (an iPhone may take it from an app in the background): the next level draws in
  it if it was handed back, and gets one new one if not.
- The device gives no context at all: nothing is kept, and each "Try again" asks afresh.
- "Try again" on a scene that was only slow, or that threw while it was made, keeps the context.

## For tests

With `?debug` the page has `window.__stage`: `gl`, the stage's renderer, and `made()`, how many stages the
page has built. `e2e/tests/one-3d-context.spec.ts` counts the contexts from outside and fails if a sitting
makes a second one.

## Not passed on to a level's scene

`<Canvas>` hands the React context of the page on to the scene inside it. `SceneCanvas` does not: no level
reads one. A level that needs something from the page gets it as a prop, or from a store.
