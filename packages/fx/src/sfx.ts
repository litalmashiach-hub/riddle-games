import { liftOutput } from './loudness';
import { useSettings } from './settings';

/**
 * Tiny synthesized sound effects (WebAudio), so levels get sound with no audio files.
 * Swap for recorded sounds later if wanted.
 */
let ctx: AudioContext | null = null;
const audio = () => {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      // No engine to be had now (a page that isn't fully shown may be refused one): the game plays on in silence,
      // and asks again at the next sound.
      return null;
    }
    try {
      liftOutput(ctx);
    } catch {
      // No limiter to be had, or refused: the sound stays at the level it is written at, straight to the speakers.
      // The gain is not put in without it, since many copies of a sound at once would clip.
    }
  }
  // A refused restart (iOS may refuse one until the player's next touch) is only silence: nobody waits for it.
  if (ctx.state === 'suspended') {
    try {
      void Promise.resolve(ctx.resume()).catch(() => {});
    } catch {
      // As above.
    }
  }
  return ctx;
};

/**
 * Wraps a function that plays a sound, so that whatever the sound engine does can never reach the game: an error
 * thrown while a sound is built or started is swallowed, and the move, the save or the win that asked for the
 * sound goes on as if it had sounded. Every sound helper of the game is wrapped so: the effects below, and each
 * level's own (apps/web/src/soundFailure.test.ts plays them all on an engine that throws at every call).
 */
export function soundSafe<A extends unknown[]>(play: (...args: A) => unknown): (...args: A) => void {
  return (...args: A) => {
    try {
      play(...args);
    } catch {
      // A sound that can't be made is not heard; nothing else changes.
    }
  };
}

/** soundSafe for each sound of a set, such as `sfx` or a level's own. */
export function soundSafeAll<T extends Record<keyof T, (...args: never) => unknown>>(sounds: T): { [K in keyof T]: (...args: Parameters<T[K]>) => void } {
  const safe = {} as { [K in keyof T]: (...args: Parameters<T[K]>) => void };
  for (const key of Object.keys(sounds) as (keyof T)[]) safe[key] = soundSafe(sounds[key] as unknown as (...args: Parameters<T[typeof key]>) => unknown);
  return safe;
}

/**
 * The game's one AudioContext, made on first use and asked to run: the only sound engine of a whole sitting.
 * Everything plays on it: the effects above, the music (music.ts) and every level's own sounds. So the touch
 * that lets the effects sound on an iPhone lets the music and a level's sounds sound too, the ring/silent
 * switch and a call treat them all alike, and the page never holds more engines than iOS allows.
 *
 * A level that wants a sound of its own asks for this engine each time it plays one, builds the sound's nodes
 * on it and connects them to `destination`; it never makes an AudioContext (oneSoundEngine.test.ts fails for
 * one, and e2e/tests/one-sound-engine.spec.ts counts the engines of a sitting through every level). That
 * `destination` is the game's own gain and limiter, in front of the speakers (loudness.ts). Null where there is no sound
 * engine at all.
 */
export const gameAudio = (): AudioContext | null => audio();

function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.15, delay = 0, slideTo?: number) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur: number, gain = 0.12, filterFreq = 900, delay = 0) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = filterFreq;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

const on = () => useSettings.getState().sound;

export const sfx = soundSafeAll({
  click: () => on() && tone(660, 0.08, 'triangle', 0.08),
  select: () => on() && tone(520, 0.12, 'sine', 0.1, 0, 780),
  deselect: () => on() && tone(600, 0.12, 'sine', 0.08, 0, 400),
  hop: () => on() && tone(300, 0.18, 'sine', 0.1, 0, 620),
  splash: () => on() && noise(0.5, 0.14, 1200),
  row: () => {
    if (!on()) return;
    noise(0.35, 0.08, 600);
    noise(0.35, 0.08, 600, 0.5);
  },
  denied: () => on() && tone(180, 0.2, 'square', 0.05),
  win: () => {
    if (!on()) return;
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.5, 'triangle', 0.12, i * 0.11));
  },
  lose: () => {
    if (!on()) return;
    tone(330, 0.35, 'sawtooth', 0.06, 0, 220);
    tone(220, 0.6, 'sawtooth', 0.06, 0.3, 110);
  },
  growl: () => on() && tone(90, 0.6, 'sawtooth', 0.1, 0, 60),

  // ---- Cartoon fail-scene sounds ----
  /** Boing for a leap or a bounce. */
  boing: () => on() && tone(180, 0.45, 'sine', 0.14, 0, 720),
  /** A 1.2 s scuffle: thumps, squeaks and swishes. */
  scuffle: () => {
    if (!on()) return;
    for (let i = 0; i < 9; i++) {
      const d = i * 0.13 + Math.random() * 0.05;
      noise(0.12, 0.12, 500 + Math.random() * 1500, d);
      if (i % 2) tone(300 + Math.random() * 700, 0.08, 'square', 0.04, d, 200 + Math.random() * 900);
    }
  },
  /** Two quick bites. */
  chomp: () => {
    if (!on()) return;
    tone(140, 0.07, 'square', 0.1, 0, 80);
    tone(150, 0.07, 'square', 0.1, 0.14, 80);
    noise(0.06, 0.1, 2500, 0);
    noise(0.06, 0.1, 2500, 0.14);
  },
  /** A satisfied little burp. */
  burp: () => {
    if (!on()) return;
    tone(110, 0.35, 'sawtooth', 0.09, 0, 70);
    tone(116, 0.3, 'sawtooth', 0.05, 0.03, 75);
  },
  /** Comedy "wah wah wah waaah". */
  sadTrombone: () => {
    if (!on()) return;
    [392, 370, 349].forEach((f, i) => tone(f, 0.38, 'sawtooth', 0.05, i * 0.42, f * 0.97));
    tone(330, 1.0, 'sawtooth', 0.05, 1.26, 300);
  },
  /** A soft "poof" when a cloud appears or vanishes. */
  poof: () => on() && noise(0.35, 0.12, 700),
  /** A tiny embarrassed squeak. */
  squeak: () => on() && tone(900, 0.15, 'sine', 0.07, 0, 1400),
});
