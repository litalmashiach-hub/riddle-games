import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, SETTINGS_KEY, test, waitForSession } from './fixtures';

/**
 * The background music (packages/fx/src/music.ts), in the built game at a sideways iPhone's size.
 *
 * Nobody listens. The page counts every tone and noise the browser is asked to start, and the test reads the
 * music player that `?debug` hands to the page (`window.__music`): whether it plays, whether its timer runs, and
 * how many notes it has made. "Silent" below means both: the player says it doesn't play, and in a few seconds
 * not one note more is made and no timer turn is taken.
 *
 * The last two tests do listen, in a way: a meter on the browser's sound thread measures how loud the music's
 * own output is, twenty times a second, while a level opens on a slowed and busy page.
 *
 * The fixture's checks hold here too: no request leaves the game's own address, and no page error.
 */

interface MusicView {
  playing: boolean;
  ticking: boolean;
  scene: string;
  piece: string | null;
  notes: number;
  ticks: number;
  starts: number;
  state: string | null;
  /** Seconds of notes planned beyond the sound clock's now. */
  ahead: number;
  /** The sound clock. */
  clock: number;
  /** Times the sound clock overtook the planned notes: holes in the music. */
  ranDry: number;
}
declare global {
  interface Window {
    __music?: {
      playing: boolean;
      ticking: boolean;
      ticks: number;
      currentScene: string;
      musicEngine: {
        notesMade: number;
        ranDry: number;
        piece: { id: string } | null;
        ctx: AudioContext;
        position: { bar: number; at: number; heard: number } | null;
        duckGain: GainNode;
      } | null;
    };
    __meter?: { node: AudioWorkletNode; longestBusy: number };
    __starts: number;
    __setHidden(hidden: boolean): void;
  }
}

/** Runs in the page before the game: counts sound starts, and lets the test hide and show the page. */
function listen() {
  window.__starts = 0;
  for (const proto of [AudioScheduledSourceNode.prototype, OscillatorNode.prototype, AudioBufferSourceNode.prototype]) {
    if (!Object.prototype.hasOwnProperty.call(proto, 'start')) continue;
    const start = proto.start as (this: AudioScheduledSourceNode, ...a: number[]) => void;
    proto.start = function (this: AudioScheduledSourceNode, ...a: number[]) {
      window.__starts++;
      return start.apply(this, a);
    };
  }
  let hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  window.__setHidden = (h: boolean) => {
    hidden = h;
    document.dispatchEvent(new Event('visibilitychange'));
  };
}

const view = (page: Page) =>
  page.evaluate((): MusicView => {
    const m = window.__music!;
    const e = m.musicEngine;
    const clock = e?.ctx.currentTime ?? 0;
    return {
      playing: m.playing,
      ticking: m.ticking,
      scene: m.currentScene,
      piece: e?.piece?.id ?? null,
      notes: e?.notesMade ?? 0,
      ticks: m.ticks,
      starts: window.__starts,
      state: e ? e.ctx.state : null,
      ahead: e?.position ? e.position.at - clock : 0,
      clock,
      ranDry: e?.ranDry ?? 0,
    };
  });

/** Taps a spot of the map that is no button: the page's background, under the header. */
async function tapNothing(page: Page) {
  const spot = await page.evaluate(() => {
    for (let y = 60; y < innerHeight - 10; y += 8) {
      for (let x = 10; x < innerWidth - 10; x += 8) {
        const el = document.elementFromPoint(x, y);
        if (el && !el.closest('button, a, [role="button"], [role="switch"], [role="tab"]')) return { x, y };
      }
    }
    return null;
  });
  expect(spot, 'a spot of the map with no button').not.toBeNull();
  await page.touchscreen.tap(spot!.x, spot!.y);
}

const worldOf = (page: Page) => page.evaluate(() => window.__riddle!.getState().level.world as string);

