import type { RiddleLevel } from '@riddle/engine';
import { BoardContext, CAP_TOP, GAP, MOVE_MS, Scene as CricketScene, type Move, type State } from '@riddle/level-21-cricket-swap';
import { HintSpare } from '@riddle/props';
import { createElement, Fragment } from 'react';

import { BOARD, rules } from './rules';

export { BOARD, rules };

/** How far a toadstool's cap reaches out from its middle (Patch draws it 0.66 wide at its foot), and a little more. */
const CAP_REACH = 0.7;
/** How high a cricket stands on its toadstool, its feelers included, with its bob. */
const CRICKET_HIGH = 1.2;

/**
 * Each toadstool, with the cricket on it, for the hint's words to keep off where a place allows it, the crickets they
 * don't name too (HintSpare): on this long patch the board fills the middle down to the bottom edge, and the words
 * lay over its front row. Level 21's smaller patch leaves the words their place, and gives none.
 */
const SPARES = Array.from({ length: BOARD.cols * BOARD.rows }, (_, cell) => ({
  key: cell,
  position: [((cell % BOARD.cols) - (BOARD.cols - 1) / 2) * GAP, (CAP_TOP + CRICKET_HIGH) / 2, (Math.floor(cell / BOARD.cols) - (BOARD.rows - 1) / 2) * GAP - 0.15] as [number, number, number],
  size: [2 * CAP_REACH, CAP_TOP + CRICKET_HIGH] as [number, number],
}));

const Scene: RiddleLevel<State, Move>['Scene'] = (props) =>
  createElement(Fragment, null, createElement(BoardContext.Provider, { value: BOARD }, createElement(CricketScene, props)), ...SPARES.map((s) => createElement(HintSpare, s)));

const level: RiddleLevel<State, Move> = {
  id: 'cricket-crossing',
  number: 29,
  title: 'Cricket Crossing',
  world: 'lagoon',
  tagline: 'Three striped crickets, three spotted ones and twelve toadstools to cross.',
  instructions: [
    'Make the crickets swap ends: the spotted blue crickets onto the spotted blue toadstools at the back, the striped amber crickets onto the striped amber ones at the front.',
    'A cricket leaps in an L: two toadstools straight, then one to the side. It may fly over anything on the way.',
    'It can only land on an empty toadstool. There are three crickets a side now, so they get in each other\'s way.',
  ],
  controls: ['Tap a cricket to make it leap. If it has more than one place to land, they light up: tap one.'],
  rules,
  bestMoves: 16,
  moveNoun: 'leaps',
  moveDurationMs: MOVE_MS,
  camera: { position: [0, 7.9, 6.2], target: [0, 0.35, -0.05], fov: 40 },
  Scene,
};

export default level;
