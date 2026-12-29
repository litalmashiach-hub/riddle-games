import type { RiddleLevel } from '@riddle/engine';
import { rules, type Move, type State } from './rules';
import { END_DELAY_MS, MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'last-acorn',
  number: 31,
  title: 'The Last Acorn',
  world: 'hollow',
  tagline: 'Take turns with Nutkin. Whoever takes the last acorn wins it.',
  instructions: [
    'You and Nutkin the squirrel take turns. On your turn, take as many acorns as you like, but all from one row.',
    'Nutkin answers at once, by the same rule.',
    'Whoever takes the very last acorn wins. Nutkin is a sly old hand: one careless turn, and the last acorn is his.',
  ],
  controls: ['Tap an acorn to take it, together with every acorn to its right in that row.'],
  rules,
  bestMoves: 6,
  moveNoun: 'turns',
  moveDurationMs: MOVE_MS,
  endDelayMs: END_DELAY_MS,
  // Nutkin never misses a winning reply, so after a slip every later turn is lost too, and one Undo from the loss
  // card only reaches another lost turn: there the card leads with Restart (apps/web/src/hint.ts, restartLeads).
  restartWhenStuck: true,
  camera: { position: [-0.3, 6.9, 7.6], target: [-0.3, 0.5, 0.15], fov: 38, fitAspect: 1.75 },
  Scene,
};

export default level;
