import { BENCH_TOP, slotX } from '../../../levels/32-pumpkin-shuffle/src/layout';
import { kindOf, type Move, type State } from '../../../levels/32-pumpkin-shuffle/src/rules';
import type { TapPlayer } from '../harness';

/** How high the middle of each thing is above the bench. From levels/32-pumpkin-shuffle/src/Scene.tsx (Pumpkin, Pear). */
const MIDDLE = { pumpkin: 0.3, pear: 0.45 };

/**
 * Level 32: one tap on a pumpkin or a pear sends it into the gap with its right-hand neighbour. What listens is
 * an unseen shape per place that draws nothing (the things are drawn apart, as they are carried), so the tap
 * goes to the middle of the thing it stands for: the left one of the two to move.
 */
const shuffle: TapPlayer<State, Move> = {
  async move(taps, move, state) {
    const kind = kindOf(state.row[move.at]!);
    await taps.tapWorld([slotX(move.at), BENCH_TOP + MIDDLE[kind], 0], `the ${kind} in place ${move.at + 1}`);
  },
};

export const players: Record<string, TapPlayer> = { 'pumpkin-shuffle': shuffle };
