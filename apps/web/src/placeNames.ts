import { PLACE_WORDS, type PlaceWord } from '@riddle/engine';

/**
 * The places a line of words names by number or letter: "row 5, column 3", "places 2 and 3", "burrow 4", "D1".
 * Each must be one that the level's board paints (RiddleLevel.drawnLabels): apps/web/src/placeNames.test.ts holds
 * every level's words to that, and e2e/tests/place-labels.spec.ts checks that the board shows them.
 */

/** A name in a line: the word before it, and the number or letter. "rows 5 and 6" gives two; "columns 1 to 5" gives 1 and 5. */
export interface PlaceName {
  word: PlaceWord;
  name: string;
}

const NAME = String.raw`(?:\d+|[A-Z])\b`;
const MORE = String.raw`(?:,\s*|\s+and\s+|\s+to\s+|\s+or\s+)`;

/** Every place named by number or letter in a line. */
export function placeNames(line: string): PlaceName[] {
  const out: PlaceName[] = [];
  for (const word of PLACE_WORDS) {
    const re = new RegExp(String.raw`\b[${word[0]}${word[0].toUpperCase()}]${word.slice(1)}s?\s+(${NAME}(?:${MORE}${NAME})*)`, 'g');
    for (const m of line.matchAll(re)) for (const name of m[1].split(/,\s*|\s+and\s+|\s+to\s+|\s+or\s+/)) out.push({ word, name });
  }
  // A chessboard's name for a square: its column's letter, then its row's number ("B5").
  for (const m of line.matchAll(/\b([A-Z])([1-9]\d?)\b/g)) out.push({ word: 'column', name: m[1] }, { word: 'row', name: m[2] });
  return out;
}


/**
 * The places a hint's words send the eye to, for the toast that must not cover them (hintNamed.ts): those
 * `placeNames` reads, and the ones a leap goes on to with no word of their own. "Leap from burrow 4 over 2 into 1"
 * names three burrows, though "burrow" stands only before the first.
 */
export function hintPlaceNames(line: string): PlaceName[] {
  const out = placeNames(line);
  for (const word of PLACE_WORDS) {
    const re = new RegExp(String.raw`\b[${word[0]}${word[0].toUpperCase()}]${word.slice(1)}s?\s+${NAME}((?:\s+(?:over|into)\s+${NAME})+)`, 'g');
    for (const m of line.matchAll(re)) for (const name of m[1].trim().split(/\s+/).filter((part) => part !== 'over' && part !== 'into')) out.push({ word, name });
  }
  return out;
}
