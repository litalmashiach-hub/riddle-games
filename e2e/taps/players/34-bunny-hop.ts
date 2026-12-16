import { burrowPos } from '../../../levels/34-bunny-hop/src/layout';
import type { Move, State } from '../../../levels/34-bunny-hop/src/rules';
import type { TapPlayer } from '../harness';

/** The middle of a sitting bunny above its burrow. From levels/34-bunny-hop/src/Scene.tsx (Bunny). */
const BUNNY_MIDDLE = 0.38;

/**
 * Level 34: a tap on a bunny picks it, a tap on an empty burrow sends it there. Each burrow is a listening
 * object that draws its ring of earth; the bunny in it is drawn apart (it leaps away), so the first tap goes to
 * the middle of the bunny, and the second to the middle of the part of the empty burrow that shows.
 */
const bunnies: TapPlayer<State, Move> = {
  async move(taps, move) {
    const [x, , z] = burrowPos(move.from);
    await taps.tapWorld([x, BUNNY_MIDDLE, z], `the bunny in burrow ${move.from + 1}`);
    // The picked bunny stands up and soft rings show where it can land: both are drawn in the scene, where
    // nothing on the page changes that could be waited for. A short settle only.
    await taps.page.waitForTimeout(350);
    const burrow = await taps.targetNear(burrowPos(move.to), { handler: 'onClick', within: 0.3 });
    if (!burrow) return taps.fault('no-response', `no burrow that listens lies at burrow ${move.to + 1}`);
    await taps.tapVisible(burrow, `the empty burrow ${move.to + 1}`);
  },
};

export const players: Record<string, TapPlayer> = { 'bunny-hop': bunnies };
