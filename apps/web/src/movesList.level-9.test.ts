import { solve, type RiddleRules } from '@riddle/engine';
import bridgeFive from '@riddle/level-09-bridge-five';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 9, Bridge of Five (see movesList.level-5.test.ts for the four-explorer bridge). Levels
 * open in order, so this is the list a VoiceOver player needs to get past level 9 at all. A sighted player sees
 * who stands on which island, where the lantern is, the lantern's clock, and each traveller's time label; the
 * line said after each crossing carries the first three, and the list's "Map" each traveller's pace. These tests
 * hold the words by hand, check in every position that a listener who knows only the rules card rebuilds the
 * puzzle from the words and foresees each button's outcome from its name, and win the level from the words alone.
 */

type Side = 'L' | 'R';
type Traveller = 'zip' | 'mira' | 'bo' | 'elm' | 'tuk';
interface State {
  pos: Record<Traveller, Side>;
  lantern: Side;
  time: number;
}
type Move = { walkers: Traveller[] };

const level = bridgeFive;
const r = level.rules as unknown as RiddleRules<State, Move>;
const labels = (s: State) => moveChoices(r, s).map((c) => c.label);
const TRAVELLERS: Traveller[] = ['zip', 'mira', 'bo', 'elm', 'tuk'];
// The scene's own buttons ("Cross, 3 minutes", "Cross back, …", a time label "Zip, 1 minute") and the bottom bar's.
const SCENE_WORDS = /^(Cross|Undo|Redo|Restart|Hint|Zip,|Mira,|Bo,|Granny Elm,|Tuk,)/;

