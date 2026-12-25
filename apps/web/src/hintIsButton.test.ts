import { nextHint, type RiddleRules } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import { everyRiddle, jugLevel } from './endless/jugRiddles';
import { LEVELS } from './levels';
import { hasMovesList, moveChoices } from './movesList';

/**
 * A VoiceOver player plays by the moves list's buttons, and hears a hint through a live region. The hint is only of
 * use if it is the name of the button it means: "Row the wolf across" beside a button "Take the wolf across", or
 * "Move a blue bubble onto its own kind" beside six buttons that each move a blue bubble, leaves the player guessing,
 * and a wrong guess costs a move. So the hint says its move in the button's own words: the button's whole name, or,
 * where the button adds after a colon what the move would do ("Pour the 8 litre flask into the 5 litre flask: 5
 * litres", level 17's "…: 3 of 5 flowers would be lit"), the part before the colon. Those two levels keep the extra
 * words out of the hint so that it stays short enough to keep off the board at the largest text size.
 *
 * Held here, for every level and for Endless Jugs: every move the hint can give, in every position the player can
 * reach (up to a few thousand), is said in the words of exactly one button, the button that makes that move; and
 * the hints the game gives on its shortest line, as the Hint button asks for them, each name exactly one button.
 */

/** True when a button of this name is the one these hint words name: its whole name, or all of it before ": ". */
const names = (hint: string, label: string) => label === hint || label.startsWith(`${hint}: `);

const BUILT = LEVELS.filter((entry) => entry.level);
const LOADED = await Promise.all(BUILT.map((entry) => entry.level!.load()));
/** A few Endless Jugs riddles: the first, one from the middle, and the last two. */
const ENDLESS = ((all) => [all[0], all[Math.floor(all.length / 2)], ...all.slice(-2)])(everyRiddle()).map((r, i) => jugLevel(r, i + 1));

/** How many positions of a level are read. Enough to reach every kind of move in every level, in a few seconds. */
const READ = 2000;

/** How often a position read is also asked for the solver's hint (every so many positions): the solver is slow. */
const ASK_EVERY = 40;

/**
 * The faults of a level's words, in every position read: a move the hint can give whose words are no button's name,
 * the name of two, or of a button that makes another move. The hint gives the solver's first move, and the solver
 * keeps the first legal move that reaches each position, as the moves list keeps it for its button (two moves to
 * the same position, like level 16's fly into either of two empty jars, are one button): so the moves the hint can
 * give are the buttons' own moves. That is checked too, by asking the solver now and then.
 */
function hintFaults(rules: RiddleRules<unknown, unknown>): { faults: string[]; moves: number; asked: number } {
  const faults: string[] = [];
  let moves = 0;
  let asked = 0;
  const seen = new Set<string>([rules.key(rules.initialState)]);
  const open: unknown[] = [rules.initialState];
  for (let i = 0; i < open.length && i < READ; i++) {
    const s = open[i];
    if (rules.status(s).kind !== 'playing') continue;
    const choices = moveChoices(rules, s);
    const fault = (m: unknown) => {
      const said = rules.describeMove(m, s);
      const named = choices.filter((c) => names(said, c.label));
      if (named.length !== 1) return `"${said}" names ${named.length} buttons, at ${rules.key(s)}`;
      if (rules.key(rules.apply(s, named[0].move)) !== rules.key(rules.apply(s, m))) return `"${said}" names a button that makes another move, at ${rules.key(s)}`;
      return null;
    };
    for (const c of choices) {
      moves++;
      const f = fault(c.move);
      if (f) faults.push(f);
    }
    if (i % ASK_EVERY === 0) {
      const hint = nextHint(rules, s);
      if (hint != null) {
        asked++;
        const f = fault(hint);
        if (f) faults.push(`the solver's hint: ${f}`);
      }
    }
    for (const m of rules.legalMoves(s)) {
      const next = rules.apply(s, m);
      const to = rules.key(next);
      if (!seen.has(to)) (seen.add(to), open.push(next));
    }
  }
  return { faults: [...new Set(faults)], moves, asked };
}

/**
 * The hints the game gives on its shortest line, each with the moves list's names then. The session's Hint says
 * `describeMove` of the solver's next move (packages/engine/src/session.ts, askHint), and this asks the same.
 */
function hintsOnTheLine(rules: RiddleRules<unknown, unknown>): { hint: string; buttons: string[] }[] {
  const out: { hint: string; buttons: string[] }[] = [];
  let s = rules.initialState;
  for (let i = 0; i < 200 && rules.status(s).kind === 'playing'; i++) {
    const move = nextHint(rules, s);
    if (move == null) break;
    out.push({ hint: rules.describeMove(move, s), buttons: moveChoices(rules, s).map((c) => c.label) });
    s = rules.apply(s, move);
  }
  return out;
}

describe('every hint names exactly one moves-list button, the one that makes its move', () => {
  for (const level of [...LOADED, ...ENDLESS]) {
    const name = level.id.startsWith('endless') ? `Endless Jugs, riddle ${level.number}` : `${level.number} ${level.title}`;
    it(`${name}: every move the hint can give`, () => {
      expect(hasMovesList(level.rules)).toBe(true);
      const { faults, moves, asked } = hintFaults(level.rules as RiddleRules<unknown, unknown>);
      expect(moves).toBeGreaterThan(0);
      expect(asked).toBeGreaterThan(0);
      expect(faults.slice(0, 8), `${faults.length} hints that are not one button's name`).toEqual([]);
    }, 60_000);

    it(`${name}: the hints on the shortest line`, () => {
      const line = hintsOnTheLine(level.rules as RiddleRules<unknown, unknown>);
      expect(line.length).toBeGreaterThan(0);
      for (const { hint, buttons } of line) expect(buttons.filter((b) => names(hint, b)), `"${hint}" among ${buttons.join(' | ')}`).toHaveLength(1);
    }, 60_000);
  }
});