async function expectPlaying(page: Page, scene = 'map') {
  await expect.poll(async () => (await view(page)).playing, { message: 'the music plays' }).toBe(true);
  await expect.poll(async () => (await view(page)).piece, { message: `the piece is ${scene}` }).toBe(scene);
  const before = await view(page);
  // Notes are made a bar at a time (the slowest piece's bar is 4.4 seconds), by a timer that gets no turn
  // while a level's scene is built: seconds on a quiet machine, many more on a busy one. So this waits for the
  // next notes themselves, for as long as they take, and not for a fixed time. The music has no hole in it
  // meanwhile if the sound clock runs and has not reached the end of the planned notes, which is asked first
  // and last, with the count of holes.
  expect(before.state).toBe('running');
  expect(before.ahead, 'notes are planned ahead of the sound clock').toBeGreaterThan(0);
  await expect.poll(async () => (await view(page)).notes, { message: 'it goes on making notes', timeout: 60_000 }).toBeGreaterThan(before.notes);
  const after = await view(page);
  expect(after.piece).toBe(scene);
  expect(after.state).toBe('running');
  expect(after.clock, 'the sound clock runs').toBeGreaterThan(before.clock);
  expect(after.ahead, 'notes are planned ahead of the sound clock').toBeGreaterThan(0);
  expect(after.ranDry, 'the sound clock never overtook the planned notes').toBe(before.ranDry);
}

async function expectSilent(page: Page, what: string) {
  await expect.poll(async () => (await view(page)).playing, { message: `${what}: the music stops` }).toBe(false);
  const before = await view(page);
  expect(before.ticking, `${what}: no timer runs`).toBe(false);
  await page.waitForTimeout(3000);
  const after = await view(page);
  expect(after.notes, `${what}: no note is made`).toBe(before.notes);
  expect(after.ticks, `${what}: no timer turn is taken`).toBe(before.ticks);
  expect(after.starts, `${what}: no sound at all is started`).toBe(before.starts);
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(!/^iphone(-small)?-landscape$/.test(testInfo.project.name), 'the website build, at the sideways iPhone sizes');
  await page.addInitScript(listen);
});

test('the music starts only after the first tap, on the map piece, and goes on to a level\'s world', async ({ page }) => {
  await page.goto('?debug');
  await expect(page.getByRole('button', { name: /^Level 1:/ })).toBeVisible();
  await page.waitForTimeout(3000);
  const untouched = await view(page);
  expect(untouched, 'before any touch: no context, no timer, no note').toMatchObject({ playing: false, ticking: false, notes: 0, starts: 0, state: null });

  await tapNothing(page);
  await expectPlaying(page, 'map');

  // A level opened from the map: its world's piece fades in, and back on the map the map's piece.
  const first = LEVELS[0];
  await page.getByRole('button', { name: new RegExp(`^Level ${first.number}:`) }).tap();
  await waitForSession(page, first.id);
  await expectPlaying(page, await worldOf(page));
  await page.goBack();
  await expectPlaying(page, 'map');

  // A level of another world, opened by its address: a fresh page, so the music waits for a touch again.
  const other = LEVELS[LEVELS.length - 1];
  await page.goto(`?debug&all&quality=low#/level/${other.id}`);
  await waitForSession(page, other.id);
  const otherWorld = await worldOf(page);
  expect(otherWorld, 'the last level is of another world than the first').not.toBe('meadow');
  await page.waitForTimeout(1500);
  expect((await view(page)).notes, 'no music before the first touch').toBe(0);
  // A key that isn't a real act of the player's (Shift alone) starts nothing; the tap on the rules card does.
  await page.keyboard.press('Shift');
  await page.waitForTimeout(1500);
  expect((await view(page)).notes, 'no music after Shift alone').toBe(0);
  await passRulesCard(page, other.title);
  await expectPlaying(page, otherWorld);
});

test('Sound off silences the music too; on again, it comes back', async ({ page }) => {
  await page.goto('?debug');
  await tapNothing(page);
  await expectPlaying(page);
  await page.getByRole('button', { name: 'Sound', pressed: true }).tap();
  await expectSilent(page, 'Sound off');
  await page.getByRole('button', { name: 'Sound', pressed: false }).tap();
  await expectPlaying(page);
});

test('Music off in About & settings silences it, and is remembered after a reload', async ({ page }) => {
  await page.goto('?debug');
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await expectPlaying(page);
  const music = page.getByRole('switch', { name: 'Music' });
  await expect(music).toHaveAttribute('aria-checked', 'true');
  await music.tap();
  await expect(music).toHaveAttribute('aria-checked', 'false');
  await expectSilent(page, 'Music off');
  // The effects still sound: the switches' own click.
  const starts = (await view(page)).starts;
  await page.getByRole('switch', { name: 'HD graphics' }).tap();
  await expect.poll(async () => (await view(page)).starts, { message: 'a tap still clicks with Music off' }).toBeGreaterThan(starts);
  await page.getByRole('switch', { name: 'HD graphics' }).tap();
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), SETTINGS_KEY)).toMatchObject({ sound: true, music: false });

  // A fresh start: still off, also after a touch.
  await page.goto('about:blank');
  await page.goto('?debug#/about');
  await expect(music).toHaveAttribute('aria-checked', 'false');
  await tapNothing(page);
  await expectSilent(page, 'Music off after a reload');

  await music.tap();
  await expect(music).toHaveAttribute('aria-checked', 'true');
  await expectPlaying(page);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), SETTINGS_KEY)).toMatchObject({ music: true });
});

