import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS } from '../../../apps/web/src/levels';
import { setBackup } from './backup';
import {
  LEVEL_SAVE_KEY,
  clearLevelSave,
  keepLevelSaved,
  readLevelSave,
  resumeFrom,
  resumeLevel,
  savedLevelId,
  writeLevelSave,
} from './levelSave';
import { createSession } from './session';
import { solve } from './solver';
import type { RiddleLevel, RiddleRules } from './types';

/** A stand-in for the page's localStorage (vitest runs in node, which has none). */
class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

// A tiny riddle: reach 5 by adding 1 or 2, never landing on 3. Moves are objects, to check that a replay plays the
// rules' own move objects.
type Move = { add: number };
const rules: RiddleRules<number, Move> = {
  initialState: 0,
  legalMoves: (s) => [1, 2].filter((d) => s + d <= 5).map((add) => ({ add })),
  apply: (s, m) => s + m.add,
  status: (s) => (s === 3 ? { kind: 'lost', reason: 'Landed on 3' } : s === 5 ? { kind: 'won' } : { kind: 'playing' }),
  key: (s) => String(s),
  describeMove: (m) => `Add ${m.add}`,
};
const level = { id: 'add-up', rules, moveDurationMs: 10, bestMoves: 3 } as unknown as RiddleLevel<number, Move>;
const other = { ...level, id: 'other' } as RiddleLevel<number, Move>;

let local: MemoryStorage;
const stored = () => local.getItem(LEVEL_SAVE_KEY);

beforeEach(() => {
  local = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = local;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  setBackup(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

/** Plays a move and lets its animation time pass. */
function play(s: ReturnType<typeof createSession<number, Move>>, add: number) {
  s.getState().play({ add });
  vi.advanceTimersByTime(1000);
}

describe('saving a level left unfinished', () => {
  it('saves after every move, and brings back the same moves, state, redo list and hints', () => {
    const s = createSession(level);
    const stop = keepLevelSaved(s);
    play(s, 1);
    expect(readLevelSave()).toMatchObject({ level: 'add-up', moves: [{ add: 1 }], undone: [], hints: 0, at: '1' });
    play(s, 1);
    s.getState().askHint();
    s.getState().undo();
    stop();
    expect(readLevelSave()).toMatchObject({ moves: [{ add: 1 }], undone: [{ add: 1 }], hints: 1, at: '1' });

    const back = createSession(level, resumeLevel(level));
    const st = back.getState();
    expect(st.history).toEqual([0, 1]);
    expect(st.moves).toEqual([{ add: 1 }]);
    expect(st.future).toEqual([{ state: 2, move: { add: 1 } }]);
    expect(st.hintsUsed).toBe(1);
    expect(st.status.kind).toBe('playing');
    expect(st.busy).toBe(false);
    // The redo list works on the run brought back.
    st.redo();
    expect(back.getState().history).toEqual([0, 1, 2]);
  });

  it('the moves brought back are the rules’ own move objects', () => {
    writeLevelSave(level, { history: [0, 2], moves: [{ add: 2 }], future: [], hintsUsed: 0 });
    const run = resumeLevel(level)!;
    expect(rules.legalMoves(0)).toContainEqual(run.moves[0]);
    expect(run.history).toEqual([0, 2]);
  });

  it('clears the save on a restart', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    play(s, 2);
    expect(savedLevelId()).toBe('add-up');
    s.getState().restart();
    expect(stored()).toBe('');
    expect(resumeLevel(level)).toBeNull();
  });

  it('clears the save on a win; keeps a loss as one Undo leaves it, and an Undo of the loss saves the same', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    play(s, 2);
    play(s, 1);
    expect(s.getState().status.kind).toBe('lost');
    expect(readLevelSave()).toMatchObject({ moves: [{ add: 2 }], undone: [{ add: 1 }], at: '2' });
    const onLoss = stored();
    s.getState().undo();
    expect(readLevelSave()).toMatchObject({ moves: [{ add: 2 }], undone: [{ add: 1 }] });
    expect(stored(), 'the very same save').toBe(onLoss);
    play(s, 2);
    play(s, 1);
    expect(s.getState().status.kind).toBe('won');
    expect(stored()).toBe('');
  });

  it('a timer that fires after the level was left writes nothing', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    s.getState().play({ add: 2 });
    clearLevelSave(); // the shell clears the save when the player leaves
    vi.advanceTimersByTime(1000); // the move's animation ends: `busy` changes, nothing else
    expect(stored()).toBe('');
  });

  it('a move that lands after the player left the level writes nothing: no save, no win', () => {
    // As Back to levels is pressed during a move with a tap held for after it: the shell clears the save, and the
    // held tap is acted on as the level's screen fades out (App.tsx, heldTaps.tsx).
    const s = createSession(level);
    let left = false;
    const won: number[] = [];
    keepLevelSaved(s, { onWon: (n) => won.push(n), left: () => left });
    play(s, 2);
    expect(readLevelSave()?.moves).toEqual([{ add: 2 }]);
    left = true;
    clearLevelSave();
    play(s, 2);
    expect(s.getState().moves, 'the session took the move').toHaveLength(2);
    expect(stored(), 'the level left has no save').toBe('');
    playFor(s, 1, 0);
    expect(s.getState().status.kind).toBe('won');
    expect(won, 'a win after leaving is no win of the player').toEqual([]);
    expect(stored()).toBe('');
  });

  it('a move made just before leaving still saves, and its win is still kept', () => {
    const s = createSession(level);
    let left = false;
    const won: number[] = [];
    keepLevelSaved(s, { onWon: (n) => won.push(n), left: () => left });
    play(s, 2);
    play(s, 2);
    playFor(s, 1, 0);
    left = true;
    expect(won, 'kept at the move, before Back').toEqual([3]);
  });

  it('a fresh level with no moves and no hints leaves no entry at all', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    s.getState().restart();
    expect(stored()).toBeNull();
  });

  it('a save of another level is not brought back here, and is left for its own level', () => {
    writeLevelSave(level, { history: [0, 1], moves: [{ add: 1 }], future: [], hintsUsed: 0 });
    expect(resumeLevel(other)).toBeNull();
    expect(savedLevelId()).toBe('add-up');
    expect(resumeLevel(level)?.history).toEqual([0, 1]);
  });

  it('with the app’s copy set, every save and clear reaches it too', () => {
    const copy = new Map<string, string>();
    setBackup({ set: (k, v) => void copy.set(k, v) });
    writeLevelSave(level, { history: [0, 1], moves: [{ add: 1 }], future: [], hintsUsed: 0 });
    expect(copy.get(LEVEL_SAVE_KEY)).toBe(stored());
    clearLevelSave();
    expect(copy.get(LEVEL_SAVE_KEY)).toBe('');
  });
});

