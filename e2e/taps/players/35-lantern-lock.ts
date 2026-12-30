import { lanternPos } from '../../../levels/35-lantern-lock/src/layout';
import type { Move, State } from '../../../levels/35-lantern-lock/src/rules';
import type { TapPlayer } from '../harness';

/** Level 35: one tap on a lantern switches it. The tap goes to the middle of the lantern's glass. */
const lanterns: TapPlayer<State, Move> = {
  async move(taps, move) {
    await taps.tapWorld(lanternPos(move.i), `lantern ${move.i + 1}`);
  },
};

export const players: Record<string, TapPlayer> = { 'lantern-lock': lanterns };
