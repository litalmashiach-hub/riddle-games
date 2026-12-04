import { countTo, type RiddleLevel } from '@riddle/engine';
import { MAX_MOVES, SLOTS, rules, type Move, type State } from './rules';
import { END_DELAY_MS, MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'pumpkin-shuffle',
  number: 32,
  title: 'Pumpkin Shuffle',
  world: 'hollow',
  tagline: 'Two neighbours at a time, until like stands with like.',
  instructions: [
    'Sort the row: the four pumpkins side by side, the four pears side by side, and no gap between them.',
    'The only move: two neighbours go together into the two empty places. They never swap, and never go alone.',
    `Nutkin nibbles a snack at every move. After ${MAX_MOVES} moves his snacks are gone and he nods off.`,
  ],
  controls: ['Tap a pumpkin or a pear: it goes into the gap with its right-hand neighbour, or with its left-hand one if nobody stands on its right.'],
  rules,
  bestMoves: 4,
  restartWhenStuck: true,
  moveNoun: 'moves',
  moveDurationMs: MOVE_MS,
  endDelayMs: END_DELAY_MS,
  camera: { position: [0, 4.5, 7.4], target: [0, 0.8, -0.2], fov: 40, fitAspect: 1.75 },
  // The places' numbers along the bench (layout.ts, PLACE_LABELS), as the hint names places.
  drawnLabels: { place: countTo(SLOTS) },
  Scene,
};

export default level;
