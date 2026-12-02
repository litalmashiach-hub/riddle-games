import { describe, expect, it } from 'vitest';
import { BARS_PER_CYCLE, barSeconds, chordNotes, composeBar, placeOf } from './compose';
import { DUCK, FADE_IN_S, MusicEngine } from './engine';
import { FakeContext, asAudio, type FakeGain, type FakeSource } from './fakeAudio';
import { PIECES, type MusicScene } from './pieces';
import { AHEAD_S, MusicPlayer, TICK_MS } from './player';

const SCENES = Object.keys(PIECES) as MusicScene[];

describe('the pieces', () => {
  it('there is one for the map and one for each of the six worlds', () => {
    expect(SCENES.sort()).toEqual(['citadel', 'hollow', 'lagoon', 'map', 'meadow', 'sky', 'temple']);
  });

  for (const scene of SCENES) {
    const p = PIECES[scene];
    describe(scene, () => {
      it('is slow, in one mode, with eight-bar progressions', () => {
        expect(p.bpm).toBeGreaterThanOrEqual(50);
        expect(p.bpm).toBeLessThanOrEqual(76);
        expect(p.scale).toHaveLength(7);
        for (const row of p.progressions) expect(row).toHaveLength(4);
      });

      it('makes the same notes for the same bar, every time', () => {
        for (const bar of [0, 5, 31, 77, 400]) expect(composeBar(p, bar)).toEqual(composeBar(p, bar));
      });

      it('keeps every note in its mode, in its bar, and in a comfortable range', () => {
        const inMode = new Set(p.scale.map((s) => (p.root + s) % 12));
        for (let bar = 0; bar < BARS_PER_CYCLE * 3; bar++) {
          for (const e of composeBar(p, bar)) {
            expect(inMode.has(e.midi % 12), `${scene} bar ${bar}: ${e.midi} is out of the mode`).toBe(true);
            expect(e.beat).toBeGreaterThanOrEqual(0);
            expect(e.beat).toBeLessThan(p.beatsPerBar);
            expect(e.midi).toBeGreaterThanOrEqual(33);
            expect(e.midi).toBeLessThanOrEqual(100);
            expect(e.vel).toBeGreaterThan(0);
            expect(e.vel).toBeLessThanOrEqual(1);
          }
        }
      });

      it('changes chord every two bars, with a low note in every bar', () => {
        for (let bar = 0; bar < BARS_PER_CYCLE; bar++) {
          const notes = composeBar(p, bar);
          const pad = notes.filter((e) => e.voice === 'pad');
          expect(pad.length, `bar ${bar}`).toBe(bar % 2 === 0 ? chordNotes(p, placeOf(p, bar).chord).length : 0);
          expect(notes.filter((e) => e.voice === 'bass')).toHaveLength(1);
        }
      });

      it('has a melody, sparse enough to think by, and a quieter breath at the end of each cycle', () => {
        const bells = (from: number, to: number) => {
          let n = 0;
          for (let bar = from; bar < to; bar++) n += composeBar(p, bar).filter((e) => e.voice === 'bell').length;
          return n;
        };
        const cycle = bells(0, BARS_PER_CYCLE);
        expect(cycle).toBeGreaterThan(12);
        // At most about two notes a bar over a cycle.
        expect(cycle).toBeLessThan(BARS_PER_CYCLE * 2.2);
        expect(bells(24, 32)).toBeLessThan(bells(0, 8));
      });

      it('never plays the same cycle twice in twenty minutes', () => {
        const cycles = Math.ceil((20 * 60) / (barSeconds(p) * BARS_PER_CYCLE));
        const seen = new Set<string>();
        for (let c = 0; c < cycles; c++) {
          const notes = [];
          for (let bar = c * BARS_PER_CYCLE; bar < (c + 1) * BARS_PER_CYCLE; bar++) notes.push(composeBar(p, bar).filter((e) => e.voice === 'bell').map((e) => [e.beat.toFixed(2), e.midi]));
          seen.add(JSON.stringify(notes));
        }
        expect(seen.size).toBe(cycles);
      });
    });
  }
});


