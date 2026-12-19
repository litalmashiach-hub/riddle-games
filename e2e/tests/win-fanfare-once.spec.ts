import { LEVELS } from '../levels';
import { expect, musicOff, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * A win asks for the fanfare once.
 *
 * The fanfare is the four rising notes of `sfx.win` (packages/fx/src/sfx.ts): the play screen asks for it when the
 * win card comes (PlayScreen.tsx, through playWhenHeard). A level's scene celebrates the win with pictures only.
 * Levels 16 and 19, and 25 and 28, which use their scenes, used to ask for a copy of their own from the scene a
 * moment after the winning move, so a player heard the whole fanfare twice: with the scene's party, and again
 * with the card, some four seconds later.
 *
 * Every level is won here, as a player wins it: from one move short of the win (set through the `?debug` hook, as
 * back-from-background.spec.ts does), the last move is played, and the test listens until well after the card is
 * up. It counts each start of a sound note and what it plays, and wants exactly one fanfare: its four notes
 * (523, 659, 784 and 1046 Hz, triangle waves) asked for at one instant. The music is off, so none of its notes
 * are counted.
 */

/** The fanfare's notes, in Hz, as sfx.win plays them. */
const FANFARE = [523, 659, 784, 1046];

interface Note {
  at: number;
  type: string;
  freq: number;
}
declare global {
  interface Window {
    __notes: Note[];
  }
}

/** Runs in the page before the game: notes every oscillator's start, its wave and the pitch it was set to. */
function listen() {
  const pitch = new WeakMap<AudioParam, number>();
  const realSet = AudioParam.prototype.setValueAtTime;
  AudioParam.prototype.setValueAtTime = function (this: AudioParam, value: number, time: number) {
    pitch.set(this, value);
    return realSet.call(this, value, time);
  };
  window.__notes = [];
  const realStart = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (this: OscillatorNode, when?: number) {
    window.__notes.push({ at: performance.now(), type: this.type, freq: pitch.get(this.frequency) ?? this.frequency.value });
    return realStart.call(this, when);
  };
}

/** The fanfares among the notes: each four notes of FANFARE, in triangle waves, asked for within 30 ms. */
function fanfares(notes: Note[]): number[] {
  const mine = notes.filter((n) => n.type === 'triangle' && FANFARE.includes(Math.round(n.freq)));
  const out: number[] = [];
  for (const [i, n] of mine.entries()) {
    if (Math.round(n.freq) !== FANFARE[0]) continue;
    const together = mine.slice(i, i + 4).filter((m) => m.at - n.at < 30).map((m) => Math.round(m.freq));
    if (FANFARE.every((f, k) => together[k] === f)) out.push(n.at);
  }
  return out;
}

for (const level of LEVELS) {
  const nn = String(level.number).padStart(2, '0');
  test(`level ${nn} ${level.id}: a win asks for the fanfare once`, async ({ page }, testInfo) => {
    await musicOff(page);
    await page.addInitScript(listen);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    const title = await page.evaluate(() => window.__riddle!.getState().level.title);
    await passRulesCard(page, title);

    // One move short of the win, as if played.
    await page.evaluate((moves) => {
      const store = window.__riddle as any;
      const rules = store.getState().level.rules;
      const history = [rules.initialState];
      for (const m of moves) history.push(rules.apply(history[history.length - 1], m));
      store.setState({ history, moves, future: [], status: rules.status(history[history.length - 1]), hint: null });
    }, level.moves.slice(0, -1));
    await page.waitForTimeout(1500);
    const from = await page.evaluate(() => performance.now());
    await playMove(page, level.moves[level.moves.length - 1], level.moves.length);

    const card = page.getByRole('dialog', { name: 'Solved!' });
    await expect(card).toBeVisible({ timeout: 30_000 });
    const cardAt = await page.evaluate(() => performance.now());
    // Longer than the latest a scene ever celebrated after its card came.
    await page.waitForTimeout(4000);
    const notes = await page.evaluate((t) => window.__notes.filter((n) => n.at >= t), from);
    const heard = fanfares(notes).map((t) => Math.round(t - from));
    await testInfo.attach('fanfares', {
      body: JSON.stringify({ fanfaresAtMsAfterWinningMove: heard, cardSeenAtMs: Math.round(cardAt - from) }, null, 1),
      contentType: 'application/json',
    });
    expect(heard, 'the fanfares asked for, in ms after the winning move').toHaveLength(1);
  });
}
