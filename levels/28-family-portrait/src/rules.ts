import type { RiddleRules } from '@riddle/engine';
import { makeRules, spokenWords, type Move, type State } from '@riddle/level-19-picture-tiles/rules';

/**
 * Picture Tiles (level 19) with a new picture and a worse muddle: same scene, same rules.
 * `tiles[cell]` is the tile in that cell, row by row from the top-left; 0 is the gap.
 * 24 slides from solved (proved by the test). No stone starts where it belongs.
 */
export const START: readonly number[] = [5, 1, 0, 2, 4, 8, 6, 7, 3];
/** Shelly's patience. If this slide doesn't finish the portrait, she nods off. */
export const MAX_SLIDES = 80;

/** Level 28's rules, with the moves list's words: level 19's, said of this mosaic and Shelly's 80 slides (see docs/voiceover.md). */
export const rules: RiddleRules<State, Move> = { ...makeRules(START, MAX_SLIDES), ...spokenWords(MAX_SLIDES) };
