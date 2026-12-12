import { solve, type RiddleRules } from '@riddle/engine';
import bridgeAndTorch from '@riddle/level-05-bridge-and-torch';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 5, Bridge and Torch (see movesList.test.ts for level 1). Levels open in order, so this is
 * the list a VoiceOver player needs to get past level 5 at all. The words say all a sighted player sees: who stands
 * on which side, where the torch is, the torch clock, and what each crossing costs.
 */

const level = bridgeAndTorch;
const r = level.rules as RiddleRules<any, any>;
const labels = (s: unknown) => moveChoices(r, s).map((c) => c.label);

/** Plays the level by its button names alone and returns what the live region says after each one. */
function playByLabels(names: string[]): string[] {
  let state = r.initialState;
  return names.map((name, i) => {
    const pick = moveChoices(r, state).find((c) => c.label === name);
    expect(pick, `a button "${name}" at move ${i + 1}; there are: ${labels(state).join(' | ')}`).toBeDefined();
    state = r.apply(state, pick!.move);
    return spokenState(r, state, r.status(state), i + 1, level.moveNoun);
  });
}

/** Every position the level can reach, and the ends one move past the playing ones. */
function positions() {
  const seen = new Set<string>();
  const playing: unknown[] = [];
  const ended: unknown[] = [];
  const todo = [r.initialState];
  while (todo.length) {
    const s = todo.pop()!;
    if (seen.has(r.key(s))) continue;
    seen.add(r.key(s));
    if (r.status(s).kind !== 'playing') ended.push(s);
    else {
      playing.push(s);
      for (const m of r.legalMoves(s)) todo.push(r.apply(s, m));
    }
  }
  return { playing, ended };
}

const NEAR_ALL = 'Near side: the torch, Pip, Juno, Bram and Grandpa Mo. Temple side: nobody.';

describe('the moves list (level 5)', () => {
  it('says who is on each side, where the torch is, and the torch clock', () => {
    expect(r.describeState!(r.initialState)).toBe(`${NEAR_ALL} Torch time: 0 of 17 minutes.`);
  });

  it('names every crossing at the start by who walks and how long it takes', () => {
    expect(labels(r.initialState)).toEqual([
      'Send Pip and Juno across, 2 minutes',
      'Send Pip and Bram across, 5 minutes',
      'Send Pip and Grandpa Mo across, 10 minutes',
      'Send Pip across, 1 minute',
      'Send Juno and Bram across, 5 minutes',
      'Send Juno and Grandpa Mo across, 10 minutes',
      'Send Juno across, 2 minutes',
      'Send Bram and Grandpa Mo across, 10 minutes',
      'Send Bram across, 5 minutes',
      'Send Grandpa Mo across, 10 minutes',
    ]);
  });

  it('wins in 17 minutes by the buttons alone, with every line written out by hand', () => {
    expect(
      playByLabels(['Send Pip and Juno across, 2 minutes', 'Send Pip back, 1 minute', 'Send Bram and Grandpa Mo across, 10 minutes', 'Send Juno back, 2 minutes', 'Send Pip and Juno across, 2 minutes']),
    ).toEqual([
      'Near side: Bram and Grandpa Mo. Temple side: the torch, Pip and Juno. Torch time: 2 of 17 minutes.',
      'Near side: the torch, Pip, Bram and Grandpa Mo. Temple side: Juno. Torch time: 3 of 17 minutes.',
      'Near side: Pip. Temple side: the torch, Juno, Bram and Grandpa Mo. Torch time: 13 of 17 minutes.',
      'Near side: the torch, Pip and Juno. Temple side: Bram and Grandpa Mo. Torch time: 15 of 17 minutes.',
      'Solved in 5 crossings!',
    ]);
  });

  it('a loss says where everyone was left, not the loss card\'s minutes', () => {
    const said = playByLabels(['Send Pip and Grandpa Mo across, 10 minutes', 'Send Pip back, 1 minute', 'Send Pip and Bram across, 5 minutes', 'Send Pip back, 1 minute', 'Send Pip and Juno across, 2 minutes']);
    expect(said[3]).toBe('Near side: the torch, Pip and Juno. Temple side: Bram and Grandpa Mo. Torch time: 17 of 17 minutes.');
    expect(said[4]).toBe('Near side: nobody. Temple side: the torch, Pip, Juno, Bram and Grandpa Mo.');
  });

  it('every button, in every position, has words of its own, unlike the scene\'s and the bar\'s buttons', () => {
    const { playing, ended } = positions();
    expect(playing.length).toBeGreaterThan(20);
    expect(ended.length).toBeGreaterThan(0);
    for (const s of playing) {
      const l = labels(s);
      expect(l.length).toBeGreaterThan(0);
      expect(new Set(l).size, l.join(' | ')).toBe(l.length);
      // The scene's name tags ("Pip, 1 minute"), its "Cross" button and the bottom bar.
      for (const name of l) expect(name).toMatch(/^Send (Pip|Juno|Bram|Grandpa Mo)( and (Juno|Bram|Grandpa Mo))? (across|back), (1 minute|\d+ minutes)$/);
      const said = spokenState(r, s, r.status(s), 1, level.moveNoun);
      expect(said.length, said).toBeLessThanOrEqual(110);
      expect(said).not.toMatch(/undefined|NaN/);
    }
    for (const s of ended) {
      const st = r.status(s);
      const said = spokenState(r, s, st, 5, level.moveNoun);
      if (st.kind === 'won') expect(said).toBe('Solved in 5 crossings!');
      else {
        expect(said).not.toMatch(/Torch time|minutes/);
        expect(said).toBe(r.describeState!(s));
      }
    }
  });

  it('the solver\'s winning moves are all on the list', () => {
    let state = r.initialState;
    for (const m of solve(r)!.moves) {
      const pick = moveChoices(r, state).find((c) => r.key(r.apply(state, c.move)) === r.key(r.apply(state, m)));
      expect(pick).toBeDefined();
      state = r.apply(state, pick!.move);
    }
    expect(r.status(state).kind).toBe('won');
  });

  it('says the hint in its button\'s words', () => {
    expect(r.describeMove({ walkers: ['pip', 'juno'] }, r.initialState)).toBe('Send Pip and Juno across, 2 minutes');
  });
});
