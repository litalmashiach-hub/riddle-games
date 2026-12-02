import type { CDPSession, Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { LEVELS, type LevelCase } from '../levels';
import { READ_SCENE } from '../taps/harness';
import { expect, musicOff, passRulesCard, playMove, test, waitForSession } from './fixtures';

/**
 * One sound engine for a whole sitting (`gameAudio` in packages/fx/src/sfx.ts).
 *
 * Before, most level folders made a sound engine (an AudioContext) of their own on their first sound and never
 * closed it: after a sitting through the levels a dozen ran at once. On an iPhone each running engine costs
 * battery, each has to be woken and put to sleep rightly around a call or the silent switch, and iOS limits how
 * many a page may hold: a refused engine is a level with no sound.
 *
 * Here one page is opened once, and every level and then Endless Jugs is entered from it and played for a move
 * or two, as in one sitting on a phone (no reload: a fresh page would start with no engine at all). The test
 * counts the engines made in two ways that don't lean on each other: the page's own `AudioContext` constructor
 * is watched from before the game starts, and the browser itself is asked (its developer tools report every
 * engine it creates, whoever made it). A second engine fails the test, and says after which level it was made.
 *
 * The sitting is played twice:
 * - with the music on, as a player has it: one engine, running, its clock going, and the music is on it. The
 *   music, the effects and a level's own sounds now meet at one output, so the level there is watched for the
 *   whole sitting: it must stay under full scale, where the output would clip.
 * - with the music off, to listen to the effects alone: a meter at the engine's output (an AudioWorklet that
 *   reads every sample which reaches the speakers) must hear each level's moves, and every sound a level
 *   starts must be started on that one engine. The meter's readings are attached to the test's result
 *   ("one-sound-engine"), and written to the file named by ONE_ENGINE_OUT if that is set.
 *
 * Level 8 has a sound that no move makes: a tap on an empty flask ("plip"). It had an engine of its own, so the
 * sitting taps the empty middle flask once, through the touch screen.
 *
 * What this cannot show: how the sounds sound, and how iOS itself treats the one engine around a call, the
 * silent switch or another app's music. Those need a real iPhone and an ear.
 */

interface Reading {
  /** Highest sample seen, 1 = full scale. */
  peak: number;
  /** Root mean square of all samples in the window. */
  rms: number;
  /** Milliseconds in which the output was above -60 dB of full scale. */
  loudMs: number;
  /** Milliseconds listened to. */
  ms: number;
}
interface Ear {
  /** How many sound engines the page has made since it was opened. */
  made(): number;
  states(): string[];
  clocks(): number[];
  /** Sounds started since the last call, by engine (its number in the order made), and how many reached no speaker. */
  started(): { byEngine: number[]; unheard: number };
  /** What each engine's output carried since the last call, by engine. */
  heard(): Reading[];
  /** Whether each engine's meter is in place. */
  metered(): boolean[];
}
declare global {
  interface Window {
    __ear: Ear;
  }
}

/** Runs in the page before the game: watches the engines made, the sounds started and each engine's output. */
function ear() {
  type Node = AudioNode & { __outs?: number };
  interface Meter {
    node: AudioWorkletNode | null;
    waiting: AudioNode[];
    peak: number;
    sum: number;
    n: number;
    loud: number;
  }
  const engines: AudioContext[] = [];
  const meters = new Map<BaseAudioContext, Meter>();
  const realConnect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
  const realDisconnect = AudioNode.prototype.disconnect as (this: AudioNode, ...args: unknown[]) => unknown;

  // The meter: one channel (stereo is mixed down), every sample counted on the audio thread.
  const METER = `registerProcessor('ear', class extends AudioWorkletProcessor {
    constructor() { super(); this.peak = 0; this.sum = 0; this.n = 0; this.loud = 0; this.blocks = 0; }
    process(inputs) {
      const x = inputs[0] && inputs[0][0];
      if (x) {
        for (let i = 0; i < x.length; i++) {
          const a = Math.abs(x[i]);
          if (a > this.peak) this.peak = a;
          if (a > 0.001) this.loud++;
          this.sum += a * a;
        }
        this.n += x.length;
      } else this.n += 128;
      if (++this.blocks >= 16) {
        this.port.postMessage({ peak: this.peak, sum: this.sum, n: this.n, loud: this.loud });
        this.peak = 0; this.sum = 0; this.n = 0; this.loud = 0; this.blocks = 0;
      }
      return true;
    }
  });`;
  const meterUrl = URL.createObjectURL(new Blob([METER], { type: 'application/javascript' }));

  const listenTo = (c: AudioContext) => {
    const m: Meter = { node: null, waiting: [], peak: 0, sum: 0, n: 0, loud: 0 };
    meters.set(c, m);
    void c.audioWorklet
      .addModule(meterUrl)
      .then(() => {
        const node = new AudioWorkletNode(c, 'ear', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
        node.port.onmessage = (e: MessageEvent<{ peak: number; sum: number; n: number; loud: number }>) => {
          m.peak = Math.max(m.peak, e.data.peak);
          m.sum += e.data.sum;
          m.n += e.data.n;
          m.loud += e.data.loud;
        };
        // Kept alive by a silent path to the output; it adds nothing to what is heard.
        const mute = c.createGain();
        mute.gain.value = 0;
        realConnect.call(node, mute);
        realConnect.call(mute, c.destination);
        m.node = node;
        for (const waiting of m.waiting.splice(0)) realConnect.call(waiting, node);
      })
      .catch(() => {});
  };

  for (const name of ['AudioContext', 'webkitAudioContext'] as const) {
    const Real = (window as unknown as Record<string, typeof AudioContext | undefined>)[name];
    if (typeof Real !== 'function') continue;
    (window as unknown as Record<string, unknown>)[name] = class extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        engines.push(this);
        listenTo(this);
      }
    };
  }

  // Whatever is connected to an engine's output is also connected to that engine's meter.
  AudioNode.prototype.connect = function (this: Node, ...args: unknown[]) {
    this.__outs = (this.__outs ?? 0) + 1;
    if (args[0] instanceof AudioDestinationNode) {
      const m = meters.get(this.context);
      if (m?.node) realConnect.call(this, m.node);
      else m?.waiting.push(this);
    }
    return realConnect.apply(this, args);
  } as typeof AudioNode.prototype.connect;
  AudioNode.prototype.disconnect = function (this: Node, ...args: unknown[]) {
    if (args.length === 0) this.__outs = 0;
    return realDisconnect.apply(this, args);
  } as typeof AudioNode.prototype.disconnect;

  let starts: { engine: number; node: Node }[] = [];
  for (const proto of [AudioScheduledSourceNode.prototype, AudioBufferSourceNode.prototype, OscillatorNode.prototype]) {
    if (!Object.prototype.hasOwnProperty.call(proto, 'start')) continue;
    const start = proto.start as (this: AudioScheduledSourceNode, ...args: number[]) => void;
    proto.start = function (this: AudioScheduledSourceNode & Node, ...args: number[]) {
      starts.push({ engine: engines.indexOf(this.context as AudioContext), node: this });
      return start.apply(this, args);
    };
  }

  window.__ear = {
    made: () => engines.length,
    states: () => engines.map((c) => c.state),
    clocks: () => engines.map((c) => c.currentTime),
    started() {
      const byEngine = engines.map(() => 0);
      let unheard = 0;
      for (const s of starts) {
        if (s.engine >= 0) byEngine[s.engine]++;
        // An oscillator that only bends another's pitch is connected too; one that the game cut off is not.
        if ((s.node.__outs ?? 0) === 0) unheard++;
      }
      starts = [];
      return { byEngine, unheard };
    },
    heard() {
      return engines.map((c) => {
        const m = meters.get(c)!;
        const out = { peak: m.peak, rms: m.n ? Math.sqrt(m.sum / m.n) : 0, loudMs: Math.round((m.loud / c.sampleRate) * 1000), ms: Math.round((m.n / c.sampleRate) * 1000) };
        m.peak = m.sum = m.n = m.loud = 0;
        return out;
      });
    },
    metered: () => engines.map((c) => !!meters.get(c)?.node),
  };
}