describe('the engine', () => {
  const p = PIECES.meadow;
  const bar = barSeconds(p);

  it('makes notes only for the bars asked for, once each', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    expect(e.schedule(10)).toBe(0); // nothing plays yet
    e.start(p);
    const first = e.schedule(AHEAD_S);
    expect(first).toBeGreaterThan(0);
    expect(e.position!.bar).toBe(1);
    expect(e.schedule(AHEAD_S)).toBe(0); // asked again: nothing new
    ctx.advance(bar);
    e.schedule(ctx.currentTime + AHEAD_S);
    expect(e.position!.bar).toBe(2);
    // Every note starts at or after the time it was made for, never in the past.
    for (const s of ctx.started) expect(s.startAt!).toBeGreaterThanOrEqual(0);
  });

  it('plays on with no gap from bar to bar for twenty minutes, and lets every note go', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    e.start(p);
    let lastBarAt = -1;
    for (let t = 0; t < 20 * 60; t += TICK_MS / 1000) {
      e.schedule(ctx.currentTime + AHEAD_S);
      ctx.advance(TICK_MS / 1000);
      const at = e.position!.at;
      if (lastBarAt >= 0) expect(at - lastBarAt === 0 || Math.abs(at - lastBarAt - bar) < 1e-6).toBe(true);
      lastBarAt = at;
    }
    expect(e.position!.bar).toBeGreaterThan((20 * 60) / bar - 2);
    // Notes that ended are let go of: only the ones still sounding or to come are kept.
    expect(e.position!.live).toBeLessThan(60);
  });

  it('fades in from silence', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    e.start(p);
    e.schedule(1);
    const run = runGain(ctx);
    expect(run.gain.events[0]).toMatchObject({ kind: 'set', value: 0, at: 0 });
    expect(run.gain.events[1]).toMatchObject({ kind: 'ramp', at: FADE_IN_S });
  });

  it('a stop fades out and cuts every note still to come', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    e.start(p);
    e.schedule(4);
    ctx.advance(1);
    e.stop(0.5);
    expect(e.playing).toBe(false);
    for (const s of ctx.started) expect(s.stopAt!).toBeLessThanOrEqual(1 + 0.5 + 0.05 + 1e-9);
    expect(e.schedule(100)).toBe(0);
  });

  it('a clock that ran ahead of the music starts the next bar now, not in the past', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    e.start(p);
    e.schedule(1);
    ctx.advance(30);
    const before = ctx.started.length;
    e.schedule(ctx.currentTime + AHEAD_S);
    for (const s of ctx.started.slice(before)) expect(s.startAt!).toBeGreaterThanOrEqual(30);
    // Only the bars due in the next moment, not the thirty seconds missed.
    expect(e.position!.bar).toBeLessThanOrEqual(3);
  });

  it('a change of world fades one piece out and the next in', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    e.start(PIECES.map);
    e.schedule(2);
    e.change(PIECES.temple);
    expect(e.piece).toBe(PIECES.temple);
    e.change(PIECES.temple); // the same world again: nothing changes
    expect(e.piece).toBe(PIECES.temple);
  });

  it('dips under a sound of the game, and further and longer under a win or loss card', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    e.start(p);
    const duck = duckGain(ctx);
    e.duck('effect');
    expect(duck.gain.events.find((x) => x.kind === 'target')!.value).toBe(DUCK.effect.depth);
    ctx.advance(2);
    e.duck('end');
    const last = () => duck.gain.events.filter((x) => x.kind === 'target').slice(-2);
    expect(last()[0].value).toBe(DUCK.end.depth);
    // A tap during the card's dip doesn't cut it short.
    ctx.advance(1);
    const n = duck.gain.events.length;
    e.duck('effect');
    expect(duck.gain.events.length).toBe(n);
    ctx.advance(DUCK.end.hold);
    e.duck('effect');
    expect(last()[0].value).toBe(DUCK.effect.depth);
    expect(DUCK.end.depth).toBeLessThan(DUCK.effect.depth);
  });
});

/** The duck gain: the node the engine connects to the speakers. */
function duckGain(ctx: FakeContext) {
  return nodesTo(ctx, ctx.destination)[0] as FakeGain;
}
/** The current run's gain: the last node connected to the duck. */
function runGain(ctx: FakeContext) {
  const to = nodesTo(ctx, duckGain(ctx));
  return to[to.length - 1] as FakeGain;
}
const made = new WeakMap<FakeContext, unknown[]>();
function nodesTo(ctx: FakeContext, target: unknown) {
  return (made.get(ctx) ?? []).filter((n) => (n as FakeGain).outs?.has(target as FakeGain));
}
// Keep every node a context makes, so the tests can find the graph.
for (const name of ['createGain', 'createOscillator', 'createBiquadFilter', 'createDelay', 'createStereoPanner'] as const) {
  const real = FakeContext.prototype[name];
  (FakeContext.prototype as unknown as Record<string, unknown>)[name] = function (this: FakeContext) {
    const node = (real as () => unknown).call(this);
    made.set(this, [...(made.get(this) ?? []), node]);
    return node;
  };
}

/** A player on a fake context, with switches and a clock the test turns. */
function rig() {
  const ctx = new FakeContext();
  const state = { sound: true, music: true, visible: true, heard: true, made: 0 };
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let now = 0;
  let id = 0;
  const player = new MusicPlayer({
    audio: () => (state.made++, asAudio(ctx)),
    sound: () => state.sound,
    music: () => state.music,
    visible: () => state.visible,
    heard: () => state.heard,
    setTimer: (fn, ms) => {
      timers.push({ fn, at: now + ms, id: ++id });
      return id;
    },
    clearTimer: (h) => {
      const k = timers.findIndex((t) => t.id === h);
      if (k >= 0) timers.splice(k, 1);
    },
  });
  /** Lets `ms` pass: the context's clock goes on and due timers run. */
  const pass = (ms: number) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      if (ctx.state === 'running') ctx.advance((next.at - now) / 1000);
      now = next.at;
      next.fn();
    }
    if (ctx.state === 'running') ctx.advance((end - now) / 1000);
    now = end;
  };
  const notes = () => ctx.started.length;
  return { ctx, state, player, timers, pass, notes };
}

