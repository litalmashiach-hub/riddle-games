import { createSession, guideLearned } from '@riddle/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import level from './index';
import { rules, type Move, type State } from './rules';
import { GUIDE_STEPS } from './Scene';

const guide = level.guide!;
const start = rules.initialState;
const after = (...moves: Move[]) => moves.reduce<State>((s, m) => rules.apply(s, m), start);

describe("level 1's first-play guide", () => {
  afterEach(() => vi.useRealTimers());

  it('rings the wolf at the start, with nothing in the boat', () => {
    expect(guide.stepFor(start, null)).toEqual(GUIDE_STEPS.wolf);
    expect(GUIDE_STEPS.wolf.say).toBe('Tap the wolf');
  });

  it("tells a VoiceOver player the moves list's own button for the first move, not to tap", () => {
    // The button's name as the moves list makes it (apps/web/src/movesList.ts): moveLabel where the level has one, else the hint's words.
    const buttonName = (m: Move) => (rules.moveLabel ? rules.moveLabel(m, start) : rules.describeMove(m, start));
    expect(GUIDE_STEPS.wolf.spoken).toBe(buttonName({ passenger: 'wolf' }));
    expect(GUIDE_STEPS.wolf.spoken).not.toMatch(/tap/i);
  });

  it('rings the boat once the wolf is in it', () => {
    expect(guide.stepFor(start, 'wolf')).toEqual(GUIDE_STEPS.boat);
    expect(GUIDE_STEPS.boat.say).toBe('Tap the boat');
  });

  it('with a sheep in the boat, says how to take it out, and rings it there, not the wolf', () => {
    for (const sheep of ['sheepA', 'sheepB']) {
      const step = guide.stepFor(start, sheep)!;
      expect(step.say).toBe('Take it out');
      expect(step.say).not.toMatch(/wolf/);
      expect(step.at).not.toEqual(GUIDE_STEPS.wolf.at);
    }
    // The sheep sits in the boat, at its near end: inside the boat's own ring, far from the sheep's place on the bank.
    const [x, , z] = GUIDE_STEPS.sheepOut.at;
    const [bx, , bz] = GUIDE_STEPS.boat.at;
    expect(Math.hypot(x - bx, z - bz)).toBeLessThan(GUIDE_STEPS.boat.radius);
    expect(x).toBeLessThan(bx);
  });

  it('takes the sheep back out to the wolf again', () => {
    expect(guide.stepFor(start, 'sheepA')).toEqual(GUIDE_STEPS.sheepOut);
    expect(guide.stepFor(start, null)).toEqual(GUIDE_STEPS.wolf);
  });

  it('shows nothing once the boat has left the opening position', () => {
    expect(guide.stepFor(after({ passenger: 'wolf' }), null)).toBeNull();
    expect(guide.stepFor(after({ passenger: null }), null)).toBeNull();
    expect(guide.stepFor(after({ passenger: 'sheepA' }), null)).toBeNull();
    // Back at the start after crossing alone and back: shown again.
    expect(guide.stepFor(after({ passenger: null }, { passenger: null }), null)).toEqual(GUIDE_STEPS.wolf);
  });

  it('is learned by the wolf crossing first, and by nothing else', () => {
    expect(guide.learned({ passenger: 'wolf' }, start)).toBe(true);
    expect(guide.learned({ passenger: 'sheepA' }, start)).toBe(false);
    expect(guide.learned({ passenger: 'sheepB' }, start)).toBe(false);
    expect(guide.learned({ passenger: null }, start)).toBe(false);
    // The wolf rowed back over, from elsewhere, is not the first crossing.
    expect(guide.learned({ passenger: 'wolf' }, after({ passenger: 'wolf' }))).toBe(false);
  });

  it('in a real session: an early loss and Undo, or a Restart, leaves it unlearned and back on the wolf', () => {
    vi.useFakeTimers();
    const session = createSession(level, null);
    const at = () => session.getState();
    const now = () => at().history[at().history.length - 1];

    at().play({ passenger: 'sheepA' });
    expect(rules.status(now()).kind).toBe('lost');
    expect(guide.stepFor(now(), null)).toBeNull();
    at().undo();
    expect(guideLearned(guide, at().moves, at().history)).toBe(false);
    expect(guide.stepFor(now(), null)).toEqual(GUIDE_STEPS.wolf);

    at().play({ passenger: 'sheepB' });
    at().restart();
    expect(guideLearned(guide, at().moves, at().history)).toBe(false);
    expect(guide.stepFor(now(), null)).toEqual(GUIDE_STEPS.wolf);

    // The good crossing: learned. (The play screen then turns the guide off for good, Undo or not.)
    at().play({ passenger: 'wolf' });
    expect(guideLearned(guide, at().moves, at().history)).toBe(true);
  });
});
