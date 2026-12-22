/**
 * A listener for the tests of the game's sound. `ear` runs in the page before the game starts
 * (`page.addInitScript(ear)`) and leaves `window.__ear` there. It watches three things:
 *
 * - every sound engine (AudioContext) the page makes, in the order made;
 * - every sound started (an oscillator or a buffer), on which engine, and whether it is connected to anything;
 * - what each engine's output carries: whatever the game connects to an engine's `destination` is also
 *   connected to a meter, an AudioWorklet that reads every sample on the audio thread (stereo mixed down to one
 *   channel) and keeps the highest sample, the mean square and the time above -60 dB of full scale. The meter
 *   sits beside the output and adds nothing to what is heard. It is put in place a moment after its engine is
 *   made (its code is loaded first), so the very first milliseconds of a new engine's first sound can be
 *   missed; what was connected meanwhile is connected to the meter as soon as it is there.
 *
 * e2e/tests/one-sound-engine.spec.ts uses it.
 */

export interface Reading {
  /** Highest sample seen, 1 = full scale. */
  peak: number;
  /** Root mean square of all samples in the window. */
  rms: number;
  /** Milliseconds in which the output was above -60 dB of full scale. */
  loudMs: number;
  /** Milliseconds listened to. */
  ms: number;
}
export interface Ear {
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
export function ear() {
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
