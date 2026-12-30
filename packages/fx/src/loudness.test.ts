import { afterEach, describe, expect, it, vi } from 'vitest';
import { GAME_GAIN_DB, LIMIT, LIMIT_MAKEUP_DB, liftOutput } from './loudness';
import { FakeContext, FakeGain, FakeNode, FakeParam, asAudio } from './music/fakeAudio';
import { MusicEngine } from './music/engine';

/** The stand-in for a compressor: its settings, and nothing played. */
class FakeLimiter extends FakeNode {
  threshold = new FakeParam(-24);
  knee = new FakeParam(30);
  ratio = new FakeParam(12);
  attack = new FakeParam(0.003);
  release = new FakeParam(0.25);
}
class Engine extends FakeContext {
  readonly speakers = this.destination;
  createDynamicsCompressor() {
    return new FakeLimiter(this);
  }
}

const outsOf = (node: unknown) => [...(node as FakeNode).outs];
const dB = (gain: number) => 20 * Math.log10(gain);

/** From an engine's `destination` to its speakers there must be the gain, then the limiter, and no other way. */
function expectLifted(ctx: Engine) {
  const lift = ctx.destination as FakeGain;
  expect(lift).toBeInstanceOf(FakeGain);
  const [limiter, ...others] = outsOf(lift) as FakeLimiter[];
  expect(others).toEqual([]);
  expect(limiter).toBeInstanceOf(FakeLimiter);
  expect(outsOf(limiter)).toEqual([ctx.speakers]);
  return { lift, limiter };
}

describe('the gain on the whole game', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('stands, with its limiter, between everything connected to `destination` and the speakers', () => {
    const ctx = new Engine();
    expect(liftOutput(asAudio(ctx))).toBe(ctx);
    const { lift, limiter } = expectLifted(ctx);
    expect(Object.fromEntries(Object.keys(LIMIT).map((k) => [k, limiter[k as keyof typeof LIMIT].value]))).toEqual(LIMIT);
    // The two together: the browser adds the limiter's own makeup gain to this one.
    expect(dB(lift.gain.value) + LIMIT_MAKEUP_DB).toBeCloseTo(GAME_GAIN_DB);
  });

  it('the music goes through it', () => {
    const ctx = new Engine();
    liftOutput(asAudio(ctx));
    const engine = new MusicEngine(asAudio(ctx)) as unknown as { duckGain: FakeGain };
    expect(outsOf(engine.duckGain)).toEqual([ctx.destination]);
  });

  it("the game's one sound engine has it, for the effects and for every level that asks for the engine", async () => {
    vi.stubGlobal('window', { location: { search: '' }, AudioContext: Engine });
    const { gameAudio } = await import('./sfx');
    const engine = gameAudio() as unknown as Engine;
    // Asked again: the same engine, lifted once and not once for each sound.
    expect(gameAudio()).toBe(engine);
    expectLifted(engine);
  });

  /** No limiter in this browser. */
  class WithoutLimiter extends FakeContext {}
  /** A limiter that is refused when it is asked for. */
  class LimiterThrows extends FakeContext {
    createDynamicsCompressor() {
      throw new Error('createDynamicsCompressor refused');
    }
  }
  /** A limiter that is made, but may not be connected to the speakers. */
  class LimiterUnconnected extends FakeContext {
    createDynamicsCompressor() {
      return Object.assign(new FakeLimiter(this), {
        connect: () => {
          throw new Error('connect refused');
        },
      });
    }
  }
  it.each([
    ['is missing', WithoutLimiter],
    ['throws', LimiterThrows],
    ["can't be connected", LimiterUnconnected],
  ])('a limiter that %s costs only the loudness: every sound still plays, on the one engine', async (_, Broken) => {
    const engines: FakeContext[] = [];
    vi.stubGlobal('window', {
      location: { search: '' },
      AudioContext: class extends Broken {
        readonly speakers = this.destination;
        constructor() {
          super();
          engines.push(this);
        }
      },
    });
    const { gameAudio, sfx } = await import('./sfx');
    // A level asks for the engine from inside a tap (level 17 on every one), so a throw here would lose the tap.
    expect(gameAudio).not.toThrow();
    const engine = gameAudio() as unknown as FakeContext & { speakers: FakeNode };
    sfx.click();
    sfx.select();
    expect(engines).toEqual([engine]);
    expect(engine.started).toHaveLength(2);
    // Each goes straight to the speakers, at the level it is written at.
    for (const note of engine.started) {
      const [volume] = outsOf(note);
      expect(outsOf(volume)).toEqual([engine.speakers]);
    }
  });
});
