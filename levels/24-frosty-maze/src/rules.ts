import type { RiddleRules } from '@riddle/engine';
import { makePond, pondWords, type Move, type State } from '@riddle/level-15-slippery-pond/rules';

/**
 * Slippery Pond (level 15) on another sheet of ice: same scene, same rules, a route twice as long.
 * Drawn like level 15's board: R rock, S snow drift, H ice hole, G fish basket, O the otter.
 */
export const BOARD = [
  'R..R...', //
  'R..S..R',
  '..RHSH.',
  'R......',
  '...RG..',
  '.......',
  'H.RO...',
];

export const pond = makePond(BOARD);
/** Level 24's rules, with the moves list's words: level 15's, said of this pond (see docs/voiceover.md). */
export const rules: RiddleRules<State, Move> = { ...pond.rules, ...pondWords(pond) };