/** The browser's own count of sound engines and of their nodes, from its developer tools. */
async function browserCount(page: Page) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const contexts = new Set<string>();
  const closed = new Set<string>();
  const nodes = new Set<string>();
  cdp.on('WebAudio.contextCreated', (e) => {
    // A context that renders to a buffer is no running engine.
    if (e.context.contextType === 'realtime') contexts.add(e.context.contextId);
  });
  cdp.on('WebAudio.contextWillBeDestroyed', (e) => closed.add(e.contextId));
  cdp.on('WebAudio.audioNodeCreated', (e) => nodes.add(e.node.nodeId));
  cdp.on('WebAudio.audioNodeWillBeDestroyed', (e) => nodes.delete(e.nodeId));
  await cdp.send('WebAudio.enable');
  return {
    engines: () => contexts.size,
    closed: () => closed.size,
    /** Nodes the engines still hold, once the page's unused memory has been collected. */
    async nodesAlive() {
      await cdp.send('HeapProfiler.collectGarbage');
      await page.waitForTimeout(300);
      return nodes.size;
    },
  };
}

interface Stop {
  where: string;
  /** Engines made so far in the sitting, by the page's count and by the browser's. */
  engines: number;
  browserEngines: number;
  /** Sounds started while this level's moves were played, by engine, and how many of them reached no speaker. */
  started: number[];
  unheard: number;
  /** What each engine's output carried while the moves were played. */
  heard: Reading[];
  /** Level 8 only: the tap on an empty flask. */
  gag?: { started: number[]; heard: Reading[] };
  /** Web Audio nodes alive after the level was left. */
  nodesAlive: number;
}

