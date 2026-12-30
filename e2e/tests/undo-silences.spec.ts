import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { allLossCases, PIECES_GOING_BACK } from '../loss-paths';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../taps/harness';
import { expect, musicOff, passRulesCard, playMove, test, waitForSession } from './fixtures';

/**
 * Undo silences the move it takes back, at once.
 *
 * A loss is a short scene with its sounds, and then the "Oh no!" card with its trombone. A player who taps Undo
 * takes the loss back, and from that tap nothing of it may still be heard:
 *
 * - a sound that has begun stops, with a fade of a few hundredths of a second: the sad trombone used to play on
 *   for up to 2.3 s, and the card's for most of a second;
 * - a sound that the loss had planned for later never comes: one already handed to the sound engine with a later
 *   start, and one asked for in the instant between the tap and the scene's next drawing, before the scene has
 *   heard of the undo. That instant is a few hundredths of a second on a phone and up to a second on a slow one.
 *
 * The play screen does it for every level (soundLife.ts, takeBackSounds), so this runs in every level that can be
 * lost, and in both kinds of loss where a level has two. Each case:
 *
 * 1. The loss, with the card held back, so the scene plays out. While a sound of the loss is playing, the page's
 *    timers and frames are held for a moment, and Undo is tapped through the touch screen. In the instant of the
 *    undo, before the scene has drawn again, everything held is let run: the scene draws a frame that still shows
 *    the loss, the timers that came due run, and the test asks for one sound of its own, as any level would. The
 *    instant, stretched.
 * 2. The loss again, this time to its card. While the card's trombone plays, the card's own Undo is tapped.
 *
 * Nobody listens here: the page notes every sound started (an oscillator or a buffer), the times that it was told
 * to start and stop on the sound clock, and whether it was connected to anything when it started. So:
 *
 * - every sound begun before the undo is over within 0.2 s of it on the sound clock (the Undo button's own click,
 *   0.08 s long, is in that time too);
 * - no sound started after the undo reaches a speaker, but the ones that pieces make on their way back
 *   (PIECES_GOING_BACK), which the scene plays when it has caught up;
 * - a sound asked for a few seconds later, once the scene has caught up, is heard as always.
 *
 * And one case that is not a loss: in level 8, a touch on an empty flask tips it, and its one sad drop is handed to
 * the sound engine at once to sound most of a second later. An Undo or a Restart tapped straight after the tip
 * takes the tip's move back, and the drop must never sound.
 *
 * The music is off here: music.spec.ts tests it, and it is not cut by an undo.
 */

const CASES = await allLossCases();

/** Seconds on the sound clock by which a begun sound must be over after the undo. */
const OVER_WITHIN_S = 0.2;

interface Sound {
  at: number;
  /** Its place among the sounds started, from 0: whether it came before or after the undo goes by this, not by the clock. */
  seq: number;
  name: string;
  /** When it was told to start, on the sound clock. */
  when: number;
  /** When it will be over, on the sound clock, as far as the page knows now. */
  end: number;
  /** Connected to anything right after it started: whether it can reach a speaker. */
  heard: boolean;
  probe: boolean;
  /** The touch or key in whose handling it was asked for, by number; 0 for none. */
  act: number;
}
interface Gap {
  /** While true, timers whose time comes and frames wait. */
  frozen: boolean;
  /** True: the next undo lets everything held run in its own instant. */
  armed: boolean;
  undoAt: number;
  /** How many sounds had started when the undo came. */
  undoSeq: number;
  undoClock: number;
  /** The touch that made the undo, by number as in Sound.act. */
  undoAct: number;
  ran: { timers: number; frames: number };
  /** Sounds started so far, with what is known of each now. */
  sounds(): Sound[];
  /** Starts a short tone of the test's own on the game's sound engine, as a level's scene would. */
  probe(): void;
  /** True if a sound started after `from` is still to sound, or sounding. */
  sounding(from: number): boolean;
}
declare global {
  interface Window {
    __gap: Gap;
  }
}

