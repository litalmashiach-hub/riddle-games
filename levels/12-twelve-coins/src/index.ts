import { countTo, type RiddleLevel } from '@riddle/engine';
import { COINS, rules, type Move, type State } from './rules';
import { MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'twelve-coins',
  number: 12,
  title: 'The Twelve Coins',
  world: 'citadel',
  tagline: 'One fake coin. Three weighings.',
  instructions: [
    'One of the 12 gold coins is a fake. It is either a little heavier or a little lighter than the rest.',
    'You may use the great balance only 3 times.',
    'Then name the fake coin and say if it is heavier or lighter.',
    'The vault is cunning: a lucky guess never works. Only a plan that covers every case will open it.',
    'Weighing all 12 at once won’t tell you enough.',
  ],
  // Kept short, so the line on stars below them shows without scrolling on the small iPhone (667 by 375). The panel
  // under the balance says the rest as it is needed: "the pans need the same number", "Tap the coin you think is fake".
  controls: [
    'Each tap on a coin moves it on: left pan, right pan, back.',
    'Then press Weigh. When you know, press Name the fake.',
  ],
  // A move is a weighing or the naming: a newcomer reading "4 moves" might count each coin put on a pan.
  starLine: 'Solve it in 4 moves (3 weighings and 1 naming), with no hint, for three stars.',
  rules,
  bestMoves: 4,
  restartWhenStuck: true,
  moveNoun: 'moves',
  moveDurationMs: MOVE_MS,
  endDelayMs: 2200,
  camera: { position: [0, 6.3, 8.6], target: [0, 0.75, -0.1], fov: 45 },
  // Each coin wears its number (art.ts), as the hint and the moves list name it.
  drawnLabels: { coin: countTo(COINS) },
  Scene,
};

export default level;
