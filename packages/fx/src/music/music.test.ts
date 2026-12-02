import { describe, expect, it } from 'vitest';
import { BARS_PER_CYCLE, barSeconds, chordNotes, composeBar, placeOf } from './compose';
import { CHANGE_FADE_S, DUCK, FADE_IN_S, FADE_OUT_S, MusicEngine } from './engine';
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
    const first = e.schedule(1.5);
    expect(first).toBeGreaterThan(0);
    expect(e.position!.bar).toBe(1);
    expect(e.schedule(1.5)).toBe(0); // asked again: nothing new
    ctx.advance(bar);
    e.schedule(ctx.currentTime + 1.5);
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

  it('is silent from the moment a run is made, not only from the time it is to begin', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    ctx.advance(10);
    e.start(p, 12);
    const run = runGain(ctx);
    for (const t of [10, 11, 11.99, 12]) expect(run.gain.valueAt(t), `at ${t} s`).toBe(0);
    expect(run.gain.valueAt(12 + FADE_IN_S / 2)).toBeCloseTo(p.level / 2);
    expect(run.gain.valueAt(12 + FADE_IN_S)).toBeCloseTo(p.level);
  });

  // Out of a level to the map, and into a level of another world before the map's piece has begun: the map's
  // run is stopped ahead of its start time, with notes planned inside its fade.
  for (const gap of [0.1, 0.3, 0.8, 1.19]) {
    it(`a piece given up ${gap} s after it was planned, before it began, is never heard: no burst over its planned notes`, () => {
      const ctx = new FakeContext();
      const e = new MusicEngine(asAudio(ctx));
      e.start(PIECES.meadow);
      e.schedule(AHEAD_S);
      ctx.advance(10);
      const meadow = runGain(ctx);
      const left = ctx.currentTime;
      const before = ctx.started.length;
      e.change(PIECES.map);
      e.schedule(left + AHEAD_S);
      const map = runGain(ctx);
      const mapNotes = ctx.started.slice(before);
      expect(Math.min(...mapNotes.map((s) => s.startAt!)), 'the map piece begins three quarters into the cross-fade').toBeCloseTo(left + CHANGE_FADE_S * 0.75);
      ctx.advance(gap);
      e.change(PIECES.temple);
      const temple = runGain(ctx);
      expect(e.piece).toBe(PIECES.temple);
      // Some of the map's notes begin before they are cut: what they sound like is up to the run's gain.
      expect(mapNotes.filter((s) => s.startAt! < s.stopAt!).length, 'notes of the map piece that begin inside its fade').toBeGreaterThan(0);
      for (const s of mapNotes) expect(s.stopAt!).toBeLessThanOrEqual(left + gap + CHANGE_FADE_S + 0.05 + 1e-9);
      for (let t = left; t <= left + gap + CHANGE_FADE_S + 0.1; t += 0.01) expect(map.gain.valueAt(t), `the map piece's volume ${(t - left).toFixed(2)} s after it was planned`).toBe(0);
      // The piece that was playing still fades from its own level, and the one that is wanted from silence.
      expect(meadow.gain.valueAt(left)).toBeCloseTo(PIECES.meadow.level);
      expect(meadow.gain.valueAt(left + CHANGE_FADE_S / 2)).toBeCloseTo(PIECES.meadow.level / 2);
      expect(meadow.gain.valueAt(left + CHANGE_FADE_S)).toBe(0);
      const templeAt = left + gap + CHANGE_FADE_S * 0.75;
      expect(temple.gain.valueAt(templeAt)).toBe(0);
      expect(temple.gain.valueAt(templeAt + FADE_IN_S)).toBeCloseTo(PIECES.temple.level);
    });
  }

  it('a stop fades from the volume of the moment, worked out and not read back: half way into the fade-in, and after it', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    e.start(p);
    e.schedule(AHEAD_S);
    const early = runGain(ctx);
    // A browser without cancelAndHoldAtTime, whose `value` reads back what was set by hand.
    (early.gain as unknown as { cancelAndHoldAtTime?: unknown }).cancelAndHoldAtTime = undefined;
    ctx.advance(FADE_IN_S / 2);
    e.stop(0.6);
    expect(early.gain.value, 'read back, the volume would be zero').toBe(0);
    expect(early.gain.valueAt(FADE_IN_S / 2)).toBeCloseTo(p.level / 2);
    expect(early.gain.valueAt(FADE_IN_S / 2 + 0.3)).toBeCloseTo(p.level / 4);
    expect(early.gain.valueAt(FADE_IN_S / 2 + 0.6)).toBe(0);
    expect(early.gain.valueAt(FADE_IN_S), 'the fade-in does not go on').toBe(0);

    e.start(p);
    e.schedule(ctx.currentTime + AHEAD_S);
    const late = runGain(ctx);
    ctx.advance(40);
    const now = ctx.currentTime;
    e.stop(0.6);
    expect(late.gain.valueAt(now)).toBeCloseTo(p.level);
    expect(late.gain.valueAt(now + 0.3)).toBeCloseTo(p.level / 2);
    expect(late.gain.valueAt(now + 0.6)).toBe(0);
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
    // Only the bars of the stretch ahead, not the thirty seconds missed.
    expect(e.position!.bar).toBeLessThanOrEqual(1 + Math.ceil(AHEAD_S / bar));
    expect(e.ranDry, 'and it is counted as a hole in the music').toBe(1);
  });

  it('knows the bar that sounds now, behind the bars it has planned', () => {
    const ctx = new FakeContext();
    const e = new MusicEngine(asAudio(ctx));
    e.start(p, 0, 8);
    expect(e.position!.heard).toBe(8);
    e.schedule(AHEAD_S);
    expect(e.position!.bar).toBe(8 + Math.ceil(AHEAD_S / bar));
    expect(e.position!.heard).toBe(8);
    ctx.advance(bar * 2.5);
    expect(e.position!.heard).toBe(10);
    e.schedule(ctx.currentTime + AHEAD_S);
    expect(e.position!.heard).toBe(10);
    expect(e.ranDry).toBe(0);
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
      // A timer held up by a busy page (stall) runs late, at now.
      const at = Math.max(now, next.at);
      if (ctx.state === 'running') ctx.advance((at - now) / 1000);
      now = at;
      next.fn();
    }
    if (ctx.state === 'running') ctx.advance((end - now) / 1000);
    now = end;
  };
  /** The page is busy for `ms`: the sound clock goes on, and no timer runs until the page is free again. */
  const stall = (ms: number) => {
    if (ctx.state === 'running') ctx.advance(ms / 1000);
    now += ms;
  };
  const notes = () => ctx.started.length;
  return { ctx, state, player, timers, pass, stall, notes };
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

  it('keeps twelve seconds ahead while it plays, twice a second', () => {
    const r = rig();
    r.player.unlock();
    for (let k = 0; k < 120; k++) {
      r.pass(500);
      // Planned to at least twelve seconds from the timer's last turn, and to no more than a bar beyond.
      const ahead = r.player.musicEngine!.position!.at - r.ctx.currentTime;
      expect(ahead).toBeGreaterThanOrEqual(AHEAD_S - TICK_MS / 1000 - 1e-6);
      expect(ahead).toBeLessThanOrEqual(AHEAD_S + barSeconds(PIECES.map) + 1e-6);
    }
    expect(r.player.ticks).toBeGreaterThanOrEqual(119);
    expect(r.player.ticks).toBeLessThanOrEqual(122);
    expect(r.player.musicEngine!.ranDry).toBe(0);
    // Notes that ended are let go of: what is kept is what sounds and the twelve seconds to come.
    expect(r.player.musicEngine!.position!.live).toBeLessThan(150);
  });

  for (const scene of ['map', 'meadow', 'citadel'] as const) {
    it(`a page too busy to run a timer for ten seconds (a level's scene is built): the ${scene} piece plays on with no hole`, () => {
      const r = rig();
      r.player.setScene(scene);
      r.player.unlock();
      r.pass(20_000);
      const before = r.player.musicEngine!.position!;
      const notes = r.notes();
      r.stall(10_000);
      // Not one timer turn in those ten seconds, and still the sound clock has not reached the end of the plan:
      const after = r.player.musicEngine!.position!;
      expect(r.notes()).toBe(notes);
      expect(after.at).toBeGreaterThan(r.ctx.currentTime);
      // bar after bar began on time, each with notes of its own, and
      expect(after.heard).toBeGreaterThanOrEqual(before.heard + Math.floor(10 / barSeconds(PIECES[scene])));
      const begun = r.ctx.started.filter((s: FakeSource) => s.startAt! > r.ctx.currentTime - 10 && s.startAt! <= r.ctx.currentTime);
      expect(begun.length).toBeGreaterThan(0);
      // when the timer runs again it goes on from the plan's end, bar for bar.
      r.pass(600);
      expect(r.player.musicEngine!.ranDry).toBe(0);
      expect(r.notes()).toBeGreaterThan(notes);
    });
  }

  it('busy for longer than the plan reaches: counted as a hole, and the music goes on from now', () => {
    const r = rig();
    r.player.unlock();
    r.pass(20_000);
    r.stall(25_000);
    r.pass(600);
    expect(r.player.musicEngine!.ranDry).toBe(1);
    expect(r.player.playing).toBe(true);
    expect(r.player.musicEngine!.position!.at).toBeGreaterThan(r.ctx.currentTime + AHEAD_S - 1);
  });

  for (const which of ['sound', 'music'] as const) {
    it(`${which === 'sound' ? 'Sound' : 'Music'} off cuts the notes planned twelve seconds ahead too, within the fade`, () => {
      const r = rig();
      r.player.unlock();
      r.pass(20_000);
      const now = r.ctx.currentTime;
      expect(Math.max(...r.ctx.started.map((s: FakeSource) => s.startAt!))).toBeGreaterThan(now + 8);
      r.state[which] = false;
      r.player.update();
      for (const s of r.ctx.started) expect(s.stopAt!).toBeLessThanOrEqual(now + FADE_OUT_S + 0.05 + 1e-9);
      const gain = runGain(r.ctx).gain.events;
      expect(gain[gain.length - 1]).toMatchObject({ kind: 'ramp', value: 0, at: now + FADE_OUT_S });
    });
  }

  it('a call (an interrupted context) cuts the planned notes at the next turn', () => {
    const r = rig();
    r.player.unlock();
    r.pass(20_000);
    r.ctx.state = 'interrupted';
    r.pass(600);
    const now = r.ctx.currentTime;
    for (const s of r.ctx.started) expect(s.stopAt!).toBeLessThanOrEqual(now + 0.05 + 0.05 + 1e-9);
  });

  it('an interruption that begins and ends between two timer turns: the run whose notes were cut is given up at once, and the music is back as soon as the engine runs', () => {
    const r = rig();
    r.player.unlock();
    r.pass(20_100); // a fifth of the way from one timer turn to the next
    const now = r.ctx.currentTime;
    const old = [...r.ctx.started];
    const ticks = r.player.ticks;
    expect(r.player.musicEngine!.position!.at, 'notes are planned far ahead').toBeGreaterThan(now + AHEAD_S - 5);
    // soundLife.ts cuts every started note as the engine says "interrupted" and tells the player (music.ts);
    // music.ts passes the engine's change of state on as well.
    r.ctx.state = 'interrupted';
    r.player.soundCut(asAudio(r.ctx));
    r.player.look();
    expect(r.player.playing, 'the run whose notes are gone is over').toBe(false);
    for (const s of old) expect(s.stopAt!).toBeLessThanOrEqual(now + 0.05 + 0.05 + 1e-9);
    expect(r.notes(), 'no notes for an interrupted engine').toBe(old.length);
    // The interruption ends by itself, before the timer has had a turn of its own.
    r.ctx.state = 'running';
    r.player.look();
    expect(r.player.playing, 'a new run, at once').toBe(true);
    const fresh = r.ctx.started.slice(old.length);
    expect(fresh.length).toBeGreaterThan(0);
    expect(Math.min(...fresh.map((s: FakeSource) => s.startAt!)), 'its first note is due within the second').toBeLessThan(now + 1);
    expect(r.player.musicEngine!.position!.at, 'and twelve seconds are planned again').toBeGreaterThanOrEqual(now + AHEAD_S);
    expect(runGain(r.ctx).gain.valueAt(now), 'it fades in from silence').toBe(0);
    expect(r.player.musicEngine!.ranDry).toBe(0);
    // One timer goes on, not two.
    r.pass(10_000);
    expect(r.player.ticks - ticks).toBeGreaterThanOrEqual(2 + 19);
    expect(r.player.ticks - ticks).toBeLessThanOrEqual(2 + 21);
    expect(r.player.playing).toBe(true);
  });

  it('told of the cut alone, with the engine running again before anyone looked: the music is back at the next timer turn', () => {
    const r = rig();
    r.player.unlock();
    r.pass(20_100);
    const now = r.ctx.currentTime;
    const old = r.notes();
    r.player.soundCut(asAudio(r.ctx));
    expect(r.player.playing).toBe(false);
    expect(r.player.ticking, 'its timer still runs').toBe(true);
    r.pass(TICK_MS);
    expect(r.player.playing).toBe(true);
    const fresh = r.ctx.started.slice(old);
    expect(Math.min(...fresh.map((s: FakeSource) => s.startAt!)), 'well within two seconds').toBeLessThan(now + 1);
  });

  it('a cut on another engine changes nothing; nor does a look while the music is off', () => {
    const r = rig();
    r.player.unlock();
    r.pass(20_100);
    const planned = r.player.musicEngine!.position!.at;
    r.player.soundCut(asAudio(new FakeContext()));
    expect(r.player.playing).toBe(true);
    expect(Math.max(...r.ctx.started.map((s: FakeSource) => s.stopAt!)), 'its planned notes are left alone').toBeGreaterThan(planned - 5);
    // Every engine was cut (the page is hidden): the music's too.
    r.player.soundCut();
    expect(r.player.playing).toBe(false);

    r.state.music = false;
    r.player.update();
    const ticks = r.player.ticks;
    const notes = r.notes();
    r.player.look();
    r.player.soundCut(asAudio(r.ctx));
    r.pass(5000);
    expect(r.player.ticks).toBe(ticks);
    expect(r.player.ticking).toBe(false);
    expect(r.notes()).toBe(notes);
  });

  it("a level of another world: the old piece's planned notes are cut within the cross-fade, and the new piece is planned at once, before any timer turn", () => {
    const r = rig();
    r.player.unlock();
    r.pass(20_000);
    const now = r.ctx.currentTime;
    const old = [...r.ctx.started];
    const ticks = r.player.ticks;
    r.player.setScene('meadow');
    expect(r.player.ticks).toBe(ticks);
    for (const s of old) expect(s.stopAt!).toBeLessThanOrEqual(now + CHANGE_FADE_S + 0.05 + 1e-9);
    const fresh = r.ctx.started.slice(old.length);
    expect(fresh.length).toBeGreaterThan(0);
    const starts = fresh.map((s: FakeSource) => s.startAt!);
    // The new piece comes in under the old one's fade, and is planned twelve seconds on.
    expect(Math.min(...starts)).toBeGreaterThanOrEqual(now + CHANGE_FADE_S * 0.75 - 1e-9);
    expect(Math.min(...starts)).toBeLessThan(now + CHANGE_FADE_S + barSeconds(PIECES.meadow));
    expect(r.player.musicEngine!.position!.at).toBeGreaterThanOrEqual(now + AHEAD_S);
    // Ten busy seconds right after the tap: the new piece plays through them.
    r.stall(10_000);
    r.pass(600);
    expect(r.player.musicEngine!.ranDry).toBe(0);
    expect(r.player.musicEngine!.piece).toBe(PIECES.meadow);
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
    const heardBefore = r.player.musicEngine!.position!.heard;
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
    // From the start of the block after the bar that was sounding, not after the bars that were only planned.
    const heard = r.player.musicEngine!.position!.heard;
    expect(heard).toBe(Math.ceil((heardBefore + 1) / 8) * 8);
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
