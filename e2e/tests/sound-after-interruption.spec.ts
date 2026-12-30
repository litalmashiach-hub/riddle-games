import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, musicOff, passRulesCard, test, waitForSession } from './fixtures';

/**
 * Music and sounds after an iPhone interrupts them while the game is shown, or while it is away: a phone call,
 * Siri, an alarm or a timer. The built game, in level 1, at a sideways iPhone's size, with the Sound and Music
 * switches as a player left them.
 *
 * Chromium cannot be interrupted, so the page gets a stand-in for what WebKit does, from WebKit's own tests
 * (LayoutTests/webaudio/audiocontext-state-interrupted.html) and AudioContext::mayResumePlayback:
 *
 * - An interruption stops every running engine: its clock stands still and it says "interrupted". While the
 *   call or the alarm holds the sound, the page cannot take it back: resume() changes nothing.
 * - When it ends, the system either lets the sound go on (the engine runs again by itself), or does not: the
 *   engine is then left "suspended", and runs only if the page asks it to resume ("running AudioContexts will
 *   not resume after an interruption ends"). Which of the two an iPhone does depends on what interrupted, and
 *   only a device shows it, so both are played here.
 * - Some interruptions end with no word to the page at all (the engine stays "interrupted" until the page asks
 *   it to resume, which then ends it).
 *
 * The page is shown and hidden as the system does it (visibilityState and visibilitychange). Nobody listens:
 * "the music plays" is the game's music player saying so while it makes new notes on a running engine whose
 * clock goes on, and "a tap is heard" is the Hint button's click started on a running engine and left connected.
 * See also back-from-background.spec.ts (late sounds on a return) and music.spec.ts (a short interruption).
 */

interface Iphone {
  /** The call or alarm begins: every running engine stops, and says "interrupted". */
  interrupt(): void;
  /** It ends. `goOn`: the system lets the sound go on. Else the engines are left "suspended". */
  end(goOn: boolean): void;
  /** It is over, but nobody tells the page: the engines say "interrupted" until the page asks them to resume. */
  release(): void;
  setHidden(hidden: boolean): void;
  /** The game's engines, as they are. */
  engines(): string[];
  /** Hint button clicks so far: started, and still connected while their engine runs. */
  clicks: { connected: boolean; ctx: AudioContext }[];
}
declare global {
  interface Window {
    __iphone: Iphone;
  }
}

