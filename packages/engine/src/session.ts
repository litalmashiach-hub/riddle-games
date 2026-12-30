import { createStore, type StoreApi } from 'zustand/vanilla';
import { nextHint } from './solver';
import type { Resume } from './levelSave';
import type { RiddleLevel, RiddleStatus } from './types';

/** The clock that `movedAt` is read on: the one scenes animate by (`performance.now()`). */
const now = () => performance.now();

/** The live state of one play-through of a level. */
export interface SessionState<S = any, M = any> {
  level: RiddleLevel<S, M>;
  /** history[0] is the start; the last entry is the current state. */
  history: S[];
  moves: M[];
  /** Undone entries that redo() can bring back. */
  future: { state: S; move: M }[];
  status: RiddleStatus;
  busy: boolean;
  hint: M | null;
  hintsUsed: number;
  resetCount: number;
  /** True once the end screen should show (after endDelayMs). */
  ended: boolean;
  /**
   * When the last move, Undo, Redo or Restart was made: `performance.now()` read as the session changed, the moment
   * the lock for a move starts (`busy`). A scene that animates the change counts from this (SceneProps.movedAt), so
   * its animation and the lock keep one clock, however late the scene is drawn after the change.
   */
  movedAt: number;

  play(move: M): void;
  undo(): void;
  redo(): void;
  restart(): void;
  askHint(): string | null;
}

/**
 * Creates the store for one play of a level. Plain zustand, testable without React.
 * With `resume`, the run picks up where a saved one stood (levelSave.ts) instead of at the start.
 */
export function createSession<S, M>(level: RiddleLevel<S, M>, resume?: Resume<S, M> | null): StoreApi<SessionState<S, M>> {
  const { rules } = level;
  const startHistory = resume ? resume.history : [rules.initialState];
  let timers: ReturnType<typeof setTimeout>[] = [];
  const clearTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };
  /** How long input stays locked for this move (RiddleLevel.moveMsFor), never longer than the level's longest move. */
  const lockMs = (move: M, before: S, after: S) => {
    const ms = level.moveMsFor?.(move, before, after);
    return ms != null && Number.isFinite(ms) ? Math.max(0, Math.min(level.moveDurationMs, ms)) : level.moveDurationMs;
  };

  return createStore<SessionState<S, M>>((set, get) => ({
    level,
    history: startHistory,
    moves: resume ? resume.moves : [],
    future: resume ? resume.future : [],
    status: rules.status(startHistory[startHistory.length - 1]),
    busy: false,
    hint: null,
    hintsUsed: resume ? resume.hintsUsed : 0,
    resetCount: 0,
    ended: false,
    movedAt: now(),

    play(move) {
      const s = get();
      if (s.busy || s.status.kind !== 'playing') return;
      const current = s.history[s.history.length - 1];
      const next = rules.apply(current, move);
      const status = rules.status(next);
      set({
        history: [...s.history, next],
        moves: [...s.moves, move],
        future: [],
        status,
        busy: true,
        hint: null,
        movedAt: now(),
      });
      const ms = lockMs(move, current, next);
      timers.push(setTimeout(() => set({ busy: false }), ms));
      if (status.kind !== 'playing') {
        timers.push(
          setTimeout(() => set({ ended: true }), ms + (level.endDelayMs ?? 400)),
        );
      }
    },

    undo() {
      const s = get();
      if (s.history.length <= 1) return;
      clearTimers();
      const state = s.history[s.history.length - 1];
      const move = s.moves[s.moves.length - 1];
      const history = s.history.slice(0, -1);
      set({
        history,
        moves: s.moves.slice(0, -1),
        future: [{ state, move }, ...s.future],
        status: rules.status(history[history.length - 1]),
        busy: false,
        ended: false,
        hint: null,
        movedAt: now(),
      });
    },

    redo() {
      const s = get();
      if (s.future.length === 0 || s.busy || s.status.kind !== 'playing') return;
      const [{ state, move }, ...future] = s.future;
      const status = rules.status(state);
      const ms = lockMs(move, s.history[s.history.length - 1], state);
      set({ history: [...s.history, state], moves: [...s.moves, move], future, status, hint: null, busy: true, movedAt: now() });
      timers.push(setTimeout(() => set({ busy: false }), ms));
      if (status.kind !== 'playing') {
        timers.push(setTimeout(() => set({ ended: true }), ms + (level.endDelayMs ?? 400)));
      }
    },

    restart() {
      clearTimers();
      set((s) => ({
        history: [rules.initialState],
        moves: [],
        future: [],
        status: rules.status(rules.initialState),
        busy: false,
        hint: null,
        // A fresh run: hints taken before the restart no longer count against its stars.
        hintsUsed: 0,
        ended: false,
        resetCount: s.resetCount + 1,
        movedAt: now(),
      }));
    },

    askHint() {
      const s = get();
      if (s.status.kind !== 'playing') return null;
      const current = s.history[s.history.length - 1];
      // Asked again before any move: the same hint, shown again for a player who wants to read it once more. It was
      // counted when it was first given, and isn't again (`hint` is cleared by every move, undo, redo and restart).
      if (s.hint != null) return rules.describeMove(s.hint, current);
      const move = nextHint(rules, current);
      if (move == null) return null;
      set({ hint: move, hintsUsed: s.hintsUsed + 1 });
      return rules.describeMove(move, current);
    },
  }));
}
