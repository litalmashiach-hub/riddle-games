import { countTo, type RiddleLevel } from '@riddle/engine';
import { COLS, LAYOUT, ROWS, rules, type Move, type State } from './rules';
import { MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'moonbeam-mirrors',
  number: 17,
  title: 'Moonbeam Mirrors',
  world: 'lagoon',
  tagline: 'Bounce the moonbeam onto every moon-flower.',
  instructions: [
    'A moonbeam shines across the lagoon. Crystal mirrors bounce it to the side.',
    'Light all four moon-flowers with the beam at the same time to make them bloom.',
    'Shh! Never let the beam touch the sleeping toad, or he will sneeze everything away.',
    `The moon sets after ${LAYOUT.maxTurns} turns.`,
  ],
  controls: [
    'Tap a crystal to turn it between / and \\.',
    'Dots show where the beam would go if you turned a crystal it touches. Little crosses and a red ! mean the toad would wake.',
  ],
  rules,
  bestMoves: 6,
  restartWhenStuck: true,
  moveNoun: 'turns',
  moveDurationMs: MOVE_MS,
  endDelayMs: 3600,
  camera: { position: [0, 8.6, 7.4], target: [0, 0, 0.55], fov: 45 },
  // The pond's row and column numbers (layout.ts, gridLabels), as the hint and the moves list name crystals.
  drawnLabels: { row: countTo(ROWS), column: countTo(COLS) },
  Scene,
};

export default level;

// For another layout in the same scene (see levels/26-moonbeam-maze).
export { LayoutContext } from './context';
export { COLS, ROWS, makeRules, spokenWords, trace, type Layout, type Move, type State } from './rules';
export { MOVE_MS, Scene } from './Scene';
