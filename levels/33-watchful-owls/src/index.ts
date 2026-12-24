import { countTo, lettersTo, type RiddleLevel } from '@riddle/engine';
import { SIZE, rules, type Move, type State } from './rules';
import { MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'watchful-owls',
  number: 33,
  title: 'Five Watchful Owls',
  world: 'hollow',
  tagline: 'Five owls on twenty-five stumps, and not one may see another.',
  instructions: [
    'Give each owl a stump where no other owl is watching.',
    'An owl watches its whole row, its whole column and both diagonals. A watched stump sinks low.',
    'Grandpa Hoot is asleep on his stump and stays there. Seat the other four.',
  ],
  controls: ['Tap a tall stump to seat an owl on it.', 'Tap an owl you seated to lift it off again. That costs a move.'],
  rules,
  bestMoves: 4,
  moveNoun: 'moves',
  moveDurationMs: MOVE_MS,
  // From well above, so no owl hides the stump behind it.
  camera: { position: [0, 9.4, 5.4], target: [0, 0.2, 0.15], fov: 36, fitAspect: 1.75 },
  // The field's letters and numbers (layout.ts, FIELD_LABELS), as the hint and the moves list name stumps.
  drawnLabels: { column: lettersTo(SIZE), row: countTo(SIZE) },
  Scene,
};

export default level;
