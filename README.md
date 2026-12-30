# Riddle Games

A 3D puzzle game: 35 classic logic riddles in six small worlds, from the wolf and the sheep to the Tower of Hanoi. [Play it in your browser](https://litalmashiach-hub.github.io/riddle-games/). It's free, with no ads and no accounts, and your progress stays on your device. An iPhone and iPad app is on its way.

![The level map, with the first six riddles](docs/images/level-map.jpg)

Built with React Three Fiber (Three.js), TypeScript and Vite. The rest of this page is for people who want to look at the code.

## Run it

```bash
pnpm install
pnpm dev        # http://localhost:5173
pnpm test       # rules and solver tests
pnpm test:e2e   # builds, then plays all levels in a phone-sized browser (docs/play-through-tests.md)
pnpm typecheck
pnpm build      # static site in apps/web/dist
```

Useful URL options:

| Option | What it does |
| --- | --- |
| `#/level/<id>` | Open a level directly, e.g. `#/level/wolf-two-sheep` |
| `#/endless` | Open Endless Jugs: two-jug riddles made in code, one after another ([docs/endless-jugs.md](docs/endless-jugs.md)) |
| `?all` | Unlock every built level |
| `?seed=7` | Fix the run of Endless Jugs, so the same riddles come every time (website only) |
| `?quality=low` / `?quality=high` | Force the graphics preset |
| `?debug` | Expose the game session as `window.__riddle` for scripted play-tests |

## Install on iPad / iPhone

Open https://litalmashiach-hub.github.io/riddle-games/ in Safari, tap Share, then **Add to Home Screen**. It opens full screen like an app and works offline after the first visit. Progress is saved on the device.

The offline service worker is generated at build time (`apps/web/vite.config.ts` + `src/pwa/`); app icon art lives in `apps/web/public/icons/icon.svg`.

The app's privacy policy and support page are published beside the game, at `privacy/` and `support/`, from the same text as the app's own pages, plus the support page's quick answers ([docs/about-screen.md](docs/about-screen.md#the-public-privacy-and-support-pages)).

## Levels

| # | World | Riddle | Status |
| --- | --- | --- | --- |
| 1 | Meadow River | Wolf and Two Sheep | Built |
| 2 | Meadow River | Wolf, Goat and Cabbage | Built |
| 3 | Meadow River | Two Jugs (3 L and 5 L) | Built |
| 4 | Ancient Temple | Tower of Hanoi, 4 discs | Built |
| 5 | Ancient Temple | Bridge and Torch | Built |
| 6 | Ancient Temple | Explorers and Guardians | Built |
| 7 | Sky Islands | Three Jealous Couples | Built |
| 8 | Sky Islands | Three Jugs (8, 5 and 3 L) | Built |
| 9 | Sky Islands | Bridge of Five | Built |
| 10 | Clockwork Citadel | Four-Pillar Tower, 6 discs | Built |
| 11 | Clockwork Citadel | Family Crossing | Built |
| 12 | Clockwork Citadel | The Twelve Coins | Built |
| 13 | Firefly Lagoon | Leapfrog Lagoon (frogs swap sides) | Built |
| 14 | Firefly Lagoon | Firefly Lanterns (Lights Out) | Built |
| 15 | Firefly Lagoon | Slippery Pond (ice sliding) | Built |
| 16 | Firefly Lagoon | Firefly Jars (colour sort) | Built |
| 17 | Firefly Lagoon | Moonbeam Mirrors (light beams) | Built |
| 18 | Firefly Lagoon | Log Jam (sliding blocks) | Built |
| 19 | Firefly Lagoon | Picture Tiles (8-puzzle) | Built |
| 20 | Firefly Lagoon | Berry Bridges (cross every bridge once) | Built |
| 21 | Firefly Lagoon | Cricket Swap (four knights swap sides) | Built |
| 22 | Firefly Lagoon | Pancake Stack (sort by flipping the top) | Built |
| 23 | Firefly Lagoon | Frog Parade (level 13 with four frogs a side) | Built |
| 24 | Firefly Lagoon | Frosty Maze (level 15 on a longer sheet of ice) | Built |
| 25 | Firefly Lagoon | Firefly Rainbow (level 16 with five colours and seven jars) | Built |
| 26 | Firefly Lagoon | Moonbeam Maze (level 17 with eleven crystals and five flowers) | Built |
| 27 | Firefly Lagoon | Timber Tangle (level 18 with a tighter jam) | Built |
| 28 | Firefly Lagoon | Family Portrait (level 19 with a new picture, mixed up worse) | Built |
| 29 | Firefly Lagoon | Cricket Crossing (level 21 with six crickets on twelve toadstools) | Built |
| 30 | Firefly Lagoon | Moonlit Tower (level 4 with five discs, by night) | Built |
| 31 | Harvest Hollow | The Last Acorn (Nim against a squirrel) | Built |
| 32 | Harvest Hollow | Pumpkin Shuffle (Tait's counter puzzle) | Built |
| 33 | Harvest Hollow | Five Watchful Owls (five queens on a 5 by 5 board) | Built |
| 34 | Harvest Hollow | Bunny Hop (triangle peg solitaire) | Built |
| 35 | Harvest Hollow | The Lantern Lock (Chinese rings) | Built |

## Layout

```
apps/web/            game shell: level map, HUD, menus, win/lose screens
packages/engine/     level contract, session (undo/redo/hints), solver, stars, saved progress
packages/fx/         lighting and sky per world, water shader, post-processing, motion helpers, sound
packages/props/      shared 3D models: farmer, wolf, sheep, boat, river valley, hint ring, bubbles
levels/NN-name/      one package per riddle: rules.ts, Scene.tsx, index.ts, rules.test.ts
e2e/                 play-through tests (Playwright): every level to a win at iPhone sizes
docs/                how to add a level, art direction, play-through tests
```

To build a new level, read [docs/adding-a-level.md](docs/adding-a-level.md).
