import { countTo, type RiddleLevel } from '@riddle/engine';
import { BURROWS, rules, type Move, type State } from './rules';
import { END_DELAY_MS, MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'bunny-hop',
  number: 34,
  title: 'Bunny Hop',
  world: 'hollow',
  tagline: 'Leap over a neighbour, again and again, until one bunny is left.',
  instructions: [
    'A bunny can leap over a bunny next to it, in a straight line, into the empty burrow just behind.',
    'The bunny that was leapt over hops off home to bed.',
    'Go on until only one bunny is up. If two or more are left and none can leap, they are stuck.',
  ],
  controls: ['Tap a bunny to pick it, then tap the empty burrow it should leap into.', 'Tap the picked bunny again to let it be.'],
  rules,
  bestMoves: 13,
  moveNoun: 'leaps',
  // Every win takes thirteen leaps: fourteen bunnies, and each leap sends one home.
  starLine: 'Leave just one bunny up, with no hint, for three stars.',
  moveDurationMs: MOVE_MS,
  endDelayMs: END_DELAY_MS,
  restartWhenStuck: true,
  camera: { position: [0, 9.6, 6.2], target: [0, 0.2, 0.25], fov: 37, fitAspect: 1.75 },
  // The burrows' numbers on the ground (layout.ts, BURROW_LABELS), as the hint and the moves list name burrows.
  drawnLabels: { burrow: countTo(BURROWS) },
  Scene,
};

export default level;
