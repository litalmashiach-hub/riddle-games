import type { RiddleRules } from '@riddle/engine';
import { jarWords, makeRules, type Jar, type Move, type State } from '@riddle/level-16-firefly-jars/rules';

/**
 * Firefly Jars (level 16) with a fifth colour and a seventh jar: same scene, same rules, a longer sort.
 * Jar contents, bottom first. Five full jars and two empty ones.
 */
export const START: Jar[] = [
  ['sky', 'violet', 'gold', 'pink'],
  ['violet', 'mint', 'pink', 'sky'],
  ['mint', 'gold', 'mint', 'violet'],
  ['violet', 'sky', 'pink', 'mint'],
  ['gold', 'pink', 'gold', 'sky'],
  [],
  [],
];

/** Shortest solution length (checked by the test). */
export const BEST = 20;
/** After this many moves without solving, the fireflies have had enough. */
export const PATIENCE = 36;

/** Level 25's rules, with the moves list's words: level 16's, said of seven jars and five kinds (see docs/voiceover.md). */
export const rules: RiddleRules<State, Move> = { ...makeRules(START, PATIENCE), ...jarWords(PATIENCE) };
