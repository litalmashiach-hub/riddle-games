import { readStored, writeStored } from './backup';
import { starsFor } from './stars';
import type { RiddleLevel, RiddleRules, RiddleStatus } from './types';

/**
 * The level the player is in the middle of, kept on the device so that it comes back as they left it when the
 * game is opened again: after iOS ended the app in the background, or after the web page was reloaded.
 *
 * What is kept is the moves, not the puzzle's state: the level's own rules replay them from its start, so the
 * state on screen is exactly the one the rules make, and no level needs code of its own for this. The save also
 * holds the key of the state those moves led to. A replay that doesn't reach that same state (a level whose
 * rules changed since), a move the rules no longer take, a save that can't be read, one of another format, or
 * one that would open into a won or lost level: each is dropped, and the level starts fresh, as before.
 *
 * There is at most one save, of one level. It is cleared on a win, a restart, and when the player leaves the
 * level for the map or another level (not when it never opened: its code didn't come, App.tsx); nothing the level
 * still does as its screen fades out writes it again (`keepLevelSaved`, `left`). A loss is kept
 * as one Undo leaves it: the moves before the losing one, with the losing move first in the redo list, so a
 * game closed on its "Oh no!" card opens where the player can take the loss back (or play it again with Redo).
 * Such a save is an ordinary one, of a position in play, that every version of the game reads alike: a save of
 * the lost position itself would be dropped by the launch version, which opens no level into a loss. A win's
 * stars are kept at the winning move itself, before the save is cleared (`keepLevelSaved`, `onWon`), so a game
 * closed in the celebration before the "Solved!" card keeps them. It is kept beside the stars and settings, in localStorage and,
 * in the app, in the app's own copy (backup.ts). A cleared save is written as an empty entry, not removed, so
 * that the app's copy (which is only ever written) clears with it.
 */

export const LEVEL_SAVE_KEY = 'riddle-games:level:v1';
/** The save's own format. A save of another format is ignored. */
export const LEVEL_SAVE_FORMAT = 1;

export interface LevelSave {
  format: typeof LEVEL_SAVE_FORMAT;
  /** The level's id. */
  level: string;
  /** The key of the level's start, by its own rules: a level whose start changed drops the save. */
  start: string;
  /** The moves made, in order. */
  moves: unknown[];
  /** Moves undone that Redo can bring back, the next one first. */
  undone: unknown[];
  /** Hints asked in this run: they count against the stars, so they are kept too. */
  hints: number;
  /** The key of the state the moves led to: a replay must reach it. */
  at: string;
}

/** Where a session picks up from: its history of states and moves, the redo list and the hints asked. */
export interface Resume<S = unknown, M = unknown> {
  history: S[];
  moves: M[];
  future: { state: S; move: M }[];
  hintsUsed: number;
}

/** The save as stored, or null when there is none, or it can't be read. */
export function readLevelSave(): LevelSave | null {
  const raw = readStored(LEVEL_SAVE_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<LevelSave> | null;
    if (
      !v ||
      typeof v !== 'object' ||
      v.format !== LEVEL_SAVE_FORMAT ||
      typeof v.level !== 'string' ||
      typeof v.start !== 'string' ||
      typeof v.at !== 'string' ||
      !Array.isArray(v.moves) ||
      !Array.isArray(v.undone) ||
      typeof v.hints !== 'number' ||
      !Number.isInteger(v.hints) ||
      v.hints < 0
    ) {
      return null;
    }
    return v as LevelSave;
  } catch {
    return null;
  }
}

/** The id of the level that has a save, or null. Not checked against the level's rules: `resumeLevel` does that. */
export function savedLevelId(): string | null {
  return readLevelSave()?.level ?? null;
}

export function clearLevelSave(): void {
  // Only written when something is there, so that a start with no save stays without the entry.
  if (readStored(LEVEL_SAVE_KEY)) writeStored(LEVEL_SAVE_KEY, '');
}

/**
 * A lost run as one Undo leaves it: the losing move taken back and put first in the redo list (session.ts, undo).
 * Any other run as it is.
 */
function asUndoLeavesIt<S, M>(
  rules: RiddleRules<S, M>,
  run: { history: S[]; moves: M[]; future: { move: M }[]; hintsUsed: number },
): { history: S[]; moves: M[]; future: { move: M }[]; hintsUsed: number } {
  const now = run.history[run.history.length - 1];
  if (rules.status(now).kind !== 'lost' || run.moves.length === 0 || run.history.length < 2) return run;
  return {
    history: run.history.slice(0, -1),
    moves: run.moves.slice(0, -1),
    future: [{ move: run.moves[run.moves.length - 1] }, ...run.future],
    hintsUsed: run.hintsUsed,
  };
}

/**
 * Saves where a run of this level stands, or clears the save when there is nothing to keep or the level is won.
 * A lost run is saved as one Undo leaves it (`asUndoLeavesIt`): a position in play, with the losing move to redo.
 */
