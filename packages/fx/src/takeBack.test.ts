import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A move taken back (Undo, Restart) is silenced at once: soundLife.ts, takeBackSounds and sceneCaughtUp. The play
 * screen calls them (PlayScreen.tsx); e2e/tests/undo-silences.spec.ts plays it through in every level that can be
 * lost. Here the page and its sound engine are stand-ins that keep the graph and the times asked for.
 */

class Param {
  events: { kind: string; value: number; at: number }[] = [];
  setValueAtTime(value: number, at: number) {
    this.events.push({ kind: 'set', value, at });
    return this;
  }
  linearRampToValueAtTime(value: number, at: number) {
    this.events.push({ kind: 'ramp', value, at });
    return this;
  }
}
class Node {
  outs: unknown[] = [];
  constructor(readonly context: Ctx) {}
  connect(to: unknown) {
    this.outs.push(to);
    return to;
  }
  disconnect(to?: unknown) {
    this.outs = to === undefined ? [] : this.outs.filter((o) => o !== to);
  }
}
class Gain extends Node {
  gain = new Param();
}
class Source extends Node {
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  start(at = 0) {
    this.startedAt = at;
  }
  stop(at = 0) {
    this.stoppedAt = at;
  }
  addEventListener() {}
}
class Osc extends Source {}
class Ctx {
  state = 'running';
  currentTime = 10;
  destination = new Node(this);
  createGain() {
    return new Gain(this);
  }
  createOscillator() {
    return new Osc(this);
  }
  addEventListener() {}
  resume() {
    return Promise.resolve();
  }
  suspend() {
    return Promise.resolve();
  }
}

type Life = typeof import('./soundLife');
let life: Life;
let win: Record<string, unknown> & { event?: Event; listeners: Record<string, ((e: Event) => void)[]> };
let doc: { visibilityState: string; listeners: Record<string, (() => void)[]>; addEventListener(type: string, fn: () => void): void };
let ctx: Ctx;

/** A sound as the game makes one: a tone through its own volume to the speakers. */
function tone(at?: number) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.connect(g);
  g.connect(ctx.destination);
  o.start(at);
  return { o, g };
}
const act = (type: string) => ({ type }) as Event;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  win = {
    listeners: {},
    addEventListener(type: string, fn: (e: Event) => void) {
      (win.listeners[type] ??= []).push(fn);
    },
    AudioContext: Ctx,
    AudioScheduledSourceNode: Source,
    OscillatorNode: Osc,
  } as never;
  doc = {
    visibilityState: 'visible',
    listeners: {},
    addEventListener(type, fn) {
      (doc.listeners[type] ??= []).push(fn);
    },
  };
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('AudioNode', Node);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  life = await import('./soundLife');
  life.startSoundLife();
  ctx = new (win.AudioContext as typeof Ctx)();
});
/** What startSoundLife wraps: put back after each test, so that each one starts from the browser's own. */
const REAL = { start: Source.prototype.start };
afterEach(() => {
  Source.prototype.start = REAL.start;
  delete (Osc.prototype as { connect?: unknown }).connect;
  delete (Osc.prototype as { disconnect?: unknown }).disconnect;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('a move taken back is silenced at once', () => {
  it('fades out a sound that is playing, on its way to where it went, and stops it', () => {
    const { o, g } = tone();
    life.takeBackSounds();
    const fade = o.outs[0] as Gain;
    expect(fade).toBeInstanceOf(Gain);
    expect(fade).not.toBe(g);
    expect(fade.outs).toEqual([g]);
    expect(fade.gain.events).toEqual([
      { kind: 'set', value: 1, at: 10 },
      { kind: 'ramp', value: 0, at: 10 + life.TAKE_BACK_FADE_S },
    ]);
    expect(o.stoppedAt).toBe(10 + life.TAKE_BACK_FADE_S);
  });

  it('stops a sound that was handed to the engine to begin later, such as the last notes of a trombone', () => {
    const { o } = tone(11.26);
    life.takeBackSounds();
    expect(o.stoppedAt).toBeLessThan(11.26);
  });

  it('leaves the music alone', () => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    life.keepThroughTakeBack(o as unknown as AudioScheduledSourceNode);
    o.start();
    life.takeBackSounds();
    expect(o.outs).toEqual([g]);
    expect(o.stoppedAt).toBeNull();
  });

  it("leaves alone the sound asked for by the very touch that takes the move back: the Undo button's click", () => {
    const earlier = tone();
    const tap = act('click');
    win.event = tap;
    const click = tone();
    life.takeBackSounds();
    win.event = undefined;
    expect(click.o.outs).toEqual([click.g]);
    expect(click.o.stoppedAt).toBeNull();
    expect(earlier.o.stoppedAt).not.toBeNull();
  });

  it('keeps sounds unheard until the scene has caught up, then lets them be heard', () => {
    const taken = life.takeBackSounds();
    // A timer or a frame of the scene that still plays the move that is gone.
    const late = tone();
    expect(late.o.outs).toEqual([]);
    expect(late.o.startedAt).toBe(0);
    life.sceneCaughtUp(taken);
    const after = tone();
    expect(after.o.outs).toEqual([after.g]);
  });

  it('keeps unheard a sound asked for in the instant of the undo, inside its own touch', () => {
    const tap = act('click');
    win.event = tap;
    life.takeBackSounds();
    const sameInstant = tone();
    win.event = undefined;
    expect(sameInstant.o.outs).toEqual([]);
  });

  it("lets the player's own new touch be heard while the scene catches up", () => {
    win.event = act('click');
    life.takeBackSounds();
    win.event = act('pointerdown');
    const next = tone();
    win.event = undefined;
    expect(next.o.outs).toEqual([next.g]);
  });

  it('waits for the newest take-back: an older one caught up does not end it', () => {
    const first = life.takeBackSounds();
    life.takeBackSounds();
    life.sceneCaughtUp(first);
    expect(tone().o.outs).toEqual([]);
    life.sceneCaughtUp();
    const { o, g } = tone();
    expect(o.outs).toEqual([g]);
  });

  it('lets sounds be heard again after a while, should the scene never say it has caught up', () => {
    life.takeBackSounds();
    vi.advanceTimersByTime(life.CATCH_UP_LIMIT_MS - 1);
    expect(tone().o.outs).toEqual([]);
    vi.advanceTimersByTime(1);
    const { o, g } = tone();
    expect(o.outs).toEqual([g]);
  });

  it('cuts nothing twice, and nothing that has ended', () => {
    const { o } = tone();
    life.takeBackSounds();
    life.sceneCaughtUp();
    const stopped = o.stoppedAt;
    ctx.currentTime = 12;
    life.takeBackSounds();
    expect(o.stoppedAt).toBe(stopped);
  });

  it('drops the end-of-level sound that waits for the moment after a return to the game', () => {
    doc.visibilityState = 'hidden';
    for (const fn of doc.listeners.visibilitychange) fn();
    doc.visibilityState = 'visible';
    for (const fn of doc.listeners.visibilitychange) fn();
    const lose = vi.fn();
    life.playWhenHeard(lose);
    life.takeBackSounds();
    // A touch ends the quiet moment: what was kept would be played now.
    for (const fn of win.listeners.pointerdown) fn(act('pointerdown'));
    expect(lose).not.toHaveBeenCalled();
  });
});