/** Runs in the page before the game starts. */
function listen() {
  type Node = AudioScheduledSourceNode & { __outs?: number; __rec?: Rec };
  interface Rec {
    at: number;
    name: string;
    when: number;
    stops: { calledAt: number; when: number }[];
    naturalEnd: number;
    heard: boolean;
    probe: boolean;
    act: number;
  }
  const actIds = new WeakMap<Event, number>();
  let acts = 0;
  const actOf = () => {
    const e = (window as unknown as { event?: Event }).event;
    if (!e) return 0;
    if (!actIds.has(e)) actIds.set(e, ++acts);
    return actIds.get(e)!;
  };
  const engines: AudioContext[] = [];
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = (window as unknown as Record<string, typeof AudioContext | undefined>)[name];
    if (typeof Real !== 'function') continue;
    (window as unknown as Record<string, unknown>)[name] = class extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        engines.push(this);
      }
    };
  }

  // How many connections a node has: none, and it reaches no speaker.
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

  const recs: Rec[] = [];
  let probing = false;
  const lines = () => (new Error().stack ?? '').split('\n').slice(3, 10);
  for (const proto of [AudioScheduledSourceNode.prototype, AudioBufferSourceNode.prototype, OscillatorNode.prototype, ConstantSourceNode.prototype]) {
    if (Object.prototype.hasOwnProperty.call(proto, 'start')) {
      const start = proto.start as (this: Node, when?: number, ...rest: number[]) => void;
      proto.start = function (this: Node, when?: number, ...rest: number[]) {
        // The game's functions that asked for the sound, nearest first (as undo-loss-sounds.spec.ts names them).
        const names = lines()
          .map((l) => l.match(/at (?:async )?(?:Object\.)?([\w$.<>]+)(?: \[as \w+\])? \(/)?.[1])
          .filter((n): n is string => !!n && n.length > 2 && !/\.start$/.test(n))
          .slice(0, 3)
          .join('<');
        const now = this.context.currentTime;
        const at = Math.max(when ?? 0, now);
        const buffer = this instanceof AudioBufferSourceNode ? this.buffer : null;
        const rec: Rec = {
          at: performance.now(),
          name: names || '?',
          when: at,
          stops: [],
          naturalEnd: buffer && !(this as AudioBufferSourceNode).loop ? at + (rest[1] ?? buffer.duration) : Infinity,
          // The game's own wrapper (soundLife.ts) has run by now: it disconnects a sound that must not be heard.
          heard: (this.__outs ?? 0) > 0,
          probe: probing,
          act: actOf(),
        };
        this.__rec = rec;
        recs.push(rec);
        return start.call(this, when, ...rest);
      };
    }
    if (Object.prototype.hasOwnProperty.call(proto, 'stop')) {
      const stop = proto.stop as (this: Node, when?: number) => void;
      proto.stop = function (this: Node, when?: number) {
        const now = this.context.currentTime;
        this.__rec?.stops.push({ calledAt: now, when: Math.max(when ?? 0, now) });
        return stop.call(this, when);
      };
    }
  }
  /** When a sound is over: the last stop() asked for before it was over is the one that counts. */
  const endOf = (r: Rec) => {
    let end = r.naturalEnd;
    for (const s of r.stops) if (s.calledAt < end) end = Math.max(s.when, s.calledAt);
    return end;
  };

  // Timers and frames, held while frozen.
  const realSet = window.setTimeout.bind(window);
  const realClear = window.clearTimeout.bind(window);
  const realFrame = window.requestAnimationFrame.bind(window);
  const realCancelFrame = window.cancelAnimationFrame.bind(window);
  interface Held {
    run: () => void;
    cancelled: boolean;
  }
  const heldTimers: Held[] = [];
  const heldFrames: Held[] = [];
  const timers = new Map<number, Held>();
  const frames = new Map<number, Held>();
  window.setTimeout = function (fn: TimerHandler, ms?: number, ...args: unknown[]) {
    if (typeof fn !== 'function') return realSet(fn, ms);
    const h: Held = { run: () => fn(...args), cancelled: false };
    const id = realSet(() => {
      timers.delete(id);
      if (h.cancelled) return;
      if (G.frozen) heldTimers.push(h);
      else h.run();
    }, ms) as unknown as number;
    timers.set(id, h);
    return id;
  } as typeof window.setTimeout;
  window.clearTimeout = function (id?: number) {
    const h = id == null ? undefined : timers.get(id);
    if (h) h.cancelled = true;
    // A held timer is cancelled by its handle too.
    for (const held of heldTimers) if (held === h) held.cancelled = true;
    realClear(id);
  } as typeof window.clearTimeout;
  window.requestAnimationFrame = function (cb: FrameRequestCallback) {
    const h: Held = { run: () => cb(performance.now()), cancelled: false };
    const id = realFrame((t) => {
      frames.delete(id);
      if (h.cancelled) return;
      if (G.frozen) heldFrames.push(h);
      else cb(t);
    });
    frames.set(id, h);
    return id;
  };
  window.cancelAnimationFrame = function (id: number) {
    const h = frames.get(id);
    if (h) h.cancelled = true;
    realCancelFrame(id);
  };

  const G: Gap = (window.__gap = {
    frozen: false,
    armed: false,
    undoAt: 0,
    undoSeq: 0,
    undoClock: 0,
    undoAct: 0,
    ran: { timers: 0, frames: 0 },
    sounds: () => recs.map((r, seq) => ({ at: r.at, seq, name: r.name, when: r.when, end: endOf(r), heard: r.heard, probe: r.probe, act: r.act })),
    probe() {
      const c = engines[0];
      if (!c) return;
      probing = true;
      try {
        const o = c.createOscillator();
        const g = c.createGain();
        g.gain.value = 0.05;
        o.frequency.value = 1234;
        o.connect(g).connect(c.destination);
        o.start();
        o.stop(c.currentTime + 0.3);
      } finally {
        probing = false;
      }
    },
    sounding(from) {
      const now = engines[0]?.currentTime ?? 0;
      return recs.some((r) => r.at >= from && r.heard && endOf(r) > now + 0.3);
    },
  });

  /** The undo's instant: everything held runs now, before the scene has drawn again. Called by the store's listener. */
  (window as unknown as { __undone: () => void }).__undone = () => {
    G.undoAt = performance.now();
    // The Undo button's own click starts a moment before this, in the same touch: so close, at times, that the
    // page's clock (a tenth of a millisecond fine) gives both the same time. Their order is sure.
    G.undoSeq = recs.length;
    G.undoClock = engines[0]?.currentTime ?? 0;
    G.undoAct = actOf();
    if (!G.armed) return;
    G.armed = false;
    G.frozen = false;
    for (const h of heldFrames.splice(0)) {
      if (h.cancelled) continue;
      G.ran.frames++;
      h.run();
    }
    for (const h of heldTimers.splice(0)) {
      if (h.cancelled) continue;
      G.ran.timers++;
      h.run();
    }
    G.probe();
  };
}

