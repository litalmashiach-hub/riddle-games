import { acornPos } from '../../../levels/31-last-acorn/src/layout';
import type { Move, State } from '../../../levels/31-last-acorn/src/rules';
import type { TapPlayer } from '../harness';

/**
 * Level 31: one tap on an acorn takes it with every acorn to its right in its row. What listens is an unseen
 * shape per acorn that draws nothing (the acorns themselves are drawn apart, as they hop away), so the tap goes
 * to the middle of the acorn it stands for: the leftmost of the acorns to take.
 */
const acorns: TapPlayer<State, Move> = {
  async move(taps, move, state) {
    const i = state.rows[move.row] - move.take;
    await taps.tapWorld(acornPos(move.row, i), `acorn ${i + 1} from the left in row ${move.row + 1}`);
  },
};

export const players: Record<string, TapPlayer> = { 'last-acorn': acorns };
