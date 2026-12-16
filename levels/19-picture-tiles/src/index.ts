import { countTo, type RiddleLevel } from '@riddle/engine';
import { MAX_SLIDES, rules, type Move, type State } from './rules';
import { MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'picture-tiles',
  number: 19,
  title: 'Picture Tiles',
  world: 'lagoon',
  tagline: 'Slide the stones back into the turtle picture.',
  instructions: [
    "The fireflies mixed up the stones of Shelly the turtle's mosaic portrait.",
    'Slide the stones until the picture matches the one on the standing stone.',
    'A stone can only slide into the empty gap next to it.',
    `Shelly is sleepy: finish within ${MAX_SLIDES} slides or she nods off. The numbers in the corners show where each stone belongs.`,
  ],
  controls: ['Tap a stone next to the gap to slide it in. Glowing stones can move.', 'When the picture is whole, the last ★ piece jumps in by itself.'],
  rules,
  bestMoves: 18,
  restartWhenStuck: true,
  moveNoun: 'slides',
  moveDurationMs: MOVE_MS,
  endDelayMs: 3600,
  camera: { position: [0, 6.5, 6.4], target: [0, 0.85, -0.35], fov: 45 },
  // Each stone but the last has its number in a corner (art.ts), as the hint names it.
  drawnLabels: { tile: countTo(8) },
  Scene,
};

export default level;

// For another picture and another mix-up in the same scene (see levels/28-family-portrait).
export { ellipse, glow, paintShelly, type Painter } from './art';
export { TilesContext, type TilesPuzzle } from './context';
export { SOLVED, makeRules, type Move, type State } from './rules';
export { MOVE_MS, Scene } from './Scene';
