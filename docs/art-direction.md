# Art direction

Original, stylized low-poly 3D. Cozy, bright and toy-like, with real-time lighting that makes it feel premium.
Never copy characters, art or levels from existing games.

## Look

- **Shapes:** chunky low-poly primitives (icosahedrons, cones, capsules) with `flatShading`. Round, friendly
  silhouettes. Characters are about 0.5 to 1.2 units tall.
- **Materials:** use `toon(color)` from `@riddle/props` (a cached flat-shaded `MeshStandardMaterial`). Matte
  (roughness 0.7 to 1). Metal only for coins, gears, scales.
- **Color:** saturated but soft. Each world has a palette in `packages/fx/src/worlds.ts`. Glowing details
  (eyes, potions, torches, crystals) use `emissive` with intensity 2 to 4, which the bloom pass picks up.
- **Never colour alone:** where the riddle asks the player to tell kinds apart (teams, sorts, the two sides of
  a hint), give each kind a second cue that shows in a grey picture at a small iPhone's size: a shape, a
  pattern or a mark, and the same mark on whatever belongs to it. Name that cue in the rules, the refusals
  and `describeMove`, beside the colour. Levels 16 and 21 show how (a shape for each firefly colour; striped
  and spotted crickets with matching toadstools).
- **Light:** `WorldStage` gives the sun, sky, fog, soft reflections, bloom, vignette and filmic tone mapping.
  Characters and props should `castShadow`; ground should `receiveShadow`.

## Motion

- Nothing teleports. Every change animates: hops with an arc, glides for boats, eased in and out.
- Idle life everywhere: breathing, tail wags, swaying trees, bobbing boats, drifting clouds, sparkles.
- Feedback for every tap: hover lift (`<Clickable>`), a sound from `sfx`, a ring or a bubble.
- Failure is funny, not scary: a 3 to 4 second cartoon gag (windup, scuffle or splash, silly aftermath) made with the fail-scene kit in `@riddle/fx`, then the "Oh no!" screen. No gore, nobody really gets hurt: shorn, soggy, dizzy, embarrassed.
- Success is a party: confetti `<Burst>`, characters bounce with `mood="happy"`, win jingle.

## Worlds

| World | Levels | Mood |
| --- | --- | --- |
| Meadow River | 1 to 3 | Sunny meadow, river, wooden boat, sheep and wolves |
| Ancient Temple | 4 to 6 | Warm sunset, sandstone, jade, torches, an underground lake |
| Sky Islands | 7 to 9 | Floating islands above clouds, balloons, crystal bridges, potions |
| Clockwork Citadel | 10 to 12 | Dusk, brass gears, steam, canals, a golden vault |
| Firefly Lagoon | 13 to 30 | Violet twilight, still water, lily pads, fireflies, lanterns, glowing mushrooms. A different kind of puzzle in every level up to 22; levels 23 to 30 are second helpings of earlier riddles in their own scenes (level 30 is the temple's tower by night) |
| Harvest Hollow | 31 to 35 | Amber autumn evening in a woodland clearing: stumps, fallen leaves, pumpkins, a paper-lantern glow, and Nutkin the squirrel looking on. A kind of puzzle the game had not had yet in every level. The shared clearing and Nutkin live in level 31's package (`@riddle/level-31-last-acorn/hollow`) |

## Performance

- Keep a level under about 150 draw calls: instance repeated things (grass, coins, discs).
- Respect `useSettings().quality`: on `low`, skip expensive extras (big particle counts, extra lights).