export function writeLevelSave<S, M>(
  level: RiddleLevel<S, M>,
  played: { history: S[]; moves: M[]; future: { move: M }[]; hintsUsed: number },
): void {
  const { rules } = level;
  const run = asUndoLeavesIt(rules, played);
  const now = run.history[run.history.length - 1];
  const nothingToKeep = run.moves.length === 0 && run.future.length === 0 && run.hintsUsed === 0;
  if (nothingToKeep || rules.status(now).kind !== 'playing') {
    clearLevelSave();
    return;
  }
  const save: LevelSave = {
    format: LEVEL_SAVE_FORMAT,
    level: level.id,
    start: rules.key(rules.initialState),
    moves: run.moves,
    undone: run.future.map((f) => f.move),
    hints: run.hintsUsed,
    at: rules.key(now),
  };
  let text: string;
  try {
    text = JSON.stringify(save);
  } catch {
    clearLevelSave();
    return;
  }
  if (readStored(LEVEL_SAVE_KEY) !== text) writeStored(LEVEL_SAVE_KEY, text);
}

/**
 * Plays one saved move. It must be one the rules offer in this state: the very move from `legalMoves` is
 * played, matched by its stored form, so a level that compares moves by identity gets its own object.
 */
function replayOne<S, M>(rules: RiddleRules<S, M>, state: S, saved: unknown): { move: M; state: S } | null {
  if (rules.status(state).kind !== 'playing') return null;
  const want = JSON.stringify(saved);
  const move = rules.legalMoves(state).find((m) => JSON.stringify(m) === want);
  if (move === undefined) return null;
  return { move, state: rules.apply(state, move) };
}

/** A save turned back into a run of this level, or null when it can't be brought back exactly. */
export function resumeFrom<S, M>(level: RiddleLevel<S, M>, save: LevelSave | null): Resume<S, M> | null {
  if (!save || save.level !== level.id) return null;
  const { rules } = level;
  try {
    if (save.start !== rules.key(rules.initialState)) return null;
    const history: S[] = [rules.initialState];
    const moves: M[] = [];
    for (const saved of save.moves) {
      const step = replayOne(rules, history[history.length - 1], saved);
      if (!step) return null;
      history.push(step.state);
      moves.push(step.move);
    }
    const now = history[history.length - 1];
    if (rules.key(now) !== save.at || rules.status(now).kind !== 'playing') return null;
    // The redo list is a convenience: one that no longer replays is dropped, and the moves are still kept.
    const future: { state: S; move: M }[] = [];
    let state = now;
    for (const saved of save.undone) {
      const step = replayOne(rules, state, saved);
      if (!step) {
        future.length = 0;
        break;
      }
      future.push(step);
      state = step.state;
    }
    if (moves.length === 0 && future.length === 0 && save.hints === 0) return null;
    return { history, moves, future, hintsUsed: save.hints };
  } catch {
    return null;
  }
}

/** The saved run of this level, if there is one that can be brought back exactly. A save that can't is cleared. */
export function resumeLevel<S, M>(level: RiddleLevel<S, M>): Resume<S, M> | null {
  const save = readLevelSave();
  if (!save) {
    clearLevelSave();
    return null;
  }
  if (save.level !== level.id) return null;
  const run = resumeFrom(level, save);
  if (!run) clearLevelSave();
  return run;
}

/**
 * Keeps the save in step with a session, from now on: after every move, undo, redo, restart, hint, win and loss.
 * Returns the function that stops it. A change of `busy` or `ended` alone writes nothing, so a timer that
 * fires after the player has left the level never brings its save back.
 *
 * `onWon` is called at the winning move itself (a move or a Redo that wins), with the run's stars, before the save
 * is cleared: the place to keep the win. The celebration that follows lasts 0.8 to 6.6 s by level before the
 * "Solved!" card (`ended`), and a game closed in it, as iOS may close an app in the background, kept no stars
 * when they were kept only with the card. It is called once for each move that wins: again only after an Undo
 * of the win and another winning move, which a keeper of the best stars counts once.
 *
 * `left` says that the player has left the level (Back to levels, Next level, the browser's back): from then on
 * nothing is written and nothing is kept, whatever the session still does. Leaving clears the save (App.tsx), and
 * the level's screen fades out for 0.4 s or more after that: a tap held during a move and acted on in that fade,
 * a key, or a timer, would otherwise write the save of the level just left back, and the next start of the app
 * with no address would open that level again in place of the map. A win made before the player left was kept at
 * its move, before they left.
 */
export function keepLevelSaved<S, M>(
  session: {
    getState(): SessionLike<S, M>;
    subscribe(listener: (now: SessionLike<S, M>, before: SessionLike<S, M>) => void): () => void;
  },
  opts: { onWon?(stars: number): void; left?(): boolean } = {},
): () => void {
  return session.subscribe((now, before) => {
    if (opts.left?.()) return;
    if (now.moves === before.moves && now.future === before.future && now.hintsUsed === before.hintsUsed && now.status === before.status) return;
    if (now.status.kind === 'won' && before.status.kind !== 'won' && now.moves.length > before.moves.length) {
      try {
        opts.onWon?.(starsFor(now.moves.length, now.level.bestMoves, now.hintsUsed));
      } catch {
        /* keeping the win must never stop the save below */
      }
    }
    writeLevelSave(now.level, now);
  });
}

interface SessionLike<S, M> {
  level: RiddleLevel<S, M>;
  history: S[];
  moves: M[];
  future: { state: S; move: M }[];
  hintsUsed: number;
  status: RiddleStatus;
}
