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
 * The tests after those do listen, in a way: a meter on the browser's sound thread measures how loud the
 * music's own output is, twenty times a second. Two open a level on a slowed and busy page. The last ones
 * listen for two things that must not be heard: a piece that was given up before it began (out of a level to
 * the map, and into a level of another world at once), and a long silence after an interruption so short that
 * the music's timer never sees it.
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
        /** The run of a piece that plays, or played last. */
        run: { piece: { id: string }; gain: GainNode; stopped: boolean; planned: { at: number }[] } | null;
      } | null;
      setScene(scene: string): void;
      soundCut(ctx?: BaseAudioContext): void;
      look(): void;
    };
    __meter?: { node: AudioWorkletNode; longestBusy: number };
    /** The map's piece that was given up before it began: its own meter, and when what happened on the sound clock. */
    __givenUp?: { node: AudioWorkletNode; plannedAt: number; beginsAt: number; givenUpAt: number | null; stopped: () => boolean };
    __starts: number;
    __setHidden(hidden: boolean): void;
    /** The music's sound engine says "interrupted" for `ms`, then runs again by itself. Resolves with the sound clock at its end. */
    __blink(ms: number): Promise<{ over: number; lasted: number }>;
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
  // A stand-in for a short interruption (an alarm, a call that is refused at once): the engine says
  // "interrupted", the page is told by a statechange, and `ms` later it runs again by itself and the page is
  // told again, as iOS does. With 0 both happen in one go, between two turns of any timer.
  const interrupted = new Set<BaseAudioContext>();
  const realState = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!.get as (this: BaseAudioContext) => string;
  Object.defineProperty(BaseAudioContext.prototype, 'state', {
    configurable: true,
    get(this: BaseAudioContext) {
      return interrupted.has(this) ? 'interrupted' : realState.call(this);
    },
  });
  window.__blink = (ms: number) =>
    new Promise((done) => {
      const ctx = window.__music!.musicEngine!.ctx;
      const began = performance.now();
      const end = () => {
        interrupted.delete(ctx);
        ctx.dispatchEvent(new Event('statechange'));
        done({ over: ctx.currentTime, lasted: performance.now() - began });
      };
      interrupted.add(ctx);
      ctx.dispatchEvent(new Event('statechange'));
      if (ms > 0) setTimeout(end, ms);
      else end();
    });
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
  // The music starts, and changes piece, at a turn of its timer, which a busy page can hold up as long as it holds
  // up the next notes (below): the same minute for each, not the 20 s that other checks get.
  await expect.poll(async () => (await view(page)).playing, { message: 'the music plays', timeout: 60_000 }).toBe(true);
  await expect.poll(async () => (await view(page)).piece, { message: `the piece is ${scene}`, timeout: 60_000 }).toBe(scene);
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

/** Below this the meter hears nothing at all: a run whose volume is zero gives exactly zero. */
const SILENT_DB = -100;
/** The level a piece must be back above, to count as heard again. */
const BACK_DB = -60;

/**
 * Out of a level to the map, and into a level of another world a few tenths of a second later: the map's piece
 * was planned to come in under the cross-fade, 1.2 seconds on, and is given up before that. It must never be
 * heard. (It was: its volume was only set to zero from its start time, so it faded out from full volume over
 * the notes planned for it, 10 to 12 dB louder than the music plays.)
 *
 * The map's run gets a meter of its own, the moment the music is told of the map.
 */
test('a piece given up before it began is never heard: out of a level and into another world\'s at once', async ({ page }, testInfo) => {
  const first = LEVELS[0];
  await page.goto(`?debug&all&quality=low#/level/${first.id}`);
  await waitForSession(page, first.id);
  await passRulesCard(page, first.title);
  await expectPlaying(page, 'meadow');
  await startMeter(page);
  await expect.poll(async () => (await heardSince(page, 0)).at(-1)?.db ?? -200, { message: 'the music has faded in' }).toBeGreaterThan(-45);
  // The fourth level is the first of another world (asked of the game below).
  const second = LEVELS[3].id;

  const start = await view(page);
  await page.evaluate(
    ([id, gapMs]) => {
      const m = window.__music!;
      const e = m.musicEngine!;
      const setScene = m.setScene.bind(m);
      m.setScene = (scene: string) => {
        setScene(scene);
        const now = e.ctx.currentTime;
        if (scene === 'map' && !window.__givenUp) {
          const run = e.run!;
          const node = new AudioWorkletNode(e.ctx, 'meter', { numberOfOutputs: 0 });
          run.gain.connect(node);
          window.__givenUp = { node, plannedAt: now, beginsAt: run.planned[0].at, givenUpAt: null, stopped: () => run.stopped };
          setTimeout(() => void (location.hash = `#/level/${id}`), gapMs as number);
        } else if (window.__givenUp && window.__givenUp.givenUpAt === null) window.__givenUp.givenUpAt = now;
      };
      location.hash = '#/';
    },
    // A tenth of a second: far inside the 1.2 seconds, on a slow machine too.
    [second, 100] as const,
  );
  await waitForSession(page, second);
  const world = await worldOf(page);
  expect(world, 'the second level is of another world').not.toBe('meadow');
  await soundClockPast(page, start.clock, 6);

  const given = await page.evaluate(
    () =>
      new Promise<{ plannedAt: number; beginsAt: number; givenUpAt: number | null; stopped: boolean; rows: [number, number][] }>((done) => {
        const g = window.__givenUp!;
        g.node.port.onmessage = (e) => done({ plannedAt: g.plannedAt, beginsAt: g.beginsAt, givenUpAt: g.givenUpAt, stopped: g.stopped(), rows: e.data });
        g.node.port.postMessage(0);
      }),
  );
  const db = (rms: number) => (rms > 0 ? 20 * Math.log10(rms) : -200);
  const loudest = Math.max(...given.rows.map(([, rms]) => db(rms)));
  const heardFor = given.rows.filter(([, rms]) => db(rms) > SILENT_DB).length / 20;
  testInfo.annotations.push({
    type: 'measured',
    description: `the map piece was planned to begin ${(given.beginsAt - given.plannedAt).toFixed(2)} s on and given up after ${((given.givenUpAt ?? NaN) - given.plannedAt).toFixed(2)} s; its loudest twentieth of a second ${loudest.toFixed(0)} dBFS, heard for ${heardFor.toFixed(2)} s`,
  });
  expect(given.stopped, 'the map piece was given up').toBe(true);
  expect(given.givenUpAt, 'the music was told of the second level').not.toBeNull();
  expect(given.givenUpAt!, 'it was given up before it began (else this machine was too slow to judge)').toBeLessThan(given.beginsAt - 0.05);
  expect(given.rows.length, 'its meter ran').toBeGreaterThan(40);
  expect(loudest, 'the given-up piece is never heard').toBeLessThan(SILENT_DB);
  await expectPlaying(page, world);
});