describe('the player', () => {
  it('waits for the first touch: no context, no timer, no note before it', () => {
    const r = rig();
    r.player.update();
    r.pass(5000);
    expect(r.state.made).toBe(0);
    expect(r.timers).toHaveLength(0);
    expect(r.notes()).toBe(0);
    r.player.unlock();
    r.pass(1000);
    expect(r.player.playing).toBe(true);
    expect(r.notes()).toBeGreaterThan(0);
  });

  it('keeps a second and a half ahead while it plays, twice a second', () => {
    const r = rig();
    r.player.unlock();
    r.pass(60_000);
    expect(r.player.ticks).toBeGreaterThanOrEqual(119);
    expect(r.player.ticks).toBeLessThanOrEqual(122);
    const latestStart = Math.max(...r.ctx.started.map((s: FakeSource) => s.startAt!));
    expect(latestStart).toBeLessThanOrEqual(r.ctx.currentTime + AHEAD_S + 0.1);
  });

  for (const which of ['sound', 'music'] as const) {
    it(`${which === 'sound' ? 'Sound' : 'Music'} off: silent at once, and no timer or note at all until it is on again`, () => {
      const r = rig();
      r.player.unlock();
      r.pass(3000);
      r.state[which] = false;
      r.player.update();
      expect(r.player.playing).toBe(false);
      expect(r.player.ticking).toBe(false);
      const ticks = r.player.ticks;
      const notes = r.notes();
      r.pass(60_000);
      expect(r.player.ticks).toBe(ticks);
      expect(r.notes()).toBe(notes);
      r.state[which] = true;
      r.player.update();
      r.pass(1000);
      expect(r.player.playing).toBe(true);
      expect(r.notes()).toBeGreaterThan(notes);
    });
  }

  it('off from the start: the first touch makes no context and no note', () => {
    const r = rig();
    r.state.music = false;
    r.player.unlock();
    r.pass(10_000);
    expect(r.state.made).toBe(0);
    expect(r.notes()).toBe(0);
    expect(r.player.ticks).toBe(0);
  });

  it('a hidden page stops the timer; shown again, it waits until sounds are heard, then fades in where it left off', () => {
    const r = rig();
    r.player.unlock();
    r.pass(40_000);
    const barBefore = r.player.musicEngine!.position!.bar;
    r.state.visible = false;
    r.state.heard = false;
    r.player.update();
    expect(r.player.playing).toBe(false);
    expect(r.player.ticking).toBe(false);
    const notes = r.notes();
    r.pass(30_000);
    expect(r.notes()).toBe(notes);

    r.state.visible = true;
    r.player.update();
    r.pass(2000);
    expect(r.notes(), 'nothing while the game catches up').toBe(notes);
    r.state.heard = true;
    r.pass(600);
    expect(r.player.playing).toBe(true);
    expect(r.notes()).toBeGreaterThan(notes);
    const bar = r.player.musicEngine!.position!.bar;
    expect(bar).toBeGreaterThan(barBefore);
    expect((bar - 1) % 8).toBe(0);
  });

  it('a context that is not running (a call came in) gets no notes, and the music starts again after', () => {
    const r = rig();
    r.player.unlock();
    r.pass(5000);
    r.ctx.state = 'interrupted';
    r.pass(600);
    expect(r.player.playing).toBe(false);
    const notes = r.notes();
    r.pass(20_000);
    expect(r.notes()).toBe(notes);
    r.ctx.state = 'running';
    r.pass(600);
    expect(r.player.playing).toBe(true);
    expect(r.notes()).toBeGreaterThan(notes);
  });

  it('plays the map piece, then the piece of the world of the level opened', () => {
    const r = rig();
    r.player.unlock();
    r.pass(2000);
    expect(r.player.musicEngine!.piece).toBe(PIECES.map);
    r.player.setScene('lagoon');
    expect(r.player.musicEngine!.piece).toBe(PIECES.lagoon);
    r.player.setScene('map');
    expect(r.player.musicEngine!.piece).toBe(PIECES.map);
  });

  it('a scene chosen before the music starts is the one it starts with', () => {
    const r = rig();
    r.player.setScene('citadel');
    r.player.unlock();
    r.pass(1000);
    expect(r.player.musicEngine!.piece).toBe(PIECES.citadel);
  });

  it("dips under the game's sounds, not under its own notes", () => {
    const r = rig();
    r.player.unlock();
    r.pass(2000);
    const duck = duckGain(r.ctx);
    const before = duck.gain.events.length;
    r.player.heardSound(r.ctx.started[0] as unknown as AudioScheduledSourceNode);
    expect(duck.gain.events.length).toBe(before);
    r.player.heardSound(r.ctx.createOscillator() as unknown as AudioScheduledSourceNode);
    expect(duck.gain.events.length).toBeGreaterThan(before);
  });
});
