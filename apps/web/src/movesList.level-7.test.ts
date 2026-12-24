import { solve, type RiddleRules } from '@riddle/engine';
import jealousCouples from '@riddle/level-07-jealous-couples';
import { BIRDS, nameOf, type Move, type State } from '@riddle/level-07-jealous-couples/rules';
import { describe, expect, it } from 'vitest';
import { moveChoices, moveGroups, spokenState } from './movesList';

/**
 * The moves list on level 7, Three Jealous Couples (see movesList.test.ts for level 1). It has up to 21 buttons in
 * a position (six birds, one or two to a flight), so the words carry it all: the line said after each flight names
 * who is on each island and where the balloon is, and each button names who flies. These tests hold the words by
 * hand, check in every position that a listener who knows only the rules card can rebuild the puzzle from the
 * line and foresee each button's outcome from its name, and win the level from the words alone.
 */

const r = jealousCouples.rules as RiddleRules<State, Move>;
const labels = (s: State) => moveChoices(r, s).map((c) => c.label);
// The scene's own buttons ("Fly over", "Fly back") and the bottom bar's: a moves-list button must not start like one.
const SCENE_WORDS = /^(Fly|Undo|Redo|Restart|Hint)\b/;

/** Every position the level can reach while it is still being played. */
function positions(): State[] {
  const seen = new Map<string, State>();
  const todo = [r.initialState];
  while (todo.length) {
    const s = todo.pop()!;
    if (seen.has(r.key(s)) || r.status(s).kind !== 'playing') continue;
    seen.set(r.key(s), s);
    for (const m of r.legalMoves(s)) todo.push(r.apply(s, m));
  }
  return [...seen.values()];
}

// ---- A listener: what a player can know from the words and the rules card alone. ----

const COUPLES = ['Coral', 'Teal', 'Plum'];
/** "Mr Coral", "Mrs Teal": a bird as the listener knows it, by its name. */
type Name = string;
const ALL: Name[] = COUPLES.flatMap((c) => [`Mr ${c}`, `Mrs ${c}`]);

/** "the balloon, the Coral couple and Mrs Teal" → the names in it, and whether the balloon is there. */
function heard(words: string): { balloon: boolean; who: Name[] } {
  if (words === 'nobody') return { balloon: false, who: [] };
  const parts = words.replace(/ and /g, ', ').split(', ');
  let balloon = false;
  const who: Name[] = [];
  for (const p of parts) {
    if (p === 'the balloon') balloon = true;
    else if (p === 'all three couples') who.push(...ALL);
    else if (/^the (\w+) couple$/.test(p)) {
      const c = p.match(/^the (\w+) couple$/)![1];
      who.push(`Mr ${c}`, `Mrs ${c}`);
    } else if (/^Mrs? (Coral|Teal|Plum)$/.test(p)) who.push(p);
    else throw new Error(`a listener can't tell what "${p}" is, in "${words}"`);
  }
  return { balloon, who };
}

/** The line said after a flight → where the balloon is and who is on the near island. */
function island(line: string): { balloonNear: boolean; near: Name[]; far: Name[] } {
  const m = line.match(/^Near island: (.+)\. Far island: (.+)\.$/);
  if (!m) throw new Error(`not a state line: ${line}`);
  const near = heard(m[1]);
  const far = heard(m[2]);
  expect(near.balloon !== far.balloon, `the balloon is on one island: ${line}`).toBe(true);
  expect([...near.who, ...far.who].sort(), `every bird once: ${line}`).toEqual([...ALL].sort());
  return { balloonNear: near.balloon, near: near.who, far: far.who };
}

/** "Send Mr Coral and Mrs Teal over" → who flies, and which way. */
function riders(label: string): { who: Name[]; over: boolean } {
  const m = label.match(/^Send (.+) (over|back)$/);
  if (!m) throw new Error(`not a flight: ${label}`);
  return { who: heard(m[1]).who, over: m[2] === 'over' };
}

/** The rules card's jealousy rule, as a listener applies it: a lady with another gent, her own gent away. */
const jealous = (group: Name[]) =>
  COUPLES.some((c) => group.includes(`Mrs ${c}`) && !group.includes(`Mr ${c}`) && group.some((b) => b.startsWith('Mr ') && b !== `Mr ${c}`));