/** Waits until no sound has started for `quiet` ms, and at least `least` ms have passed. */
async function untilQuiet(page: Page, least: number, quiet = 2500, most = 25_000) {
  const from = await page.evaluate(() => performance.now());
  await page.waitForFunction(
    ([from, least, quiet, most]) => {
      const now = performance.now();
      const last = window.__gap.sounds().at(-1)?.at ?? 0;
      return now - from >= most || (now - from >= least && now - last >= quiet);
    },
    [from, least, quiet, most],
    { polling: 100, timeout: most + 30_000 },
  );
}

/** What was still heard after the undo: sounds begun before it and not over in time, and sounds started after it. */
async function afterUndo(page: Page, levelId: string) {
  const got = await page.evaluate(() => ({ sounds: window.__gap.sounds(), undoAt: window.__gap.undoAt, undoSeq: window.__gap.undoSeq, undoClock: window.__gap.undoClock, undoAct: window.__gap.undoAct }));
  const going = PIECES_GOING_BACK[levelId];
  const ms = (s: Sound) => `${Math.round(s.at - got.undoAt)} ms`;
  return {
    begunAndNotOver: got.sounds
      .filter((s) => s.seq < got.undoSeq && s.heard && s.end > got.undoClock + OVER_WITHIN_S && s.end > s.when)
      .map((s) => `${s.name} (started ${ms(s)}, over ${s.end === Infinity ? 'never' : `${(s.end - got.undoClock).toFixed(2)} s after the undo`})`),
    startedAfterAndHeard: got.sounds
      // A new touch of the player's own after the undo is heard as always; so are the pieces going back.
      .filter((s) => s.seq >= got.undoSeq && s.heard && !(s.act && s.act !== got.undoAct) && !(going && (going.test(s.name) || going.test(`<${s.name}`))))
      .map((s) => `${s.probe ? 'the test\'s own sound' : s.name} (${ms(s)} after the undo)`),
    startedAfter: got.sounds.filter((s) => s.seq >= got.undoSeq).map((s) => `${s.probe ? 'probe' : s.name}${s.heard ? '' : ' (unheard)'} @${ms(s)}`),
  };
}