/** Runs in the page before the game starts. */
function standIn() {
  let hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });

  const contexts: AudioContext[] = [];
  const interrupted = new Set<BaseAudioContext>();
  let held = false;
  const realState = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!.get as (this: BaseAudioContext) => string;
  const realResume = AudioContext.prototype.resume;
  const realSuspend = AudioContext.prototype.suspend;
  const Real = window.AudioContext;
  window.AudioContext = class extends Real {
    constructor(options?: AudioContextOptions) {
      super(options);
      contexts.push(this);
    }
  };
  Object.defineProperty(BaseAudioContext.prototype, 'state', {
    configurable: true,
    get(this: BaseAudioContext) {
      return interrupted.has(this) ? 'interrupted' : realState.call(this);
    },
  });
  AudioContext.prototype.resume = function (this: AudioContext) {
    // While the call holds the sound, the page cannot have it back.
    if (interrupted.has(this) && held) return Promise.resolve();
    interrupted.delete(this);
    return realResume.call(this);
  };
  const tell = (c: BaseAudioContext) => c.dispatchEvent(new Event('statechange'));

  // The Hint button's click: a sound started in the handling of a click, on the play screen's Hint button.
  const clicks: Iphone['clicks'] = [];
  type Tracked = AudioScheduledSourceNode & { __outs?: number };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (this: Tracked, ...args: unknown[]) {
    this.__outs = (this.__outs ?? 0) + 1;
    return (connect as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof AudioNode.prototype.connect;
  const disconnect = AudioNode.prototype.disconnect;
  AudioNode.prototype.disconnect = function (this: Tracked, ...args: unknown[]) {
    if (args.length === 0) this.__outs = 0;
    return (disconnect as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof AudioNode.prototype.disconnect;
  for (const proto of [AudioScheduledSourceNode.prototype, OscillatorNode.prototype, AudioBufferSourceNode.prototype]) {
    if (!Object.prototype.hasOwnProperty.call(proto, 'start')) continue;
    const start = proto.start as (this: Tracked, ...a: number[]) => void;
    proto.start = function (this: Tracked, ...a: number[]) {
      const result = start.apply(this, a);
      const e = (window as unknown as { event?: Event }).event;
      const target = e?.target as Element | null | undefined;
      if (e?.type === 'click' && target?.closest?.('button[aria-label="Hint"]')) {
        const node = this;
        clicks.push({
          get connected() {
            return (node.__outs ?? 0) > 0;
          },
          ctx: this.context as AudioContext,
        });
      }
      return result;
    };
  }

  window.__iphone = {
    clicks,
    interrupt() {
      held = true;
      for (const c of contexts) {
        if (realState.call(c) !== 'running') continue;
        interrupted.add(c);
        void realSuspend.call(c).then(() => tell(c));
        tell(c);
      }
    },
    end(goOn) {
      held = false;
      const were = contexts.filter((c) => interrupted.has(c));
      interrupted.clear();
      for (const c of were) {
        if (goOn) void realResume.call(c);
        else tell(c);
      }
    },
    release() {
      held = false;
    },
    setHidden(h) {
      hidden = h;
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    },
    engines: () => contexts.map((c) => c.state as string),
  };
}

interface Sound {
  playing: boolean;
  notes: number;
  state: string | null;
  clock: number;
}
const sound = (page: Page) =>
  page.evaluate((): Sound => {
    const m = (window as unknown as { __music?: { playing: boolean; musicEngine: { notesMade: number; ctx: AudioContext } | null } }).__music;
    const e = m?.musicEngine;
    return { playing: !!m?.playing, notes: e?.notesMade ?? 0, state: e ? (e.ctx.state as string) : null, clock: e?.ctx.currentTime ?? 0 };
  });

const level = LEVELS[0];

async function openLevel(page: Page) {
  await page.goto(`?debug&all&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  // The tap on the rules card is the player's first: it lets sound start.
  await passRulesCard(page, level.title);
}

/** The music plays: the player says so, on a running engine whose clock goes on, and it makes new notes. */
async function expectMusic(page: Page, what: string, timeout = 15_000) {
  await expect.poll(async () => (await sound(page)).playing, { message: `${what}: the music plays`, timeout }).toBe(true);
  const before = await sound(page);
  expect(before.state, `${what}: on a running engine`).toBe('running');
  await expect.poll(async () => (await sound(page)).notes, { message: `${what}: it makes new notes`, timeout: 30_000 }).toBeGreaterThan(before.notes);
  const after = await sound(page);
  expect(after.clock, `${what}: the sound clock goes on`).toBeGreaterThan(before.clock);
}

/** No music: not one note more in a few seconds. */
async function expectNoMusic(page: Page, what: string) {
  await expect.poll(async () => (await sound(page)).playing, { message: `${what}: no music` }).toBe(false);
  const before = await sound(page);
  await page.waitForTimeout(2500);
  expect((await sound(page)).notes, `${what}: no note is made`).toBe(before.notes);
}

const hint = (page: Page) => page.locator('button[aria-label="Hint"]:visible').first();

/** Taps Hint, and says whether its click is heard: started, left connected, on an engine that then runs. */
async function tapIsHeard(page: Page, what: string) {
  const before = await page.evaluate(() => window.__iphone.clicks.length);
  await hint(page).tap();
  await expect.poll(() => page.evaluate(() => window.__iphone.clicks.length), { message: `${what}: the tap asks for its click` }).toBeGreaterThan(before);
  await expect
    .poll(
      () =>
        page.evaluate((from) => {
          const c = window.__iphone.clicks[from];
          return c.connected && c.ctx.state === 'running';
        }, before),
      { message: `${what}: the tap's click is heard, on a running engine`, timeout: 5000 },
    )
    .toBe(true);
}

/** Taps Hint with Sound off: no click is asked for. */
async function tapIsSilent(page: Page, what: string) {
  const before = await page.evaluate(() => window.__iphone.clicks.length);
  await hint(page).tap();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__iphone.clicks.length), `${what}: Sound off, the tap makes no sound`).toBe(before);
}

/** A call while the game is shown: the music stops at once, and the call ends after a moment. */
async function call(page: Page, goOn: boolean) {
  await page.evaluate(() => window.__iphone.interrupt());
  await expect.poll(async () => (await sound(page)).playing, { message: 'during the call: the music stops' }).toBe(false);
  await page.waitForTimeout(2000);
  await page.evaluate((g) => window.__iphone.end(g), goOn);
}

/**
 * Away and back, the usual order on an iPhone: the sound is interrupted, then the page is hidden. The call is over
 * while the game is away: with no word to the page, or, with `leftSuspended`, with the engine left "suspended".
 */
async function awayAndBack(page: Page, leftSuspended = false) {
  await page.evaluate(() => {
    window.__iphone.interrupt();
    window.__iphone.setHidden(true);
  });
  await page.waitForTimeout(1500);
  await page.evaluate((s) => (s ? window.__iphone.end(false) : window.__iphone.release()), leftSuspended);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__iphone.setHidden(false));
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'the website build, at a sideways iPhone size');
  await page.addInitScript(standIn);
});

