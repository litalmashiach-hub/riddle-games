import { barSeconds, composeBar, midiToHz, type NoteEvent } from './compose';
import type { Piece } from './pieces';

/**
 * Plays a piece (pieces.ts, composed bar by bar in compose.ts) on a Web Audio context: the website's and the
 * app's live AudioContext, or an OfflineAudioContext that renders it to a file.
 *
 * The graph, made for each run of a piece:
 *
 *   pad voices ─► pad low-pass ─┐
 *   bass voice ─────────────────┼─► run gain (fades) ─► duck gain (dips under effects) ─► out
 *   bell voices ─► bell bus ────┤
 *                    └─► echo (delay ⇄ feedback with a low-pass) ─► echo level ─┘
 *
 * Nothing is scheduled but on request: `schedule(until)` makes the notes of every bar that starts before
 * `until`, a bar at a time, and the live player (music.ts) asks for twelve seconds ahead, twice a second,
 * only while music is wanted and can be heard. The notes wait on the sound clock, which the browser runs on a
 * thread of its own, so they sound on time while the page is busy (a level's scene being built) and its timers
 * are held up. A stopped run's notes, the ones that have not begun too, are cut at the end of its fade.
 */

/** Seconds the music takes to come in. */
export const FADE_IN_S = 3;
/** Seconds the music takes to go when it is turned off, or (the longer one) when a level of another world opens. */
export const FADE_OUT_S = 0.6;
export const CHANGE_FADE_S = 1.6;

/** How deep and how long the music dips under the game's sounds. */
export const DUCK = {
  /** A tap, a move, a splash: about 6 dB down, back within a second. */
  effect: { depth: 0.5, hold: 0.35, release: 0.8 },
  /** A win or a loss card: about 12 dB down while its fanfare or trombone plays, back over a few seconds. */
  end: { depth: 0.25, hold: 2.6, release: 2.5 },
} as const;

/** The level of all the music, before each piece's own voice levels. */
export const MUSIC_LEVEL = 1;

interface Run {
  piece: Piece;
  gain: GainNode;
  /** When the fade-in begins, and the volume it ends at: a stop works the volume of the moment out from these. */
  at: number;
  level: number;
  padBus: BiquadFilterNode;
  bellBus: GainNode;
  echo: AudioNode[];
  bar: number;
  nextBarAt: number;
  /** The bars planned and not yet over, oldest first: which one sounds now is read from it. */
  planned: { bar: number; at: number }[];
  nodes: Set<AudioScheduledSourceNode>;
  stopped: boolean;
}

export interface EngineOptions {
  /** Where the music goes: the context's speakers unless said otherwise. */
  out?: AudioNode;
  /** Called with every source node the engine makes, before it starts: the live player knows its own notes by it. */
  onNode?: (node: AudioScheduledSourceNode) => void;
  /** Runs `fn` after `ms`: a stopped run's graph is let go then. The offline render needs none. */
  later?: (fn: () => void, ms: number) => void;
}

export class MusicEngine {
  readonly ctx: BaseAudioContext;
  private readonly duckGain: GainNode;
  private readonly opts: EngineOptions;
  private run: Run | null = null;
  /** Notes made so far: for tests and the report. */
  notesMade = 0;
  /**
   * Times the sound clock overtook the planned notes, so that the music had a hole in it: the page was busy for
   * longer than the notes were planned ahead. For tests and the report.
   */
  ranDry = 0;

  constructor(ctx: BaseAudioContext, opts: EngineOptions = {}) {
    this.ctx = ctx;
    this.opts = opts;
    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = 1;
    this.duckGain.connect(opts.out ?? ctx.destination);
  }

  get piece(): Piece | null {
    return this.run && !this.run.stopped ? this.run.piece : null;
  }

  get playing() {
    return !!this.run && !this.run.stopped;
  }

