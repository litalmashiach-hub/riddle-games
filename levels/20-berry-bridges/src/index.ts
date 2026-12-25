import type { RiddleLevel } from '@riddle/engine';
import { BRIDGES, rules, type Move, type State } from './rules';
import { END_DELAY_MS, MOVE_MS, Scene } from './Scene';

const level: RiddleLevel<State, Move> = {
  id: 'berry-bridges',
  number: 20,
  title: 'Berry Bridges',
  world: 'lagoon',
  tagline: 'Cross every bridge once. Each one sinks behind you.',
  instructions: [
    `Collect all ${BRIDGES.length} glow-berries. One hangs over the middle of every bridge.`,
    'The reed bridges are soggy: each one sinks as soon as Bramble the hedgehog has crossed it.',
    'Choose well where Bramble starts: from most islets he can never cross every bridge. Count each islet\'s bridges first!',
    'If he ends up on an islet with no bridge left while berries remain, he is stranded.',
  ],
  // The start counts as a move, so the counter's best is one more than the berries: the card says so.
  controls: ['Tap an islet to start there: that is move 1. Then tap a ringed islet next door to cross the bridge to it.'],
  rules,
  bestMoves: BRIDGES.length + 1,
  // Every win takes the same 13 moves (a start, then each bridge once), so "Solve it in 13 moves" could not be missed.
  starLine: 'Win without a hint for three stars.',
  moveNoun: 'moves',
  restartWhenStuck: true,
  moveDurationMs: MOVE_MS,
  endDelayMs: END_DELAY_MS,
  camera: { position: [-0.85, 8.3, 6.5], target: [-0.85, 0, 0.1], fov: 42, fitAspect: 2.15 },
  Scene,
};

export default level;
