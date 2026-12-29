import { stumpPos } from '../../../levels/33-watchful-owls/src/layout';
import { cellName, type Move, type State } from '../../../levels/33-watchful-owls/src/rules';
import type { TapPlayer } from '../harness';

/**
 * Level 33: one tap on a stump seats an owl on it. Each stump is a listening object that draws itself. An owl
 * on the stump in front can stand before part of it, so the tap goes to the middle of the part of the stump
 * that shows.
 */
const owls: TapPlayer<State, Move> = {
  async move(taps, move) {
    const stump = await taps.targetNear(stumpPos(move.cell), { handler: 'onClick', within: 0.3 });
    if (!stump) return taps.fault('no-response', `no stump that listens stands at ${cellName(move.cell)}`);
    await taps.tapVisible(stump, `the stump ${cellName(move.cell)}`);
  },
};

export const players: Record<string, TapPlayer> = { 'watchful-owls': owls };