test('a hidden page stops the music and its timer; shown again, it comes back', async ({ page }) => {
  await page.goto('?debug');
  await tapNothing(page);
  await expectPlaying(page);
  await page.evaluate(() => window.__setHidden(true));
  await expectSilent(page, 'hidden');
  await page.evaluate(() => window.__setHidden(false));
  await expectPlaying(page);
});

/**
 * A level opening on a slow phone. The page's main thread is slowed four times, and on top of that held busy
 * for six seconds from the moment the level opens: in all, longer than the unfixed music had notes for (a second
 * and a half to four seconds), and about what a test browser slowed eight times showed (7.8 seconds without a
 * timer turn). The music's notes are planned twelve seconds ahead on the sound clock, so it must play through.
 *
 * What is measured is sound, not the count of notes: an AudioWorklet, on the browser's sound thread, takes the
 * music's own output (after its fades and dips) and keeps its level for every twentieth of a second.
 * The music plays at about -38 dBFS; silence is below -100.
 */
const BUSY_MS = 6000;
const SLOWDOWN = 4;
/** Below this, the music has thinned to the tails of old notes or stopped. Its quietest passage is near -47. */
const THIN_DB = -55;

async function startMeter(page: Page) {
  await page.evaluate(async () => {
    const e = window.__music!.musicEngine!;
    const code = `registerProcessor('meter', class extends AudioWorkletProcessor {
      constructor() { super(); this.sum = 0; this.n = 0; this.rows = []; this.port.onmessage = () => this.port.postMessage(this.rows); }
      process(inputs) {
        const ch = inputs[0] && inputs[0][0];
        if (ch) for (let i = 0; i < ch.length; i++) this.sum += ch[i] * ch[i];
        this.n += 128;
        if (this.n >= sampleRate / 20) { this.rows.push([currentTime, Math.sqrt(this.sum / this.n)]); this.sum = 0; this.n = 0; }
        return true;
      }
    });`;
    await e.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    const node = new AudioWorkletNode(e.ctx, 'meter', { numberOfOutputs: 0 });
    e.duckGain.connect(node);
    const meter = (window.__meter = { node, longestBusy: 0 });
    // How long the main thread was held without a turn: the test shows that the page really was busy.
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      meter.longestBusy = Math.max(meter.longestBusy, now - last);
      last = now;
    }, 20);
  });
}

/** The page is held busy for BUSY_MS as soon as `when` is true: a stand-in for a slower phone building the scene. */
async function busyWhen(page: Page, when: 'the level opens' | 'the piece changes') {
  await page.evaluate(
    ([ms, when]) => {
      const scene = window.__music!.currentScene;
      const level = window.__riddle?.getState().level.id;
      const id = setInterval(() => {
        const now = when === 'the piece changes' ? window.__music!.currentScene !== scene : location.hash.startsWith('#/level/') && window.__riddle?.getState().level.id !== level;
        if (!now) return;
        clearInterval(id);
        const end = performance.now() + (ms as number);
        while (performance.now() < end);
      }, 5);
    },
    [BUSY_MS, when] as const,
  );
}

/** The music's level in dBFS for every twentieth of a second since `from` on the sound clock. */
async function heardSince(page: Page, from: number) {
  const rows = await page.evaluate(
    () =>
      new Promise<[number, number][]>((done) => {
        const port = window.__meter!.node.port;
        port.onmessage = (e) => done(e.data);
        port.postMessage(0);
      }),
  );
  return rows.filter(([t]) => t >= from).map(([t, rms]) => ({ t: t - from, db: rms > 0 ? 20 * Math.log10(rms) : -200 }));
}