for (const { level, path, kind } of CASES) {
  const nn = String(level.number).padStart(2, '0');
  test(`level ${nn} ${level.id}${kind ? ` (${kind})` : ''}: Undo silences the loss at once`, async ({ page }, testInfo) => {
    await page.addInitScript(listen);
    await musicOff(page);
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    // The camera's opening glide, and the scene's first frames.
    await page.waitForTimeout(3000);

    const before = path.slice(0, -1);
    if (before.length <= 4) {
      for (const [i, move] of before.entries()) await playMove(page, move, i + 1);
    } else {
      // Many moves (a level lost by running out of them): set the position at once, as an undo would show it.
      await page.evaluate((moves) => {
        const store = window.__riddle as any;
        const rules = store.getState().level.rules;
        const history = [rules.initialState];
        for (const m of moves) history.push(rules.apply(history[history.length - 1], m));
        store.setState({ history, moves, future: [], status: rules.status(history[history.length - 1]), hint: null });
      }, before);
    }
    await untilQuiet(page, 2500);

    const end = await page.evaluate(() => {
      const store = window.__riddle as any;
      const l = store.getState().level;
      const end = (l.endDelayMs ?? 400) as number;
      // The game's own listener of the play screen is there already, so this one hears of an undo after it.
      store.subscribe((now: any, was: any) => {
        if (now.moves.length < was.moves.length) (window as unknown as { __undone: () => void }).__undone();
      });
      return end;
    });
    const losing = path[path.length - 1];
    const play = () =>
      page.evaluate((m) => {
        const at = performance.now();
        (window.__riddle as any).getState().play(m);
        return at;
      }, losing);

    // ---- 1. Undo during the loss scene, with the instant of the undo stretched ----
    // The card waits 20 s longer than in the game, so that the tap comes during the scene however slowly it is drawn.
    await page.evaluate((e) => ((window.__riddle as any).getState().level.endDelayMs = e + 20_000), end);
    const from = await play();
    await page.waitForFunction(() => window.__riddle!.getState().status.kind === 'lost' && !window.__riddle!.getState().busy, undefined, { polling: 50 });
    // A sound of the loss playing, if the scene has one within its first seconds.
    await page
      .waitForFunction((f) => window.__gap.sounding(f), from, { polling: 30, timeout: 8000 })
      .catch(() => {});
    await page.evaluate(() => {
      window.__gap.frozen = true;
      window.__gap.armed = true;
    });
    await page.waitForTimeout(400);
    const undo = page.getByRole('button', { name: 'Undo', exact: true }).first();
    const box = (await undo.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => page.evaluate(() => window.__gap.undoAt), 'the tap on Undo took the losing move back').toBeGreaterThan(0);
    // Unfrozen by the undo; in case it was not, nothing waits from here on.
    await page.evaluate(() => (window.__gap.frozen = false));
    await page.waitForTimeout(3000);
    const scene = await afterUndo(page, level.id);
    // The scene has caught up by now: a sound asked for now is heard.
    const laterAt = await page.evaluate(() => {
      const at = performance.now();
      window.__gap.probe();
      return at;
    });
    const later = await page.evaluate((t) => window.__gap.sounds().filter((s) => s.probe && s.at >= t).map((s) => s.heard), laterAt);
    const ran = await page.evaluate(() => window.__gap.ran);
    expect(await page.evaluate(() => window.__riddle!.getState().status.kind), 'the level goes on').toBe('playing');

    // ---- 2. Undo on the card, while its trombone plays ----
    await page.evaluate((e) => ((window.__riddle as any).getState().level.endDelayMs = e), end);
    await untilQuiet(page, 2000);
    await page.evaluate(() => (window.__gap.undoAt = 0));
    await play();
    const card = page.getByRole('dialog', { name: 'Oh no!' });
    await expect(card).toBeVisible({ timeout: 30_000 });
    const cardUndo = card.getByRole('button', { name: 'Undo', exact: true });
    await expect(cardUndo).toBeVisible();
    await page.waitForTimeout(250);
    await cardUndo.tap();
    await expect.poll(() => page.evaluate(() => window.__gap.undoAt), 'the card\'s Undo took the losing move back').toBeGreaterThan(0);
    await page.waitForTimeout(2500);
    const onCard = await afterUndo(page, level.id);

    await testInfo.attach('sounds', {
      body: JSON.stringify({ level: level.id, kind, heldThenRunInTheUndosInstant: ran, scene, laterProbeHeard: later, onCard }, null, 1),
      contentType: 'application/json',
    });

    expect(scene.begunAndNotOver, 'scene: sounds begun before the undo that went on after it').toEqual([]);
    expect(scene.startedAfterAndHeard, 'scene: sounds started after the undo that reached a speaker').toEqual([]);
    expect(later, 'a sound asked for once the scene has caught up is heard').toEqual([true]);
    expect(onCard.begunAndNotOver, 'card: sounds begun before the undo that went on after it').toEqual([]);
    expect(onCard.startedAfterAndHeard, 'card: sounds started after the undo that reached a speaker').toEqual([]);
    expect(await page.evaluate(() => window.__riddle!.getState().status.kind), 'the level goes on').toBe('playing');
  });
}

