import type { Vec3 } from '@riddle/fx';
import { LANTERNS } from './rules';

/** From one lantern to the next: each is 44 points or more to tap on a small iPhone held sideways. */
export const SPACING = 1.55;
/** The beam of the gate the lanterns hang from, and the middle of a lantern's glass. */
export const BEAM_Y = 3.2;
export const LANTERN_Y = 2.05;
export const lanternPos = (i: number): Vec3 => [(i - (LANTERNS - 1) / 2) * SPACING, LANTERN_Y, 0];
/** The pull under a lantern: it hangs low while the lantern can be switched, and is drawn up short while it can't. */
export const PULL_FREE = 0.62;
export const PULL_HELD = 0.2;
export const NUTKIN: Vec3 = [4.6, 0, 0.9];