const dB = (x: number) => (x > 0 ? Math.round(200 * Math.log10(x)) / 10 : -Infinity);

/** Moves played in each level with the music on: never the winning move. */
const movesOf = (level: LevelCase) => level.moves.slice(0, Math.min(2, level.moves.length - 1));
/** With the music off, moves are played until one is heard, up to this many (never the winning move). */
const MOVES_TO_HEAR = 4;
/**
 * Levels whose moves make no sound when the test plays them: their sounds belong to the player's taps on the
 * scene (a pick, a hop on to the bridge), and the test makes its moves through the game's store. They are opened
 * and counted like the rest; nothing is asked of the meter there. None of them ever had an engine of its own.
 */
const SILENT_MOVES = new Set(['bridge-five']);

/** Adds what was started and heard since the last reading to a running total. */
function add(total: { started: number[]; unheard: number; heard: Reading[] }, started: { byEngine: number[]; unheard: number }, heard: Reading[]) {
  started.byEngine.forEach((n, i) => (total.started[i] = (total.started[i] ?? 0) + n));
  total.unheard += started.unheard;
  heard.forEach((h, i) => {
    const t = total.heard[i] ?? { peak: 0, rms: 0, loudMs: 0, ms: 0 };
    const ms = t.ms + h.ms;
    total.heard[i] = { peak: Math.max(t.peak, h.peak), rms: ms ? Math.sqrt((t.rms * t.rms * t.ms + h.rms * h.rms * h.ms) / ms) : 0, loudMs: t.loudMs + h.loudMs, ms };
  });
}
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

async function toMap(page: Page) {
  await page.evaluate(() => (location.hash = '#/'));
  await expect(page.getByRole('button', { name: /^Level 1:/ })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800);
}