  /** Begins `piece`, fading in from `at` (now, by default), from its first bar or from `fromBar`. */
  start(piece: Piece, at = this.ctx.currentTime, fromBar = 0) {
    if (this.run && !this.run.stopped) this.stop(FADE_OUT_S);
    const c = this.ctx;
    const gain = c.createGain();
    // Silent from the moment it is made, not only from `at`. A gain is 1 until its first event: a run given up
    // before `at` (a level of another world opened inside the cross-fade) would fade out from full volume,
    // over the notes already planned for it, far louder than the music ever plays.
    gain.gain.value = 0;
    const level = MUSIC_LEVEL * piece.level;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + FADE_IN_S);
    gain.connect(this.duckGain);

    const padBus = c.createBiquadFilter();
    padBus.type = 'lowpass';
    padBus.frequency.value = piece.pad.cutoff;
    padBus.Q.value = 0.5;
    padBus.connect(gain);

    const bellBus = c.createGain();
    bellBus.connect(gain);
    const delay = c.createDelay(4);
    delay.delayTime.value = (60 / piece.bpm) * piece.echo.beats;
    const feedback = c.createGain();
    feedback.gain.value = piece.echo.feedback;
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    const wet = c.createGain();
    wet.gain.value = piece.echo.wet;
    bellBus.connect(delay);
    delay.connect(tone);
    tone.connect(feedback);
    feedback.connect(delay);
    tone.connect(wet);
    wet.connect(gain);