test.describe('Sound and Music on', () => {
  test.beforeEach(async ({ page }) => {
    await openLevel(page);
    await expectMusic(page, 'before');
  });

  test('a call that ends and lets the sound go on: music and taps are back, with no touch', async ({ page }) => {
    await call(page, true);
    await expectMusic(page, 'after the call');
    await tapIsHeard(page, 'after the call');
  });

  test('a call that ends and leaves the engine suspended: music and taps are back, with no touch', async ({ page }) => {
    await call(page, false);
    // The player has not touched the screen since the call: the game asks the engine to resume by itself.
    await expectMusic(page, 'after the call, before any touch');
    await tapIsHeard(page, 'after the call');
  });

  test('an interruption that ends with no word to the page: the next tap brings everything back', async ({ page }) => {
    await page.evaluate(() => window.__iphone.interrupt());
    await expect.poll(async () => (await sound(page)).playing, { message: 'interrupted: the music stops' }).toBe(false);
    await page.evaluate(() => window.__iphone.release());
    await tapIsHeard(page, 'the first tap after');
    await expectMusic(page, 'after the first tap');
  });

  test('away during a call, and back: music and taps are back, with no touch', async ({ page }) => {
    await awayAndBack(page);
    await expectMusic(page, 'back, before any touch');
    await tapIsHeard(page, 'back');
  });

  test('away during a call that ends while away, leaving the engine suspended, and back: music is back with no touch', async ({ page }) => {
    await awayAndBack(page, true);
    await expectMusic(page, 'back, before any touch');
    await tapIsHeard(page, 'back');
  });
});

test.describe('Music off', () => {
  test.beforeEach(async ({ page }) => {
    await musicOff(page);
    await openLevel(page);
    await tapIsHeard(page, 'before');
    await expectNoMusic(page, 'before');
  });

  test('stays off after a call that leaves the engine suspended, and taps are heard', async ({ page }) => {
    await call(page, false);
    await expect.poll(() => page.evaluate(() => window.__iphone.engines().join()), { message: 'after the call: the engine runs again' }).toBe('running');
    await expectNoMusic(page, 'after the call');
    await tapIsHeard(page, 'after the call');
    await expectNoMusic(page, 'after the call and a tap');
  });

  test('stays off after a time away, and taps are heard', async ({ page }) => {
    await awayAndBack(page);
    await expectNoMusic(page, 'back');
    await tapIsHeard(page, 'back');
    await expectNoMusic(page, 'back, after a tap');
  });
});

test.describe('Sound off', () => {
  test.beforeEach(async ({ page }) => {
    await openLevel(page);
    await expectMusic(page, 'before');
    await page.getByRole('button', { name: 'Sound', pressed: true }).tap();
    await expectNoMusic(page, 'Sound off');
  });

  test('stays off after a call and a time away, and comes back when turned on', async ({ page }) => {
    await call(page, false);
    await expectNoMusic(page, 'after the call');
    await tapIsSilent(page, 'after the call');
    await awayAndBack(page);
    await expectNoMusic(page, 'back');
    await tapIsSilent(page, 'back');
    await page.getByRole('button', { name: 'Sound', pressed: false }).tap();
    await expectMusic(page, 'Sound on again');
    await tapIsHeard(page, 'Sound on again');
  });
});
