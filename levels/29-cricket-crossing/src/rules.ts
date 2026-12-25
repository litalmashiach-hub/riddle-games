import type { RiddleRules } from '@riddle/engine';
import { cellName, COLOUR_NAME, cricketWords, makeRules, type Board, type Colour, type Move, type State } from '@riddle/level-21-cricket-swap/rules';

/**
 * Cricket Swap (level 21) on a longer patch: twelve toadstools, three crickets a side, and no jar in the way.
 * Same scene, same leap. On the small patch the eight toadstools form one ring, so the crickets can only
 * chase each other round it. Here the paths branch and cross, and a careless leap blocks a friend.
 *
 * Cells are numbered row by row: 0 1 2 is the back row (far from the camera), 9 10 11 the front row.
 */
export const BOARD: Board = { cols: 3, rows: 4, start: 'AAA......BBB', goal: 'BBB......AAA', jars: [] };

/**
 * Level 29's rules, with the moves list's words: the same words as level 21's, on this patch. The hint (and the moves
 * list's button, which is the hint's own words) names the toadstools bare, "from back left to mid-back right": the
 * four rows' names ("mid-back", "mid-front") are longer than level 21's three, and so the words still fit beside the
 * long patch at the largest text size on the smallest iPhone.
 */
export const rules: RiddleRules<State, Move> = {
  ...makeRules(BOARD),
  ...cricketWords(BOARD),
  describeMove: (m, s) => `Leap the ${COLOUR_NAME[s.board[m.from] as Colour]} cricket from ${cellName(m.from, BOARD)} to ${cellName(m.to, BOARD)}`,
};