describe('a save that can’t be brought back exactly is dropped', () => {
  const good = () => {
    writeLevelSave(level, { history: [0, 1, 2], moves: [{ add: 1 }, { add: 1 }], future: [], hintsUsed: 0 });
    return JSON.parse(stored()!);
  };
  const put = (v: unknown) => local.setItem(LEVEL_SAVE_KEY, typeof v === 'string' ? v : JSON.stringify(v));

  it.each([
    ['text that is not JSON', '{"format":1,"level":"add-up",'],
    ['JSON of the wrong shape', '[1,2,3]'],
    ['null', 'null'],
    ['a missing list of moves', { format: 1, level: 'add-up', start: '0', undone: [], hints: 0, at: '0' }],
    ['a negative hint count', { format: 1, level: 'add-up', start: '0', moves: [{ add: 1 }], undone: [], hints: -1, at: '1' }],
  ])('a corrupt save: %s', (_, v) => {
    put(v);
    expect(readLevelSave()).toBeNull();
    expect(resumeLevel(level)).toBeNull();
  });

  it('a save of an older or newer format', () => {
    put({ ...good(), format: 0 });
    expect(resumeLevel(level)).toBeNull();
    put({ ...good(), format: 2 });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a level whose start changed', () => {
    put({ ...good(), start: '7' });
    expect(resumeLevel(level)).toBeNull();
    expect(stored()).toBe('');
  });

  it('a move the rules no longer offer', () => {
    put({ ...good(), moves: [{ add: 1 }, { add: 9 }], at: '10' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('moves that now lead elsewhere than the state saved (rules changed)', () => {
    put({ ...good(), at: '3' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a save that would open into a lost level (as no version of the game writes)', () => {
    put({ ...good(), moves: [{ add: 1 }, { add: 2 }], at: '3' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a save that would open into a won level', () => {
    put({ ...good(), moves: [{ add: 2 }, { add: 2 }, { add: 1 }], at: '5' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a move made after the level was already over', () => {
    put({ ...good(), moves: [{ add: 1 }, { add: 2 }, { add: 1 }], at: '4' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a redo list that no longer replays drops only the redo list', () => {
    put({ ...good(), undone: [{ add: 9 }] });
    const run = resumeLevel(level)!;
    expect(run.moves).toHaveLength(2);
    expect(run.future).toEqual([]);
  });

  it('a level whose rules throw while replaying', () => {
    const broken = { ...level, rules: { ...rules, apply: () => { throw new Error('boom'); } } } as RiddleLevel<number, Move>;
    expect(resumeFrom(broken, good())).toBeNull();
  });
});

/** Plays a move and lets only `ms` of its animation time pass. */
function playFor(s: ReturnType<typeof createSession<number, Move>>, add: number, ms: number) {
  s.getState().play({ add });
  vi.advanceTimersByTime(ms);
}

describe('a win is kept at its winning move, before the celebration and the card', () => {
  // The celebration: the move's 10 ms, then the level's end delay (400 ms by default) before `ended`, the card.
  it('calls onWon at the winning move itself, with the run\'s stars, long before the card', () => {
    const s = createSession(level);
    const won: number[] = [];
    keepLevelSaved(s, { onWon: (n) => won.push(n) });
    play(s, 2);
    play(s, 2);
    expect(won, 'nothing before the winning move').toEqual([]);
    playFor(s, 1, 0);
    expect(s.getState().status.kind).toBe('won');
    expect(s.getState().ended, 'the card is not up yet').toBe(false);
    expect(won, 'kept at the move: 3 moves, best 3, no hint').toEqual([3]);
    vi.advanceTimersByTime(1000);
    expect(s.getState().ended).toBe(true);
    expect(won, 'and not again when the card comes').toEqual([3]);
  });

  it('keeps the win before the save is cleared, so no moment holds neither', () => {
    const s = createSession(level);
    const order: string[] = [];
    const set = local.setItem.bind(local);
    local.setItem = (k: string, v: string) => {
      order.push(`${k}=${v === '' ? 'cleared' : 'saved'}`);
      set(k, v);
    };
    keepLevelSaved(s, { onWon: () => local.setItem('stars', '3') });
    play(s, 2);
    play(s, 2);
    order.length = 0;
    playFor(s, 1, 0);
    expect(order).toEqual(['stars=saved', `${LEVEL_SAVE_KEY}=cleared`]);
  });

  it('the stars count the hints and the moves, as the card does', () => {
    const s = createSession(level);
    const won: number[] = [];
    keepLevelSaved(s, { onWon: (n) => won.push(n) });
    s.getState().askHint();
    for (const add of [1, 1, 2, 1]) play(s, add);
    expect(won).toEqual([2]);
    const t = createSession(level);
    keepLevelSaved(t, { onWon: (n) => won.push(n) });
    for (const add of [1, 1, 1, 1, 1].slice(0, 2)) play(t, add);
    play(t, 2);
    play(t, 1);
    expect(won).toEqual([2, 2]);
  });

  it('not on a loss, an Undo, a Redo that doesn\'t win, a restart or a hint', () => {
    const s = createSession(level);
    const won: number[] = [];
    keepLevelSaved(s, { onWon: (n) => won.push(n) });
    play(s, 1);
    s.getState().askHint();
    play(s, 2);
    expect(s.getState().status.kind).toBe('lost');
    s.getState().undo();
    s.getState().redo();
    vi.advanceTimersByTime(1000);
    s.getState().undo();
    s.getState().restart();
    expect(won).toEqual([]);
  });

  it('a Redo that wins is a winning move; an Undo of a win and another winning move call it again, with the new stars', () => {
    const s = createSession(level);
    const won: number[] = [];
    keepLevelSaved(s, { onWon: (n) => won.push(n) });
    play(s, 2);
    play(s, 2);
    playFor(s, 1, 0);
    expect(won).toEqual([3]);
    // Taken back in the celebration, before the card: the card never comes for it.
    s.getState().undo();
    vi.advanceTimersByTime(1000);
    expect(s.getState().ended).toBe(false);
    s.getState().redo();
    expect(won).toEqual([3, 3]);
    vi.advanceTimersByTime(1000);
    expect(s.getState().ended).toBe(true);
  });

  it('an onWon that throws never stops the save', () => {
    const s = createSession(level);
    keepLevelSaved(s, {
      onWon: () => {
        throw new Error('storage blocked');
      },
    });
    play(s, 2);
    play(s, 2);
    expect(readLevelSave()).not.toBeNull();
    play(s, 1);
    expect(stored()).toBe('');
  });
});

describe('a loss is kept as one Undo leaves it', () => {
  it('a game closed in the loss, before or on the "Oh no!" card, opens before the losing move, with it to redo', () => {
    for (const wait of [0, 5, 1000]) {
      local.data.clear();
      const s = createSession(level);
      const stop = keepLevelSaved(s);
      play(s, 1);
      s.getState().askHint();
      playFor(s, 2, wait);
      expect(s.getState().status.kind).toBe('lost');
      expect(s.getState().ended).toBe(wait >= 410);
      stop(); // the game is closed here

      const back = createSession(level, resumeLevel(level));
      const st = back.getState();
      expect(st.status.kind).toBe('playing');
      expect(st.history).toEqual([0, 1]);
      expect(st.moves).toEqual([{ add: 1 }]);
      expect(st.future.map((f) => f.state)).toEqual([3]);
      expect(st.hintsUsed, 'the hint still counts against the stars').toBe(1);
      expect(st.ended).toBe(false);
      // Redo plays the loss again, and its card comes.
      st.redo();
      expect(back.getState().status.kind).toBe('lost');
      vi.advanceTimersByTime(1000);
      expect(back.getState().ended).toBe(true);
    }
  });

  it('is the same as the save an Undo on the card writes, also for a loss reached by Redo with more to redo', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    play(s, 1);
    play(s, 1);
    play(s, 2); // 4
    s.getState().undo();
    s.getState().undo();
    s.getState().undo();
    expect(readLevelSave()).toMatchObject({ moves: [], undone: [{ add: 1 }, { add: 1 }, { add: 2 }] });
    const t = createSession(level);
    keepLevelSaved(t);
    play(t, 1);
    play(t, 2); // lost at 3
    t.getState().undo();
    t.getState().undo(); // at 0, redo list: +1, +2
    t.getState().redo(); // at 1, redo list: +2
    vi.advanceTimersByTime(1000);
    t.getState().redo(); // lost by Redo
    expect(t.getState().status.kind).toBe('lost');
    const onLoss = stored();
    expect(readLevelSave()).toMatchObject({ moves: [{ add: 1 }], undone: [{ add: 2 }], at: '1' });
    t.getState().undo();
    expect(stored()).toBe(onLoss);
  });

  it('a loss on the very first move keeps the start, with the losing move to redo', () => {
    const lose = { ...level, rules: { ...rules, status: (x: number) => (x === 2 ? { kind: 'lost' as const, reason: 'two' } : rules.status(x)) } } as RiddleLevel<number, Move>;
    const s = createSession(lose);
    keepLevelSaved(s);
    play(s, 2);
    expect(s.getState().status.kind).toBe('lost');
    expect(readLevelSave()).toMatchObject({ moves: [], undone: [{ add: 2 }], hints: 0, at: '0' });
    const back = createSession(lose, resumeLevel(lose)).getState();
    expect(back.history).toEqual([0]);
    expect(back.future.map((f) => f.state)).toEqual([2]);
  });

  it('Restart and leaving after a loss still clear it', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    play(s, 1);
    play(s, 2);
    expect(savedLevelId()).toBe('add-up');
    s.getState().restart();
    expect(stored()).toBe('');
  });

  it('the save is an ordinary one, of a position in play: a reader that drops lost positions (the launch version\'s) keeps it', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    play(s, 1);
    play(s, 2);
    const save = readLevelSave()!;
    expect(save.format).toBe(1);
    expect(rules.status(Number(save.at)).kind).toBe('playing');
    expect(resumeFrom(level, save)).not.toBeNull();
  });
});

// A level's code comes when it is asked for (apps/web/src/levels.ts): all of it is asked for here, before the tests are listed.
const BUILT = await Promise.all(LEVELS.filter((l) => l.level).map((l) => l.level!.load()));

describe('every level of the game saves and comes back exactly', () => {
  it('has all 35 levels', () => expect(BUILT).toHaveLength(35));

  it.each(BUILT.map((l) => [l.number, l.id, l] as const))('level %i (%s)', (_n, _id, lvl) => {
    const r = lvl.rules as RiddleRules<unknown, unknown>;
    const solution = solve(r)!.moves;
    // Half the way to a win, then one move undone so that the redo list is kept too.
    const made = solution.slice(0, Math.max(1, Math.floor(solution.length / 2)));
    const s = createSession(lvl);
    const stop = keepLevelSaved(s);
    for (const m of made) {
      s.getState().play(m);
      vi.advanceTimersByTime(60_000);
    }
    s.getState().askHint();
    if (made.length > 1) s.getState().undo();
    stop();
    const before = s.getState();
    expect(before.status.kind).toBe('playing');

    // The save passes through text, as on the device.
    const text = local.getItem(LEVEL_SAVE_KEY)!;
    local.setItem(LEVEL_SAVE_KEY, String(text));
    const back = createSession(lvl, resumeLevel(lvl)).getState();
    expect(back.moves.length).toBe(before.moves.length);
    expect(back.history.map((x) => r.key(x))).toEqual(before.history.map((x) => r.key(x)));
    expect(JSON.stringify(back.history[back.history.length - 1])).toBe(JSON.stringify(before.history[before.history.length - 1]));
    expect(back.future.map((f) => r.key(f.state))).toEqual(before.future.map((f) => r.key(f.state)));
    expect(back.hintsUsed).toBe(before.hintsUsed);
    expect(back.status).toEqual(before.status);
    // The run brought back plays on to a win.
    const rest = solve({ ...r, initialState: back.history[back.history.length - 1] })!.moves;
    const again = createSession(lvl, resumeLevel(lvl));
    for (const m of rest) {
      again.getState().play(m);
      vi.advanceTimersByTime(60_000);
    }
    expect(again.getState().status.kind).toBe('won');
  });
});

/** A shortest way to a loss from the start, by the rules' own moves: the moves before it, and the losing move. Null when the level has no loss. */
function wayToLoss(r: RiddleRules<unknown, unknown>, limit = 20000): { before: unknown[]; losing: unknown } | null {
  const seen = new Set([r.key(r.initialState)]);
  const queue: { state: unknown; path: unknown[] }[] = [{ state: r.initialState, path: [] }];
  for (let i = 0; i < queue.length && i < limit; i++) {
    const { state, path } = queue[i];
    for (const m of r.legalMoves(state)) {
      const next = r.apply(state, m);
      const kind = r.status(next).kind;
      if (kind === 'lost') return { before: path, losing: m };
      const k = r.key(next);
      if (kind !== 'playing' || seen.has(k)) continue;
      seen.add(k);
      queue.push({ state: next, path: [...path, m] });
    }
  }
  return null;
}

describe('every level keeps its win at the winning move, and a loss as one Undo leaves it', () => {
  it('finds a loss in the 20 levels that have one', () => {
    const withLoss = BUILT.filter((l) => wayToLoss(l.rules as RiddleRules<unknown, unknown>)).map((l) => l.number);
    expect(withLoss).toEqual([1, 2, 5, 6, 7, 9, 11, 12, 13, 14, 15, 17, 20, 22, 23, 24, 26, 31, 32, 34]);
  });

  it.each(BUILT.map((l) => [l.number, l.id, l] as const))('level %i (%s)', (_n, _id, lvl) => {
    const r = lvl.rules as RiddleRules<unknown, unknown>;
    // The win: the best run, played with no time passing after the last move.
    const solution = solve(r)!.moves;
    const s = createSession(lvl);
    const won: number[] = [];
    keepLevelSaved(s, { onWon: (n) => won.push(n) });
    for (const [i, m] of solution.entries()) {
      if (i === solution.length - 1) expect(won, 'nothing before the winning move').toEqual([]);
      s.getState().play(m);
      if (i < solution.length - 1) vi.advanceTimersByTime(60_000);
    }
    expect(won).toEqual([3]);
    expect(s.getState().ended, 'the card not up yet').toBe(false);
    expect(stored(), 'the save cleared with the win').toBe('');
    vi.advanceTimersByTime(60_000);
    expect(won).toEqual([3]);

    // The loss, where the level has one: closed at once, it comes back as one Undo leaves it.
    local.data.clear();
    const way = wayToLoss(r);
    if (!way) return;
    const t = createSession(lvl);
    keepLevelSaved(t, { onWon: (n) => won.push(n) });
    for (const m of way.before) {
      t.getState().play(m);
      vi.advanceTimersByTime(60_000);
    }
    t.getState().play(way.losing);
    expect(t.getState().status.kind).toBe('lost');
    const text = local.getItem(LEVEL_SAVE_KEY)!;
    const back = createSession(lvl, resumeLevel(lvl)).getState();
    expect(back.status.kind).toBe('playing');
    expect(back.moves.length).toBe(way.before.length);
    expect(back.future).toHaveLength(1);
    expect(JSON.stringify(back.future[0].move)).toBe(JSON.stringify(way.losing));
    // The same as the save of an Undo on the card.
    t.getState().undo();
    expect(local.getItem(LEVEL_SAVE_KEY)).toBe(text);
    back.redo();
    expect(won).toEqual([3]);
  });
});
