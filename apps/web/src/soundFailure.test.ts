import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameAudio, MusicPlayer, musicLevelEnded, setMusicScene, sfx, soundSafe, soundSafeAll } from '@riddle/fx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as level03 from '../../../levels/03-two-jugs/src/audio';
import * as level04 from '../../../levels/04-tower-of-hanoi/src/audio';
import { gagSound } from '../../../levels/08-three-jugs/src/Gags';
import * as level10 from '../../../levels/10-four-pillar-tower/src/sounds';
import { vaultSfx } from '../../../levels/12-twelve-coins/src/art';
import { frogSfx } from '../../../levels/13-leapfrog-lagoon/src/sounds';
import { pond as slipperyPond } from '../../../levels/15-slippery-pond/src/audio';
import * as level16 from '../../../levels/16-firefly-jars/src/audio';
import { moonSfx } from '../../../levels/17-moonbeam-mirrors/src/audio';
import { pond as logJam } from '../../../levels/18-log-jam/src/audio';
import { FakeContext, asAudio } from '../../../packages/fx/src/music/fakeAudio';

/**
 * A sound engine that fails can never stop a move, a save or a win.
 *
 * Every sound of the game is made in code, on one engine, from inside the code that plays a move: a level's tap handler
 * makes its sound before it moves the piece, a scene's timer makes one before its next step, and the play screen asked
 * for the fanfare before it kept the stars. So an engine that throws at a call (none known on an iPhone, but a browser
 * may) used to lose taps on every level, the win of level 13 and the scene of level 35 (the sound cut-off check of
 * December 2026, at both iPhone sizes). Now each sound helper swallows its engine's errors (soundSafe in
 * packages/fx/src/sfx.ts), the stars are kept before the fanfare, and a refused restart of the engine is caught.
 *
 * This plays every sound of the shared effects and of each level's own on an engine that throws at every call that
 * makes a sound and refuses every restart. The browser's side is the throw mode of the sound cut-off check, which
 * wins every level by taps with such an engine.
 */

class Refused extends Error {}

/** Throws at every call that makes a sound, and refuses to run again, as no known iPhone does. */
class ThrowingEngine {
  static made = 0;
  state = 'suspended';
  currentTime = 0;
  sampleRate = 48000;
  destination = {};
  resumes = 0;
  constructor() {
    ThrowingEngine.made++;
  }
  resume() {
    this.resumes++;
    return Promise.reject(new Refused('resume refused'));
  }
  addEventListener() {}
}
for (const m of ['createOscillator', 'createGain', 'createBufferSource', 'createBiquadFilter', 'createBuffer', 'createDelay', 'createStereoPanner']) {
  (ThrowingEngine.prototype as unknown as Record<string, () => never>)[m] = () => {
    throw new Refused(`${m} refused`);
  };
}

/** No engine can be made at all. */
class NoEngine {
  constructor() {
    throw new Refused('no engine');
  }
}

const globals = globalThis as unknown as { window?: unknown };
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => void unhandled.push(reason);
/** Lets every settled promise be handled, or found unhandled. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeAll(() => {
  process.on('unhandledRejection', onUnhandled);
  globals.window = { AudioContext: NoEngine };
});
afterAll(() => {
  process.off('unhandledRejection', onUnhandled);
  delete globals.window;
});

/** Every sound of a set, each played with its arguments, or none. */
function playAll(sounds: Record<string, unknown>, args: Record<string, unknown[]> = {}) {
  const names = Object.keys(sounds).filter((k) => typeof sounds[k] === 'function' && !/^use[A-Z]/.test(k));
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) expect(() => (sounds[name] as (...a: unknown[]) => void)(...(args[name] ?? [])), name).not.toThrow();
  return names;
}

