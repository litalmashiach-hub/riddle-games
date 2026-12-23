/**
 * A stand-in for a Web Audio context, for the unit tests of the music and of the game's loudness: it keeps
 * the graph and the times that the code asks for, and plays nothing. Only what those tests use is here.
 */
type Event = { kind: string; value: number; at: number; tc?: number };

export class FakeParam {
  value: number;
  events: Event[] = [];
  constructor(value = 0) {
    this.value = value;
  }
  setValueAtTime(value: number, at: number) {
    this.events.push({ kind: 'set', value, at });
    return this;
  }
  linearRampToValueAtTime(value: number, at: number) {
    this.events.push({ kind: 'ramp', value, at });
    return this;
  }
  exponentialRampToValueAtTime(value: number, at: number) {
    this.events.push({ kind: 'exponential', value, at });
    return this;
  }
  setTargetAtTime(value: number, at: number, tc: number) {
    this.events.push({ kind: 'target', value, at, tc });
    return this;
  }
  cancelScheduledValues(at: number) {
    this.events = this.events.filter((e) => e.at < at);
    return this;
  }
  cancelAndHoldAtTime(at: number) {
    return this.cancelScheduledValues(at);
  }
  /**
   * What the parameter is at `t`, as a browser works it out: `value` until the first event, then each event in
   * the order of its time. A ramp runs from the event before it to its own time; a target is approached from
   * its time on, until the next event. `value` itself never moves with the events (as in the one browser
   * that reads back only what was set by hand). A ramp with no event before it is not played out here.
   */
  valueAt(t: number) {
    let v = this.value;
    let from = -Infinity;
    let target: Event | null = null;
    const settle = (at: number) => {
      if (target) v = target.value + (v - target.value) * Math.exp(-(at - target.at) / target.tc!);
      target = null;
    };
    for (const e of [...this.events].sort((a, b) => a.at - b.at)) {
      if (e.kind === 'ramp' || e.kind === 'exponential') {
        settle(from);
        if (t < e.at) {
          if (from === -Infinity) return v;
          const part = (t - from) / (e.at - from);
          return e.kind === 'ramp' ? v + (e.value - v) * part : v * (e.value / v) ** part;
        }
        v = e.value;
      } else {
        if (t < e.at) break;
        settle(e.at);
        if (e.kind === 'set') v = e.value;
        else target = e;
      }
      from = e.at;
    }
    settle(t);
    return v;
  }
}

export class FakeNode {
  outs = new Set<FakeNode | FakeParam>();
  constructor(readonly ctx: FakeContext) {}
  connect<T extends FakeNode | FakeParam>(to: T): T {
    this.outs.add(to);
    return to;
  }
  disconnect() {
    this.outs.clear();
  }
}

export class FakeGain extends FakeNode {
  gain = new FakeParam(1);
}

export class FakeSource extends FakeNode {
  type = 'sine';
  frequency = new FakeParam(440);
  detune = new FakeParam(0);
  startAt: number | null = null;
  stopAt: number | null = null;
  private ended: (() => void)[] = [];
  get context() {
    return this.ctx;
  }
  start(at = 0) {
    if (this.startAt !== null) throw new Error('started twice');
    this.startAt = at;
    this.ctx.started.push(this);
  }
  stop(at = 0) {
    if (this.startAt === null) throw new Error('stopped before start');
    this.stopAt = at;
  }
  addEventListener(type: string, fn: () => void) {
    if (type === 'ended') this.ended.push(fn);
  }
  /** Ends the note, as the context would once its stop time has passed. */
  end() {
    for (const fn of this.ended.splice(0)) fn();
  }
}

export class FakeContext {
  currentTime = 0;
  state: string = 'running';
  sampleRate = 48000;
  destination = new FakeNode(this);
  started: FakeSource[] = [];
  createGain() {
    return new FakeGain(this);
  }
  createOscillator() {
    return new FakeSource(this);
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(this), { type: 'lowpass', frequency: new FakeParam(350), Q: new FakeParam(1) });
  }
  createDelay() {
    return Object.assign(new FakeNode(this), { delayTime: new FakeParam(0) });
  }
  createStereoPanner() {
    return Object.assign(new FakeNode(this), { pan: new FakeParam(0) });
  }
  /** Moves the clock on, and ends every note whose stop time has passed. */
  advance(seconds: number) {
    this.currentTime += seconds;
    for (const s of this.started) if (s.stopAt !== null && s.stopAt <= this.currentTime) s.end();
  }
}

/** The fake, typed as the real thing for the code under test. */
export const asAudio = (c: FakeContext) => c as unknown as BaseAudioContext;