/** Every level and Endless Jugs, one after another on one page. Returns what was counted and heard at each. */
async function sitting(page: Page, opts: { listenToMoves: boolean }) {
  const browser = await browserCount(page);
  await page.addInitScript(READ_SCENE);
  await page.addInitScript(ear);
  await page.goto('?debug&all&quality=low#/');
  await expect(page.getByRole('button', { name: /^Level 1:/ })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__ear.made()), 'before the first touch: no sound engine').toBe(0);

  const stops: Stop[] = [];
  let peak = 0;
  /** What was started and heard since the last reading, added to `total`. */
  const read = async (total: { started: number[]; unheard: number; heard: Reading[] }) => {
    const [started, heard] = await page.evaluate(() => [window.__ear.started(), window.__ear.heard()] as const);
    for (const h of heard) peak = Math.max(peak, h.peak);
    add(total, started, heard);
  };
  /**
   * Plays the level's first moves and returns what they started and what the output carried meanwhile. When
   * listening, a move is given a few seconds to be heard (a scene starts a sound in a drawn frame, and frames
   * are slow here), and more moves follow only until one was heard.
   */
  const playAndListen = async (moves: unknown[]) => {
    const total = { started: [] as number[], unheard: 0, heard: [] as Reading[] };
    const wasHeard = () => sum(total.started) > 0 && sum(total.heard.map((h) => h.loudMs)) > 20;
    for (const [n, move] of moves.entries()) {
      await playMove(page, move, n + 1);
      if (!opts.listenToMoves) continue;
      for (let waited = 0; waited < 4000 && (await read(total), !wasHeard()); waited += 250) await page.waitForTimeout(250);
      if (wasHeard()) break;
    }
    // Sounds that a move plays as it ends, and the last readings of the meter.
    await page.waitForTimeout(1200);
    await read(total);
    return total;
  };
  const note = async (where: string, total: { started: number[]; unheard: number; heard: Reading[] }, gag?: Stop['gag']) => {
    const engines = await page.evaluate(() => window.__ear.made());
    const stop: Stop = { where, engines, browserEngines: browser.engines(), started: total.started, unheard: total.unheard, heard: total.heard, gag, nodesAlive: 0 };
    stops.push(stop);
    // A second engine: said softly, so that the sitting goes on and every level that makes one is named.
    expect.soft(engines, `${where}: sound engines made so far in this sitting`).toBe(1);
    expect.soft(stop.browserEngines, `${where}: sound engines the browser has made so far`).toBe(1);
    return stop;
  };
  /** Clears what was started and heard so far, keeping the highest level seen. */
  const forget = async () => {
    const heard = await page.evaluate(() => (window.__ear.started(), window.__ear.heard()));
    for (const h of heard) peak = Math.max(peak, h.peak);
  };

  for (const [i, level] of LEVELS.entries()) {
    const where = `level ${String(level.number).padStart(2, '0')} ${level.id}`;
    // The first level is opened as a player opens it, by a tap on its card; the rest by their address, on the same page.
    if (i === 0) await page.getByRole('button', { name: new RegExp(`^Level ${level.number}:`) }).tap();
    else await page.evaluate((h) => (location.hash = h), `#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    // The camera's opening glide, the scene's first frames and its opening sounds.
    await page.waitForTimeout(2500);

    let gag: Stop['gag'];
    if (level.id === 'three-jugs') {
      // The 5 L flask stands empty in the middle (levels/08-three-jugs/src/Scene.tsx: X = 0, on its pedestal).
      await forget();
      const at = await page.evaluate(() => (window as unknown as { __taps: { project(p: number[]): { x: number; y: number } | null } }).__taps.project([0, 0.36 + 0.5, 0]));
      expect(at, `${where}: where the empty flask is drawn`).not.toBeNull();
      await page.touchscreen.tap(at!.x, at!.y);
      await expect(page.getByText('Nothing in it!'), `${where}: the tap on the empty flask plays its gag`).toBeVisible({ timeout: 10_000 });
      // The drop falls a moment later ("plip").
      await page.waitForTimeout(2500);
      const tapped = { started: [] as number[], unheard: 0, heard: [] as Reading[] };
      await read(tapped);
      gag = { started: tapped.started, heard: tapped.heard };
      // A squeak at once and the drop's "plip" later: two tones, both on the one engine when there is only one.
      expect.soft(sum(tapped.started), `${where}: the gag's squeak and plip are started`).toBeGreaterThanOrEqual(2);
    }

    await forget();
    const stop = await note(where, await playAndListen(opts.listenToMoves ? level.moves.slice(0, Math.min(MOVES_TO_HEAR, level.moves.length - 1)) : movesOf(level)), gag);
    if (opts.listenToMoves) {
      expect.soft(stop.unheard, `${where}: every sound started reaches the output`).toBe(0);
      expect.soft(stop.heard[0]?.peak ?? 0, `${where}: the output stays under full scale`).toBeLessThan(1);
      if (!SILENT_MOVES.has(level.id)) {
        expect.soft(sum(stop.started), `${where}: its moves start a sound`).toBeGreaterThan(0);
        expect.soft(stop.heard[0]?.loudMs ?? 0, `${where}: its moves are heard at the one engine's output (milliseconds above -60 dB)`).toBeGreaterThan(20);
      }
    }
    await toMap(page);
    stop.nodesAlive = await browser.nodesAlive();
  }

  // Endless Jugs: its first riddle, one move by the moves list (it has level 3's scene and sounds).
  await page.evaluate(() => (location.hash = '#/endless'));
  await expect(page.getByRole('dialog', { name: 'Rules: riddle 1, Endless Jugs' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
  await page.waitForTimeout(2500);
  await forget();
  const first = page.getByRole('list', { name: 'Moves you can make' }).getByRole('button').first();
  await first.focus();
  await first.press('Enter');
  await page.waitForFunction(() => {
    const s = window.__riddle!.getState();
    return s.moves.length === 1 && !s.busy;
  }, undefined, { timeout: 60_000 });
  const poured = { started: [] as number[], unheard: 0, heard: [] as Reading[] };
  await page.waitForTimeout(2500);
  await read(poured);
  const endless = await note('Endless Jugs', poured);
  if (opts.listenToMoves) {
    expect.soft(endless.heard[0]?.loudMs ?? 0, "Endless Jugs: its move is heard at the engine's output (milliseconds above -60 dB)").toBeGreaterThan(20);
    expect.soft(endless.unheard, 'Endless Jugs: every sound started reaches the output').toBe(0);
  }
  await toMap(page);
  endless.nodesAlive = await browser.nodesAlive();

  const end = await page.evaluate(async () => {
    const before = window.__ear.clocks();
    await new Promise((r) => setTimeout(r, 500));
    const heard = window.__ear.heard();
    return { made: window.__ear.made(), states: window.__ear.states(), metered: window.__ear.metered(), before, after: window.__ear.clocks(), heard };
  });
  for (const h of end.heard) peak = Math.max(peak, h.peak);
  return { stops, end, peak, browserEngines: browser.engines(), browserClosed: browser.closed() };
}

type Sitting = Awaited<ReturnType<typeof sitting>>;

async function keep(testInfo: { attach(name: string, o: { body: string; contentType: string }): Promise<void> }, name: string, s: Sitting) {
  const body = JSON.stringify({ levels: LEVELS.length, peak: s.peak, peakDb: dB(s.peak), end: s.end, browserEngines: s.browserEngines, stops: s.stops }, null, 1);
  await testInfo.attach('one-sound-engine', { body, contentType: 'application/json' });
  if (process.env.ONE_ENGINE_OUT) writeFileSync(`${process.env.ONE_ENGINE_OUT}.${name}.json`, body);
}

function expectOneEngine(s: Sitting) {
  expect(s.stops.length, 'every level was opened, and Endless Jugs').toBe(LEVELS.length + 1);
  expect(LEVELS.length).toBeGreaterThanOrEqual(35);
  expect(s.end.made, `sound engines made in the whole sitting: one more after ${s.stops.filter((x, i) => x.engines > (s.stops[i - 1]?.engines ?? 1)).map((x) => x.where).join(', ') || 'no level'}`).toBe(1);
  expect(s.browserEngines, 'sound engines the browser made in the whole sitting').toBe(1);
  expect(s.browserClosed, 'the one engine is never closed and made again').toBe(0);
  expect(s.end.states, 'the one engine is running at the end').toEqual(['running']);
  expect(s.end.after[0], "its clock is going").toBeGreaterThan(s.end.before[0]);
  expect(s.end.metered, "the test's meter was on the engine's output").toEqual([true]);
  // The nodes of a sound are let go when it is over: leaving the levels must not leave more and more behind.
  // Half-way through the sitting and at its end, the count is taken after the page's unused memory was collected.
  const half = s.stops[Math.floor(s.stops.length / 2)].nodesAlive;
  const last = s.stops[s.stops.length - 1].nodesAlive;
  expect(last, `Web Audio nodes alive at the end (${last}) and half-way (${half}): they don't pile up`).toBeLessThanOrEqual(half + 60);
}

test.describe('one sound engine for every level and Endless Jugs, in one sitting', () => {
  test.beforeEach(({}, testInfo) => {
    // Nothing here depends on the size of the screen.
    test.skip(testInfo.project.name !== 'iphone-landscape', 'played at one size');
    // Thirty-six scenes drawn in software, one after another.
    test.setTimeout(3_000_000);
  });

  test('with the music on: one engine, running, and the music is on it', async ({ page }, testInfo) => {
    const s = await sitting(page, { listenToMoves: false });
    await keep(testInfo, 'music-on', s);
    expectOneEngine(s);
    const music = await page.evaluate(() => {
      const m = window.__music!;
      return { playing: m.playing, state: m.musicEngine?.ctx.state ?? null, notes: m.musicEngine?.notesMade ?? 0 };
    });
    expect(music.playing, 'the music plays at the end of the sitting').toBe(true);
    expect(music.state, "the music's engine runs").toBe('running');
    expect(music.notes, 'the music made notes').toBeGreaterThan(0);
    // Music, effects and level sounds meet at one output now. It clips at full scale (1).
    expect(s.peak, `the highest level at the output in the whole sitting (${dB(s.peak)} dB of full scale)`).toBeLessThan(1);
    expect(s.peak, 'the meter heard the sitting').toBeGreaterThan(0.01);
  });

  test("with the music off: each level's moves are heard on the one engine", async ({ page }, testInfo) => {
    await musicOff(page);
    const s = await sitting(page, { listenToMoves: true });
    await keep(testInfo, 'music-off', s);
    expectOneEngine(s);
  });
});