/** Every position the level can reach, and the ends one move past the playing ones. */
function positions() {
  const seen = new Set<string>();
  const playing: State[] = [];
  const ended: State[] = [];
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

// ---- A listener: what a player can know from the words and the rules card alone. ----

/** The rules card: 30 minutes of lantern, two on the bridge at most, a pair at the slower pace. */
const CARD = { lantern: 30, bridge: 2 };
const NAMES = ['Zip', 'Mira', 'Bo', 'Granny Elm', 'Tuk'];

/** The map's lines → each traveller's pace, by name. */
function paces(map: string[]): Map<string, number> {
  const out = new Map<string, number>();
  expect(map.length).toBe(NAMES.length + 1);
  for (const line of map.slice(0, -1)) {
    const m = line.match(/^(.+) crosses in (\d+) minutes?\.$/);
    expect(m, line).not.toBeNull();
    out.set(m![1], Number(m![2]));
  }
  expect(map[map.length - 1]).toBe("Two who walk together go at the slower one's pace.");
  expect([...out.keys()].sort()).toEqual([...NAMES].sort());
  return out;
}

/** "the lantern, Zip and Mira" → the names in it, and whether the lantern is there. */
function heard(words: string): { lantern: boolean; who: string[] } {
  if (words === 'nobody') return { lantern: false, who: [] };
  const parts = words.replace(/ and /g, ', ').split(', ');
  let lantern = false;
  const who: string[] = [];
  for (const p of parts) {
    if (p === 'the lantern') lantern = true;
    else if (NAMES.includes(p)) who.push(p);
    else throw new Error(`a listener can't tell what "${p}" is, in "${words}"`);
  }
  return { lantern, who };
}

/** The line said after a crossing → where the lantern is, who is on the near island, and the clock. */
function islands(line: string): { lanternNear: boolean; near: string[]; time: number } {
  const m = line.match(/^Near island: (.+)\. Far island: (.+)\. Lantern time: (\d+) of 30 minutes\.$/);
  if (!m) throw new Error(`not a state line: ${line}`);
  const near = heard(m[1]);
  const far = heard(m[2]);
  expect(near.lantern !== far.lantern, `the lantern is on one island: ${line}`).toBe(true);
  expect([...near.who, ...far.who].sort(), `every traveller once: ${line}`).toEqual([...NAMES].sort());
  return { lanternNear: near.lantern, near: near.who.sort(), time: Number(m[3]) };
}

/** "Send Granny Elm and Tuk across, 12 minutes" → who walks, which way, and the minutes it says. */
function walk(label: string): { who: string[]; across: boolean; minutes: number } {
  const m = label.match(/^Send (.+) (across|back), (\d+) minutes?$/);
  if (!m) throw new Error(`not a crossing: ${label}`);
  return { who: heard(m[1]).who, across: m[2] === 'across', minutes: Number(m[3]) };
}

/** What a listener foresees a button does, from the line, the map and the button's name alone. */
function foresee(line: string, pace: Map<string, number>, label: string) {
  const now = islands(line);
  const go = walk(label);
  const from = now.lanternNear ? now.near : NAMES.filter((n) => !now.near.includes(n));
  expect(go.across, `${label}: across from the near island, back from the far one`).toBe(now.lanternNear);
  for (const w of go.who) expect(from, `${label}: ${w} is where the lantern is`).toContain(w);
  expect(go.who.length).toBeGreaterThanOrEqual(1);
  expect(go.who.length).toBeLessThanOrEqual(CARD.bridge);
  // The minutes on the button are the ones the map and the card give: the slower walker's pace.
  expect(go.minutes, label).toBe(Math.max(...go.who.map((w) => pace.get(w)!)));
  const near = (now.lanternNear ? now.near.filter((n) => !go.who.includes(n)) : [...now.near, ...go.who]).sort();
  const time = now.time + go.minutes;
  return { near, lanternNear: !now.lanternNear, time, lost: time > CARD.lantern, won: near.length === 0 && time <= CARD.lantern };
}

const nearOf = (s: State) => TRAVELLERS.filter((t) => s.pos[t] === 'L').map((t) => NAMES[TRAVELLERS.indexOf(t)]).sort();

const START = 'Near island: the lantern, Zip, Mira, Bo, Granny Elm and Tuk. Far island: nobody. Lantern time: 0 of 30 minutes.';

describe('the moves list (level 9)', () => {
  it('says who is on each island, where the lantern is, and the lantern clock, and the map each pace', () => {
    expect(r.describeState!(r.initialState)).toBe(START);
    expect(r.describeMap!(r.initialState)).toEqual([
      'Zip crosses in 1 minute.',
      'Mira crosses in 3 minutes.',
      'Bo crosses in 6 minutes.',
      'Granny Elm crosses in 8 minutes.',
      'Tuk crosses in 12 minutes.',
      "Two who walk together go at the slower one's pace.",
    ]);
  });

  it('names every crossing at the start by who walks and how long it takes', () => {
    expect(labels(r.initialState)).toEqual([
      'Send Zip and Mira across, 3 minutes',
      'Send Zip and Bo across, 6 minutes',
      'Send Zip and Granny Elm across, 8 minutes',
      'Send Zip and Tuk across, 12 minutes',
      'Send Mira and Bo across, 6 minutes',
      'Send Mira and Granny Elm across, 8 minutes',
      'Send Mira and Tuk across, 12 minutes',
      'Send Bo and Granny Elm across, 8 minutes',
      'Send Bo and Tuk across, 12 minutes',
      'Send Granny Elm and Tuk across, 12 minutes',
      'Send Zip across, 1 minute',
      'Send Mira across, 3 minutes',
      'Send Bo across, 6 minutes',
      'Send Granny Elm across, 8 minutes',
      'Send Tuk across, 12 minutes',
    ]);
  });

  it('in every position, a listener rebuilds the puzzle from the words, and foresees what each button does', () => {
    const { playing, ended } = positions();
    expect(playing.length).toBeGreaterThan(50);
    expect(ended.length).toBeGreaterThan(0);
    const lines = new Set<string>();
    for (const s of playing) {
      const line = r.describeState!(s);
      expect(line.length, line).toBeLessThanOrEqual(115);
      expect(line).not.toMatch(/undefined|NaN/);
      lines.add(line);
      const pace = paces(r.describeMap!(s));
      // The line alone gives the position: the lantern, who is on which island, and the minutes burned.
      const now = islands(line);
      expect(now.lanternNear).toBe(s.lantern === 'L');
      expect(now.near).toEqual(nearOf(s));
      expect(now.time).toBe(s.time);
      const l = labels(s);
      expect(l.length).toBeGreaterThan(0);
      expect(new Set(l).size, l.join(' | ')).toBe(l.length);
      for (const c of moveChoices(r, s)) {
        expect(c.label).not.toMatch(SCENE_WORDS);
        const next = r.apply(s, c.move);
        const guess = foresee(line, pace, c.label);
        expect(guess.near, `${line} → ${c.label}`).toEqual(nearOf(next));
        expect(guess.time, `${line} → ${c.label}`).toBe(next.time);
        expect(guess.lost, `${line} → ${c.label}: lost?`).toBe(r.status(next).kind === 'lost');
        expect(guess.won, `${line} → ${c.label}: won?`).toBe(r.status(next).kind === 'won');
      }
    }
    // Two different positions never sound the same.
    expect(lines.size).toBe(playing.length);
    for (const s of ended) {
      const st = r.status(s);
      const said = spokenState(r, s, st, 7, level.moveNoun);
      if (st.kind === 'won') expect(said).toBe('Solved in 7 crossings!');
      else {
        // The loss card gives the minutes; the line says only where everyone was left.
        expect(said).not.toMatch(/Lantern time|minutes/);
        expect(said).toMatch(/^Near island: .+\. Far island: .+\.$/);
      }
    }
  });

  it('a listener wins it from the words alone: the first line, the map, the buttons\' names, and the rules card', () => {
    // A search over what the listener hears, never over the rules' own states.
    type Heard = { line: string; path: string[]; state: State };
    const pace = paces(r.describeMap!(r.initialState));
    const start: Heard = { line: r.describeState!(r.initialState), path: [], state: r.initialState };
    const seen = new Set([start.line]);
    const todo = [start];
    let won: string[] | null = null;
    while (todo.length && !won) {
      const h = todo.shift()!;
      for (const c of moveChoices(r, h.state)) {
        const guess = foresee(h.line, pace, c.label);
        if (guess.lost) continue;
        if (guess.won) {
          won = [...h.path, c.label];
          break;
        }
        const next = r.apply(h.state, c.move);
        const line = r.describeState!(next);
        if (seen.has(line)) continue;
        seen.add(line);
        todo.push({ line, path: [...h.path, c.label], state: next });
      }
    }
    expect(won).not.toBeNull();
    expect(won!.length).toBe(level.bestMoves);
    // And the rules agree: the listener's plan wins.
    let s = r.initialState;
    for (const name of won!) s = r.apply(s, moveChoices(r, s).find((c) => c.label === name)!.move);
    expect(r.status(s).kind).toBe('won');
  });

  it('wins in 29 minutes by the buttons, every line as written out by hand, and a loss says where everyone was left', () => {
    const plan: [string, string][] = [
      ['Send Zip and Mira across, 3 minutes', 'Near island: Bo, Granny Elm and Tuk. Far island: the lantern, Zip and Mira. Lantern time: 3 of 30 minutes.'],
      ['Send Zip back, 1 minute', 'Near island: the lantern, Zip, Bo, Granny Elm and Tuk. Far island: Mira. Lantern time: 4 of 30 minutes.'],
      ['Send Granny Elm and Tuk across, 12 minutes', 'Near island: Zip and Bo. Far island: the lantern, Mira, Granny Elm and Tuk. Lantern time: 16 of 30 minutes.'],
      ['Send Mira back, 3 minutes', 'Near island: the lantern, Zip, Mira and Bo. Far island: Granny Elm and Tuk. Lantern time: 19 of 30 minutes.'],
      ['Send Zip and Mira across, 3 minutes', 'Near island: Bo. Far island: the lantern, Zip, Mira, Granny Elm and Tuk. Lantern time: 22 of 30 minutes.'],
      ['Send Zip back, 1 minute', 'Near island: the lantern, Zip and Bo. Far island: Mira, Granny Elm and Tuk. Lantern time: 23 of 30 minutes.'],
      ['Send Zip and Bo across, 6 minutes', 'Solved in 7 crossings!'],
    ];
    let s = r.initialState;
    for (const [i, [name, after]] of plan.entries()) {
      const pick = moveChoices(r, s).find((c) => c.label === name);
      expect(pick, `a button "${name}" at crossing ${i + 1}; there are: ${labels(s).join(' | ')}`).toBeDefined();
      s = r.apply(s, pick!.move);
      expect(spokenState(r, s, r.status(s), i + 1, level.moveNoun)).toBe(after);
    }
    expect(s.time).toBe(29);
    expect(r.status(s).kind).toBe('won');

    // Zip walks everyone over one by one: 12 + 1 + 8 + 1 + 6 + 1 + 3 = 32 minutes, two past the lantern.
    const lose = [
      'Send Zip and Tuk across, 12 minutes',
      'Send Zip back, 1 minute',
      'Send Zip and Granny Elm across, 8 minutes',
      'Send Zip back, 1 minute',
      'Send Zip and Bo across, 6 minutes',
      'Send Zip back, 1 minute',
      'Send Zip and Mira across, 3 minutes',
    ];
    s = r.initialState;
    for (const name of lose) s = r.apply(s, moveChoices(r, s).find((c) => c.label === name)!.move);
    expect(r.status(s).kind).toBe('lost');
    expect(spokenState(r, s, r.status(s), 7, level.moveNoun)).toBe('Near island: nobody. Far island: the lantern, Zip, Mira, Bo, Granny Elm and Tuk.');
  });

  it("the solver's winning moves are all on the list", () => {
    let state = r.initialState;
    for (const m of solve(r)!.moves) {
      const pick = moveChoices(r, state).find((c) => r.key(r.apply(state, c.move)) === r.key(r.apply(state, m)));
      expect(pick).toBeDefined();
      state = r.apply(state, pick!.move);
    }
    expect(r.status(state).kind).toBe('won');
  });

  it("says the hint in its button's words", () => {
    expect(r.describeMove({ walkers: ['zip', 'mira'] }, r.initialState)).toBe('Send Zip and Mira across, 3 minutes');
  });
});