    this.run = { piece, gain, at, level, padBus, bellBus, echo: [delay, feedback, tone, wet], bar: fromBar, nextBarAt: at, planned: [], nodes: new Set(), stopped: false };
  }

  /** Fades the music out over `fade` seconds and cuts every note it still had to play. */
  stop(fade = FADE_OUT_S) {
    const run = this.run;
    if (!run || run.stopped) return;
    run.stopped = true;
    const now = this.ctx.currentTime;
    const g = run.gain.gain;
    // The run's volume of this moment is worked out from its own fade-in, the only thing that ever moved it,
    // and not read back from the browser or left to it to hold: one browser reads back the value last set by
    // hand (zero, since a run is made silent), and how a held value joins the next ramp differs among them.
    // Zero before the fade-in began, so a run given up before then fades from silence to silence.
    const held = run.level * Math.min(1, Math.max(0, (now - run.at) / FADE_IN_S));
    g.cancelScheduledValues(now);
    g.setValueAtTime(held, now);
    g.linearRampToValueAtTime(0, now + fade);
    const end = now + fade + 0.05;
    for (const n of run.nodes) {
      try {
        n.stop(end);
      } catch {
        // Not started, or already stopped.
      }
    }
    const letGo = () => {
      for (const n of [run.gain, run.padBus, run.bellBus, ...run.echo]) n.disconnect();
      run.nodes.clear();
    };
    if (this.opts.later) this.opts.later(letGo, (fade + 0.2) * 1000);
  }

  /** Fades out the piece that plays and brings in `piece`: a level of another world, or back to the map. */
  change(piece: Piece) {
    if (this.piece === piece) return;
    const wasPlaying = this.playing;
    this.stop(wasPlaying ? CHANGE_FADE_S : FADE_OUT_S);
    this.start(piece, this.ctx.currentTime + (wasPlaying ? CHANGE_FADE_S * 0.75 : 0.05));
  }

  /** Until this time, a dip for a win or loss card is under way, and a tap's shorter dip doesn't cut it short. */
  private endDuckUntil = -1;

  /** Dips the music under a sound of the game's. */
  duck(kind: keyof typeof DUCK) {
    const { depth, hold, release } = DUCK[kind];
    const g = this.duckGain.gain;
    const now = this.ctx.currentTime;
    if (kind === 'effect' && now < this.endDuckUntil) return;
    if (kind === 'end') this.endDuckUntil = now + hold;
    holdAt(g, now);
    g.setTargetAtTime(depth, now, 0.03);
    g.setTargetAtTime(1, now + hold, release / 3);
  }

  /**
   * Makes the notes of every bar that starts before `until` (seconds on the context's clock). Returns how many
   * notes it made. A run that fell behind the clock (its timer was held up) starts its next bar just ahead of
   * now rather than playing late notes all at once.
   */
  schedule(until: number): number {
    const run = this.run;
    if (!run || run.stopped) return 0;
    const now = this.ctx.currentTime;
    if (run.nextBarAt < now) {
      run.nextBarAt = now + 0.05;
      this.ranDry++;
    }
    while (run.planned.length > 1 && run.planned[1].at <= now) run.planned.shift();
    let made = 0;
    while (run.nextBarAt < until) {
      const at = run.nextBarAt;
      run.planned.push({ bar: run.bar, at });
      for (const e of composeBar(run.piece, run.bar)) {
        this.play(run, e, at);
        made++;
      }
      run.bar++;
      run.nextBarAt = at + barSeconds(run.piece);
    }
    this.notesMade += made;
    return made;
  }

  /**
   * Where the run is. `bar` is the next bar to be planned and `at` when it begins: the notes are planned up to
   * there. `heard` is the bar that sounds now, which is some bars behind `bar` (the first one, before it begins).
   */
  get position() {
    const run = this.run;
    if (!run) return null;
    const now = this.ctx.currentTime;
    let heard = run.planned.length ? run.planned[0].bar : run.bar;
    for (const b of run.planned) if (b.at <= now) heard = b.bar;
    return { bar: run.bar, at: run.nextBarAt, heard, live: run.nodes.size };
  }

  private source<T extends AudioScheduledSourceNode>(run: Run, node: T, start: number, stop: number): T {
    run.nodes.add(node);
    node.addEventListener('ended', () => run.nodes.delete(node));
    this.opts.onNode?.(node);
    node.start(start);
    node.stop(stop);
    return node;
  }

  private play(run: Run, e: NoteEvent, barAt: number) {
    const c = this.ctx;
    const p = run.piece;
    const beat = 60 / p.bpm;
    const t = barAt + e.beat * beat;
    const len = e.beats * beat;
    const hz = midiToHz(e.midi);

    if (e.voice === 'pad') {
      const attack = Math.min(1.6, len * 0.4);
      const release = 2.2;
      const env = c.createGain();
      const level = p.pad.level * e.vel;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level, t + attack);
      env.gain.setValueAtTime(level, t + len);
      env.gain.linearRampToValueAtTime(0, t + len + release);
      env.connect(run.padBus);
      for (const cents of [-6, 6]) {
        const o = c.createOscillator();
        o.type = p.pad.wave;
        o.frequency.value = hz;
        o.detune.value = cents;
        o.connect(env);
        this.source(run, o, t, t + len + release + 0.05);
      }
      return;
    }

    if (e.voice === 'bass') {
      const env = c.createGain();
      const level = p.bass.level * e.vel;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level, t + 0.08);
      env.gain.setTargetAtTime(0, t + 0.1, Math.max(0.4, len * 0.45));
      env.connect(run.gain);
      // A triangle: its overtones carry the low note to a phone's speaker, which plays nothing of a pure low sine.
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = hz;
      o.connect(env);
      this.source(run, o, t, t + len + 1.2);
      return;
    }

    // A bell: a sine and a quieter, quicker overtone, placed a little left or right.
    const decay = p.bell.decay * (0.75 + 0.25 * Math.min(e.beats, 2));
    const level = p.bell.level * e.vel;
    const env = c.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + 0.012);
    env.gain.setTargetAtTime(0, t + 0.02, decay / 4);
    const shine = c.createGain();
    shine.gain.setValueAtTime(0, t);
    shine.gain.linearRampToValueAtTime(0.22, t + 0.006);
    shine.gain.setTargetAtTime(0, t + 0.01, 0.07);
    let out: AudioNode = env;
    if (typeof c.createStereoPanner === 'function') {
      const pan = c.createStereoPanner();
      pan.pan.value = e.pan;
      env.connect(pan);
      out = pan;
    }
    out.connect(run.bellBus);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = hz;
    o.connect(env);
    const over = c.createOscillator();
    over.type = 'sine';
    over.frequency.value = hz * p.bell.partial;
    over.connect(shine);
    shine.connect(env);
    this.source(run, o, t, t + decay + 0.1);
    this.source(run, over, t, t + 0.6);
  }
}

/** Freezes a parameter at its value of now, so that a new ramp starts from there without a jump. */
function holdAt(param: AudioParam, now: number) {
  const p = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
  if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
  else {
    const v = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(v, now);
  }
}