/**
 * An interruption that begins and ends between two turns of the music's timer, which come half a second apart.
 * soundLife.ts cuts every planned note as the engine says "interrupted", twelve seconds of them. The music must
 * hear of it at once and start again when the engine runs: left to its timer, it saw nothing, and played
 * nothing until the twelve seconds it believed planned had run out.
 */
for (const ms of [0, 150]) {
  test(`an interruption of ${ms} ms, between two turns of the music's timer: the music is back within two seconds`, async ({ page }, testInfo) => {
    await page.goto('?debug');
    await tapNothing(page);
    await expectPlaying(page, 'map');
    await startMeter(page);
    await expect.poll(async () => (await heardSince(page, 0)).at(-1)?.db ?? -200, { message: 'the music has faded in' }).toBeGreaterThan(-45);
    await expect.poll(async () => (await view(page)).ahead, { message: 'notes are planned many seconds ahead' }).toBeGreaterThan(8);

    // Right after a timer turn, so that the next one is half a second away.
    const blink = await page.evaluate(
      (ms) =>
        new Promise<{ over: number; lasted: number; sameRun: boolean; told: number; looked: number; playingAtOnce: boolean }>((done) => {
          const m = window.__music!;
          const run = m.musicEngine!.run;
          // How the music hears of it: told of the cut by soundLife.ts, and of each change of the engine's state.
          let told = 0;
          let looked = 0;
          const soundCut = m.soundCut.bind(m);
          const look = m.look.bind(m);
          m.soundCut = (ctx) => (told++, soundCut(ctx));
          m.look = () => (looked++, look());
          const turns = m.ticks;
          const id = setInterval(() => {
            if (m.ticks === turns) return;
            clearInterval(id);
            // Read in the same moment as the interruption ends: before any timer has had a turn.
            void window.__blink(ms).then((b) => done({ ...b, sameRun: m.musicEngine!.run === run && !run!.stopped, told, looked, playingAtOnce: m.playing }));
          }, 5);
        }),
      ms,
    );
    await soundClockPast(page, blink.over, 5);

    const rows = await heardSince(page, blink.over);
    const back = rows.find((r) => r.t >= 0.1 && r.db > BACK_DB);
    const later = rows.filter((r) => r.t >= 2 && r.t <= 5);
    const lowestLater = Math.min(...later.map((r) => r.db));
    testInfo.annotations.push({ type: 'measured', description: `the interruption lasted ${blink.lasted.toFixed(0)} ms; the music was back above ${BACK_DB} dBFS ${back ? back.t.toFixed(2) : 'more than 5'} s after it; lowest level from 2 to 5 s after it ${lowestLater.toFixed(0)} dBFS` });
    expect(blink.told, 'soundLife.ts told the music that its notes were cut').toBe(1);
    expect(blink.looked, 'the music heard that the engine stopped, and that it runs again').toBe(2);
    expect(blink.sameRun, 'the run whose notes were cut is given up, and a new one begun').toBe(false);
    expect(blink.playingAtOnce, 'the new run begins as the engine runs again, before any timer turn').toBe(true);
    expect(back, 'the music is heard again').toBeDefined();
    expect(back!.t, 'within two seconds of the interruption\'s end').toBeLessThan(2);
    expect(lowestLater, 'and it stays: no silence in the three seconds after').toBeGreaterThan(BACK_DB);
    const end = await view(page);
    expect(end.playing).toBe(true);
    expect(end.piece).toBe('map');
    expect(end.state).toBe('running');
    expect(end.ahead, 'notes are planned ahead again').toBeGreaterThan(5);
  });
}
