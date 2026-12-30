import { LEVELS } from '../levels';
import { levelRules } from '../loss-paths';
import { expect, musicOff, passRulesCard, playMove, test, waitForSession } from './fixtures';

/**
 * Moonbeam Mirrors (17) and Moonbeam Maze (26): an Undo of the first turn is as quiet as any other Undo.
 *
 * Taking back the first turn, the scene grows the beam again from the lantern, quickly (Scene.tsx). The flowers on
 * it lit again without their chime, as after every Undo, but each crystal that the growing beam reached pinged, a
 * tenth to a third of a second after the Undo: on an iPhone in the Safari engine's check, and here once the frames
 * come at a phone's pace. A Restart grows the beam from the lantern too, and keeps its chimes, as when the level
 * opens: a new start, not a move taken back.
 *
 * The frames are what makes it: a crystal pings on the frame on which the beam first reaches it, and a page drawn in
 * software here gets so few frames that the beam is often back in full by the next one, unheard. So the page's
 * clock is held, and stepped 16 ms at a time (60 frames a second) from just before the tap until the beam is back.
 *
 * Nobody listens: the page notes each sound started, what asked for it, and whether it reached anything (the game's
 * sound code disconnects a sound that must not be heard, soundLife.ts). The music is off.
 */

interface Sound {
  at: number;
  name: string;
  heard: boolean;
}
declare global {
  interface Window {
    __sounds: Sound[];
  }
}

/** Runs in the page before the game: notes each sound started, with the game's functions that asked for it. */
function listen() {
  type Node = AudioNode & { __outs?: number };
  const sounds: Sound[] = (window.__sounds = []);
  const realConnect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
  const realDisconnect = AudioNode.prototype.disconnect as (this: AudioNode, ...args: unknown[]) => unknown;
  AudioNode.prototype.connect = function (this: Node, ...args: unknown[]) {
    this.__outs = (this.__outs ?? 0) + 1;
    return realConnect.apply(this, args);
  } as typeof AudioNode.prototype.connect;
  AudioNode.prototype.disconnect = function (this: Node, ...args: unknown[]) {
    this.__outs = args.length === 0 ? 0 : Math.max(0, (this.__outs ?? 1) - 1);
    return realDisconnect.apply(this, args);
  } as typeof AudioNode.prototype.disconnect;
  for (const proto of [AudioScheduledSourceNode.prototype, AudioBufferSourceNode.prototype, OscillatorNode.prototype, ConstantSourceNode.prototype]) {
    if (!Object.prototype.hasOwnProperty.call(proto, 'start')) continue;
    const start = proto.start as (this: Node, ...args: number[]) => void;
    proto.start = function (this: Node, ...args: number[]) {
      const name = (new Error().stack ?? '')
        .split('\n')
        .slice(2, 9)
        .map((l) => l.match(/at (?:async )?(?:Object\.)?([\w$.<>]+)(?: \[as \w+\])? \(/)?.[1])
        .filter((n): n is string => !!n && n.length > 2 && !/\.start$/.test(n))
        .join('<');
      // The game's own wrapper (soundLife.ts) has run by now: it disconnects a sound that must not be heard.
      sounds.push({ at: performance.now(), name: name || '?', heard: (this.__outs ?? 0) > 0 });
      return start.apply(this, args);
    };
  }
}

/** The beam's chimes, by the level's sound functions (levels/17-moonbeam-mirrors/src/audio.ts). */
const CHIME = /(^|<)(ping|bloom)(<|$)/;

for (const id of ['moonbeam-mirrors', 'moonbeam-maze']) {
  const level = LEVELS.find((l) => l.id === id)!;
  const nn = String(level.number).padStart(2, '0');

  for (const action of ['Undo', 'Restart'] as const) {
    test(`level ${nn} ${id}: ${action} of the first turn ${action === 'Undo' ? 'puts the beam back without a chime' : 'grows the beam again with its chimes'}`, async ({ page }, testInfo) => {
      const rules = await levelRules(level.dir);
      const first = rules.legalMoves(rules.initialState).find((m) => rules.status(rules.apply(rules.initialState, m)).kind === 'playing');
      // A first turn that leaves the beam on a crystal, so that a regrow from the lantern has one to ping.
      expect(first, 'a first turn that keeps the level going').toBeTruthy();

      await page.clock.install();
      await page.addInitScript(listen);
      await musicOff(page);
      await page.goto(`?debug&quality=low#/level/${id}`);
      await waitForSession(page, id);
      await passRulesCard(page, level.title);
      // The camera's opening glide and the opening beam.
      await page.waitForTimeout(4000);
      await playMove(page, first, 1);
      await page.waitForTimeout(3000);

      const button = page.getByRole('button', { name: action, exact: true }).first();
      const box = (await button.boundingBox())!;
      // From here the page's clock moves only as the test steps it: 16 ms a frame.
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 250);
      const from = await page.evaluate(() => window.__sounds.length);
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length), `the tap on ${action} took the turn back`).toBe(0);
      for (let i = 0; i < 90; i++) {
        await page.clock.runFor(16);
        // The scene's work between frames (its effects) runs on the real clock.
        await page.waitForTimeout(5);
      }
      await page.clock.resume();
      await page.waitForTimeout(500);

      const after = await page.evaluate((n) => window.__sounds.slice(n), from);
      const chimes = after.filter((s) => s.heard && CHIME.test(s.name)).map((s) => s.name);
      await testInfo.attach('sounds', { body: JSON.stringify(after, null, 1), contentType: 'application/json' });

      if (action === 'Undo') expect(chimes, 'chimes heard after the Undo of the first turn').toEqual([]);
      // The opening beam of every Moonbeam layout bounces off a crystal: the Restart's regrow pings it.
      else expect(chimes.some((n) => /(^|<)ping(<|$)/.test(n)), `the Restart's regrow pings its crystals (heard: ${JSON.stringify(chimes)})`).toBe(true);
    });
  }
}
