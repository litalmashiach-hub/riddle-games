import { countTo, type RiddleLevel } from '@riddle/engine';
import { BEST, PATIENCE, START, rules, type Move, type State } from './rules';
import { FAIL_MS, MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'firefly-jars',
  number: 16,
  title: 'Firefly Jars',
  world: 'lagoon',
  tagline: 'One kind of firefly in every jar.',
  instructions: [
    'Sort the fireflies so each jar glows with just one kind: gold stars, pink hearts, green diamonds or blue bubbles.',
    'Only the top firefly in a jar can fly out.',
    'It may land in an empty jar or on top of a firefly of the same kind. A jar holds four.',
    `The fireflies get grumpy: solve it within ${PATIENCE} moves or they buzz off!`,
  ],
  controls: ['Tap a jar to lift out its top firefly.', 'Tap another jar to send it there, or the same jar to put it back.'],
  rules,
  bestMoves: BEST,
  restartWhenStuck: true,
  moveNoun: 'moves',
  moveDurationMs: MOVE_MS,
  endDelayMs: FAIL_MS,
  camera: { position: [0, 3.9, 7.6], target: [0, 1.3, 0], fov: 45 },
  // The jars' numbers on the raft (layout.ts, jarLabels), as the moves list names the jars.
  drawnLabels: { jar: countTo(START.length) },
  Scene,
};

export default level;

// For a longer sort in the same scene (see levels/25-firefly-rainbow).
export { JarsContext, type JarsPuzzle } from './context';
export { jarRow } from './layout';
export { CAPACITY, SHAPES, kindName, makeRules, type Color, type Jar, type Move, type State } from './rules';
export { FAIL_MS, MOVE_MS, Scene } from './Scene';