for (const action of ['Undo', 'Restart'] as const) {
  test(`level 08 three-jugs: ${action} straight after an empty flask's tip, and its planned drop never sounds`, async ({ page }, testInfo) => {
    const level = LEVELS.find((l) => l.id === 'three-jugs')!;
    await page.addInitScript(listen);
    await page.addInitScript(READ_SCENE);
    await musicOff(page);
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    await waitIdle(page);
    await page.evaluate(() => {
      // As in the loss cases: the play screen's own listener is there already, so this one hears of the take-back after it.
      (window.__riddle as any).subscribe((now: any, was: any) => {
        if (now.moves.length < was.moves.length) (window as unknown as { __undone: () => void }).__undone();
      });
    });
    // The 8 L flask into the 5 L one: the 3 L flask stays empty, and there is a move to take back.
    await playMove(page, { from: 0, to: 1 }, 1);
    await waitIdle(page);
    await untilQuiet(page, 1500);

    const taps = new Taps(page, level, page.viewportSize()!);
    const flask = await taps.targetNear([1.95, 0.36, 0], { handler: 'onClick', within: 0.5 });
    expect(flask, 'the empty 3 L flask listens for a touch').toBeTruthy();
    const empty = taps.middleOf(flask!);
    const box = (await page.getByRole('button', { name: action, exact: true }).first().boundingBox())!;
    const tipAt = await page.evaluate(() => performance.now());
    await page.touchscreen.tap(empty.x, empty.y);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => page.evaluate(() => window.__gap.undoAt), `the tap on ${action} took the move back`).toBeGreaterThan(0);
    await page.waitForTimeout(2500);

    const got = await page.evaluate(() => ({ sounds: window.__gap.sounds(), undoAt: window.__gap.undoAt, undoSeq: window.__gap.undoSeq, undoClock: window.__gap.undoClock }));
    // The tip's drop: started by the tip, before the take-back, and told to start after it.
    const planned = got.sounds.filter((s) => s.at >= tipAt && s.seq < got.undoSeq && s.when > got.undoClock + 0.05);
    const after = await afterUndo(page, level.id);
    await testInfo.attach('sounds', {
      body: JSON.stringify({ action, msFromTipToTakeBack: Math.round(got.undoAt - tipAt), planned, after }, null, 1),
      contentType: 'application/json',
    });

    expect(planned.length, 'the tip planned its drop for after the take-back, so this case tests something').toBeGreaterThan(0);
    for (const s of planned) expect(s.end, `${s.name}: stopped before it was due to start`).toBeLessThanOrEqual(s.when);
    expect(after.begunAndNotOver, 'sounds begun before the take-back that went on after it').toEqual([]);
    expect(after.startedAfterAndHeard, 'sounds started after the take-back that reached a speaker').toEqual([]);
  });
}