/** The longest stretch, in seconds, in which the music was thinner than THIN_DB. */
function longestThin(rows: { t: number; db: number }[]) {
  let longest = 0;
  let since: number | null = null;
  for (const r of rows) {
    if (r.db >= THIN_DB) since = null;
    else {
      since ??= r.t;
      longest = Math.max(longest, r.t - since + 0.05);
    }
  }
  return longest;
}

async function slowDown(page: Page, rate: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return () => cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
}

/** Waits until `seconds` of the sound clock have passed since `from`, and the page takes turns again. */
async function soundClockPast(page: Page, from: number, seconds: number) {
  await expect.poll(async () => (await view(page)).clock - from, { message: `${seconds} s of sound since the level opened`, timeout: 120_000 }).toBeGreaterThan(seconds);
}

test('a level of the same world opens on a slow, busy page: the music plays through, never thin', async ({ page }, testInfo) => {
  const [first, second] = LEVELS;
  await page.goto(`?debug&all&quality=low#/level/${first.id}`);
  await waitForSession(page, first.id);
  await passRulesCard(page, first.title);
  await expectPlaying(page, 'meadow');
  await startMeter(page);
  // The three-second fade-in is over when the music is at its level.
  await expect.poll(async () => (await heardSince(page, 0)).at(-1)?.db ?? -200, { message: 'the music has faded in' }).toBeGreaterThan(-45);

  const restore = await slowDown(page, SLOWDOWN);
  await busyWhen(page, 'the level opens');
  const start = await view(page);
  await page.evaluate((id) => void (location.hash = `#/level/${id}`), second.id);
  await waitForSession(page, second.id);
  await soundClockPast(page, start.clock, BUSY_MS / 1000 + 6);
  await restore();

  const end = await view(page);
  const busy = await page.evaluate(() => window.__meter!.longestBusy);
  const rows = await heardSince(page, start.clock);
  const lowest = Math.min(...rows.map((r) => r.db));
  testInfo.annotations.push({ type: 'measured', description: `main thread held ${(busy / 1000).toFixed(1)} s; planned ${start.ahead.toFixed(1)} s ahead when the level opened; lowest level ${lowest.toFixed(0)} dBFS over ${rows.at(-1)!.t.toFixed(1)} s` });
  expect(busy, 'the page really was busy for about six seconds on end').toBeGreaterThan(BUSY_MS - 500);
  expect(end.piece, 'the same world, the same piece').toBe('meadow');
  expect(end.ranDry, 'the sound clock never overtook the planned notes').toBe(start.ranDry);
  expect(lowest, `the music's level never fell under ${THIN_DB} dBFS`).toBeGreaterThan(THIN_DB);
});

test('a level opens from the map on a slow, busy page: the world\'s piece comes in under the cross-fade, and plays through', async ({ page }, testInfo) => {
  await page.goto('?debug');
  await tapNothing(page);
  await expectPlaying(page, 'map');
  await startMeter(page);
  await expect.poll(async () => (await heardSince(page, 0)).at(-1)?.db ?? -200, { message: 'the music has faded in' }).toBeGreaterThan(-45);

  const restore = await slowDown(page, SLOWDOWN);
  await busyWhen(page, 'the piece changes');
  const start = await view(page);
  const first = LEVELS[0];
  await page.getByRole('button', { name: new RegExp(`^Level ${first.number}:`) }).tap({ noWaitAfter: true });
  await waitForSession(page, first.id);
  await soundClockPast(page, start.clock, BUSY_MS / 1000 + 8);
  await restore();

  const end = await view(page);
  const busy = await page.evaluate(() => window.__meter!.longestBusy);
  const rows = await heardSince(page, start.clock);
  const thin = longestThin(rows);
  testInfo.annotations.push({ type: 'measured', description: `main thread held ${(busy / 1000).toFixed(1)} s; longest stretch under ${THIN_DB} dBFS ${thin.toFixed(2)} s over ${rows.at(-1)!.t.toFixed(1)} s` });
  expect(busy, 'the page really was busy for about six seconds on end').toBeGreaterThan(BUSY_MS - 500);
  expect(end.piece).toBe('meadow');
  expect(end.ranDry, 'the sound clock never overtook the planned notes').toBe(start.ranDry);
  // Between the two pieces the music dips for a moment, by design: the old one fades out as the new one fades
  // in, under the tap's own dip. With no notes planned for the new piece, the dip would last the busy spell.
  expect(thin, 'only the cross-fade\'s own dip, not a hole as long as the busy spell').toBeLessThan(3);
});