/** What a listener foresees a button does, from the line and the button's name alone. */
function foresee(line: string, label: string): { near: Name[]; lost: boolean; won: boolean } {
  const now = island(line);
  const fly = riders(label);
  const from = now.balloonNear ? now.near : now.far;
  expect(fly.over, `${label}: over from the near island, back from the far one`).toBe(now.balloonNear);
  for (const b of fly.who) expect(from, `${label}: ${b} is where the balloon is`).toContain(b);
  expect(fly.who.length).toBeGreaterThanOrEqual(1);
  expect(fly.who.length).toBeLessThanOrEqual(2);
  const near = now.balloonNear ? now.near.filter((b) => !fly.who.includes(b)) : [...now.near, ...fly.who];
  const far = ALL.filter((b) => !near.includes(b));
  return { near: near.sort(), lost: jealous(fly.who) || jealous(near) || jealous(far), won: near.length === 0 };
}

const near = (s: State) => BIRDS.filter((b) => s.at[b] === 'L').map(nameOf).sort();

describe('the moves list (level 7)', () => {
  it('says who is on each island, couples as one, and where the balloon is', () => {
    expect(r.describeState!(r.initialState)).toBe('Near island: the balloon and all three couples. Far island: nobody.');
    const s = r.apply(r.initialState, { riders: ['g0', 'l0'] });
    expect(r.describeState!(s)).toBe('Near island: the Teal couple and the Plum couple. Far island: the balloon and the Coral couple.');
    const t = r.apply(s, { riders: ['g0'] });
    expect(r.describeState!(t)).toBe('Near island: the balloon, the Teal couple, the Plum couple and Mr Coral. Far island: Mrs Coral.');
  });

  it('names each flight by who flies, and never like the scene\'s "Fly over" button', () => {
    // Grouped, so a VoiceOver player can jump by heading: one bird, then each couple, then two of different couples.
    expect(moveGroups(moveChoices(r, r.initialState)).map((g) => [g.name, g.choices.map((c) => c.label)])).toEqual([
      [
        'One bird flies',
        ['Send Mr Coral over', 'Send Mrs Coral over', 'Send Mr Teal over', 'Send Mrs Teal over', 'Send Mr Plum over', 'Send Mrs Plum over'],
      ],
      ['A couple flies', ['Send the Coral couple over', 'Send the Teal couple over', 'Send the Plum couple over']],
      [
        'Two of different couples fly',
        [
          'Send Mr Coral and Mr Teal over',
          'Send Mr Coral and Mrs Teal over',
          'Send Mr Coral and Mr Plum over',
          'Send Mr Coral and Mrs Plum over',
          'Send Mrs Coral and Mr Teal over',
          'Send Mrs Coral and Mrs Teal over',
          'Send Mrs Coral and Mr Plum over',
          'Send Mrs Coral and Mrs Plum over',
          'Send Mr Teal and Mr Plum over',
          'Send Mr Teal and Mrs Plum over',
          'Send Mrs Teal and Mr Plum over',
          'Send Mrs Teal and Mrs Plum over',
        ],
      ],
    ]);
    const s = r.apply(r.initialState, { riders: ['g0', 'l0'] });
    expect(labels(s)).toEqual(['Send Mr Coral back', 'Send Mrs Coral back', 'Send the Coral couple back']);
  });

  it('in every position, each button sits in the group its words name, every group once, in order', () => {
    const ORDER = ['One bird flies', 'A couple flies', 'Two of different couples fly'];
    for (const s of positions()) {
      const groups = moveGroups(moveChoices(r, s));
      const names = groups.map((g) => g.name!);
      expect(new Set(names).size, names.join(' | ')).toBe(names.length);
      expect(names, names.join(' | ')).toEqual(ORDER.filter((n) => names.includes(n)));
      for (const g of groups)
        for (const c of g.choices) {
          const { who } = riders(c.label);
          const want = who.length === 1 ? ORDER[0] : who[0].replace(/^Mrs? /, '') === who[1].replace(/^Mrs? /, '') ? ORDER[1] : ORDER[2];
          expect(g.name, c.label).toBe(want);
        }
    }
  });

  it('in every position, a listener rebuilds the puzzle from the line, and foresees what each button does', () => {
    const all = positions();
    expect(all.length).toBeGreaterThan(10);
    const lines = new Set<string>();
    for (const s of all) {
      const line = r.describeState!(s);
      expect(line.length, line).toBeLessThanOrEqual(110);
      lines.add(line);
      // The line alone gives the position: the balloon, and who is on which island.
      const heardNow = island(line);
      expect(heardNow.balloonNear).toBe(s.balloon === 'L');
      expect(heardNow.near.sort()).toEqual(near(s));
      const l = labels(s);
      expect(new Set(l).size, l.join(' | ')).toBe(l.length);
      for (const c of moveChoices(r, s)) {
        expect(c.label).not.toMatch(SCENE_WORDS);
        const next = r.apply(s, c.move);
        const guess = foresee(line, c.label);
        expect(guess.near, `${line} → ${c.label}`).toEqual(near(next));
        expect(guess.lost, `${line} → ${c.label}: lost?`).toBe(r.status(next).kind === 'lost');
        expect(guess.won, `${line} → ${c.label}: won?`).toBe(r.status(next).kind === 'won');
      }
    }
    // Two different positions never sound the same.
    expect(lines.size).toBe(all.length);
  });

  it('a listener wins it from the words alone: the first line, the buttons\' names, and the rules card', () => {
    // A search over what the listener hears, never over the rules' own states.
    type Heard = { line: string; path: string[]; state: State };
    const start: Heard = { line: r.describeState!(r.initialState), path: [], state: r.initialState };
    const seen = new Set([start.line]);
    const todo = [start];
    let won: string[] | null = null;
    while (todo.length && !won) {
      const h = todo.shift()!;
      for (const c of moveChoices(r, h.state)) {
        const guess = foresee(h.line, c.label);
        if (guess.lost) continue;
        if (guess.won) {
          won = [...h.path, c.label];
          break;
        }
        // The game then says the next line; the listener goes on from what it hears.
        const next = r.apply(h.state, c.move);
        const line = r.describeState!(next);
        if (seen.has(line)) continue;
        seen.add(line);
        todo.push({ line, path: [...h.path, c.label], state: next });
      }
    }
    expect(won).not.toBeNull();
    expect(won!.length).toBe(jealousCouples.bestMoves);
    expect(solve(r)!.moves.length).toBe(jealousCouples.bestMoves);
  });

  it('wins by the buttons, every line as written out by hand, and a loss says where everyone was left', () => {
    const plan: [string, string][] = [
      ['Send the Coral couple over', 'Near island: the Teal couple and the Plum couple. Far island: the balloon and the Coral couple.'],
      ['Send Mr Coral back', 'Near island: the balloon, the Teal couple, the Plum couple and Mr Coral. Far island: Mrs Coral.'],
      ['Send Mrs Teal and Mrs Plum over', 'Near island: Mr Coral, Mr Teal and Mr Plum. Far island: the balloon, Mrs Coral, Mrs Teal and Mrs Plum.'],
      ['Send Mrs Coral back', 'Near island: the balloon, the Coral couple, Mr Teal and Mr Plum. Far island: Mrs Teal and Mrs Plum.'],
      ['Send Mr Teal and Mr Plum over', 'Near island: the Coral couple. Far island: the balloon, the Teal couple and the Plum couple.'],
      ['Send the Teal couple back', 'Near island: the balloon, the Coral couple and the Teal couple. Far island: the Plum couple.'],
      ['Send Mr Coral and Mr Teal over', 'Near island: Mrs Coral and Mrs Teal. Far island: the balloon, the Plum couple, Mr Coral and Mr Teal.'],
      ['Send Mrs Plum back', 'Near island: the balloon, Mrs Coral, Mrs Teal and Mrs Plum. Far island: Mr Coral, Mr Teal and Mr Plum.'],
      ['Send Mrs Coral and Mrs Teal over', 'Near island: Mrs Plum. Far island: the balloon, the Coral couple, the Teal couple and Mr Plum.'],
      ['Send Mrs Coral back', 'Near island: the balloon, Mrs Coral and Mrs Plum. Far island: the Teal couple, Mr Coral and Mr Plum.'],
      ['Send Mrs Coral and Mrs Plum over', 'Solved in 11 flights!'],
    ];
    let s = r.initialState;
    for (const [i, [name, after]] of plan.entries()) {
      const pick = moveChoices(r, s).find((c) => c.label === name);
      expect(pick, `a button "${name}" at flight ${i + 1}`).toBeDefined();
      s = r.apply(s, pick!.move);
      expect(spokenState(r, s, r.status(s), i + 1, 'flights')).toBe(after);
    }
    expect(r.status(s).kind).toBe('won');

    // Mrs Coral flies with Mr Teal: jealousy in the basket.
    const lost = r.apply(r.initialState, moveChoices(r, r.initialState).find((c) => c.label === 'Send Mrs Coral and Mr Teal over')!.move);
    expect(r.status(lost).kind).toBe('lost');
    expect(spokenState(r, lost, r.status(lost), 1, 'flights')).toBe(
      'Near island: the Plum couple, Mr Coral and Mrs Teal. Far island: the balloon, Mrs Coral and Mr Teal.',
    );
  });
});