describe('a sound engine that fails', () => {
  // First, while no engine can be made: the engine is asked for again at each sound, and none comes.
  it('none can be made: no sound, and nothing stops', () => {
    expect(gameAudio()).toBeNull();
    expect(() => sfx.click()).not.toThrow();
    expect(() => level04.chime(2)).not.toThrow();
  });

  it('throws at every call: no shared effect reaches the game', async () => {
    globals.window = { AudioContext: ThrowingEngine };
    playAll(sfx);
    expect(ThrowingEngine.made).toBe(1);
    await settle();
  });

  it("throws at every call: no level's own sound reaches the game", () => {
    playAll(level03, { pourSound: [600, 'fill'] });
    playAll(level04, { chime: [2] });
    playAll(gagSound);
    playAll(level10);
    playAll(vaultSfx);
    playAll(frogSfx);
    playAll(slipperyPond, { slide: [0.5] });
    playAll(level16, { landSound: ['gold'], jarDoneSound: ['gold'], swarmSound: [500] });
    playAll(moonSfx);
    playAll(logJam);
  });

  it('refuses every restart: the refusal is caught, never left unhandled', async () => {
    const engine = gameAudio() as unknown as ThrowingEngine;
    expect(engine.resumes).toBeGreaterThan(0);
    await settle();
    expect(unhandled.filter((r) => r instanceof Refused)).toEqual([]);
  });

  it('the music: a refused note leaves its timer going, and a refused mixer stops nothing', () => {
    const ctx = new FakeContext();
    const timers: (() => void)[] = [];
    const deps: ConstructorParameters<typeof MusicPlayer>[0] = {
      audio: () => asAudio(ctx) as AudioContext,
      sound: () => true,
      music: () => true,
      visible: () => true,
      heard: () => true,
      setTimer: (fn) => timers.push(fn),
      clearTimer: () => {},
    };
    const player = new MusicPlayer(deps);
    ctx.createOscillator = () => {
      throw new Refused('createOscillator refused');
    };
    expect(() => player.unlock()).not.toThrow();
    expect(player.ticking).toBe(true);
    expect(() => timers.shift()!()).not.toThrow();
    expect(player.ticking).toBe(true);

    const none = new FakeContext();
    none.createGain = () => {
      throw new Refused('createGain refused');
    };
    const quiet = new MusicPlayer({ ...deps, audio: () => asAudio(none) as AudioContext });
    expect(() => quiet.unlock()).not.toThrow();
    expect(() => setMusicScene('map')).not.toThrow();
    expect(() => musicLevelEnded()).not.toThrow();
  });

  it('soundSafe passes the arguments on, and swallows only the throw', () => {
    const heard: unknown[] = [];
    const play = soundSafe((a: number, b: string) => {
      heard.push(a, b);
      throw new Refused('x');
    });
    expect(() => play(1, 'two')).not.toThrow();
    expect(heard).toEqual([1, 'two']);
    const set = soundSafeAll({ one: (n = 3) => void heard.push(n) });
    set.one();
    expect(heard).toEqual([1, 'two', 3]);
  });
});

// ---- The rules in the source: a new level's sounds, and the order of a win ----

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'dist-app' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe('the rules in the source', () => {
  it("each level file that makes a sound of its own wraps it in soundSafe (add its sounds to the test above too)", () => {
    const bare = sourceFiles(join(ROOT, 'levels'))
      .filter((file) => /\bgameAudio\s*\(/.test(readFileSync(file, 'utf8')))
      .filter((file) => !/\bsoundSafe(All)?\s*\(/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file).split(sep).join('/'));
    expect(bare).toEqual([]);
  });

  it('the play screen keeps a win before it asks for any sound', () => {
    const text = readFileSync(join(ROOT, 'apps/web/src/screens/PlayScreen.tsx'), 'utf8');
    const effect = text.slice(text.indexOf('// End-of-level sounds and saving.'));
    const saved = effect.indexOf('onSolved(stars)');
    expect(saved).toBeGreaterThan(0);
    expect(saved).toBeLessThan(effect.indexOf('musicLevelEnded()'));
    expect(saved).toBeLessThan(effect.indexOf('playWhenHeard(sfx.win)'));
  });
});
