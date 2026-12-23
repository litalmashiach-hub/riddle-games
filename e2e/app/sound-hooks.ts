/**
 * TEST ONLY (NLfbo, never for merging). Listens to the game's sound inside the built app.
 *
 * SOUND_HOOK runs in the page before the game's own script. It wraps the browser's audio functions, calls the real
 * ones with the same arguments, and:
 * - notes every sound engine made, its state changes, its clock and whether the game put its own gain in front of the
 *   speakers; every limiter made, its settings and its gain reduction; every error thrown by an audio call (the game
 *   swallows those on purpose);
 * - unless localStorage 'app-test:meter' is 'off', also connects whatever reaches the real speakers, and whatever goes
 *   into a limiter, to a silent meter (DSP below, on the audio thread; on the page's own thread if that is refused).
 */

/** Ten blocks a second: highest sample, mean square and K-weighted mean square (ITU-R BS.1770), after and before the limiter. */
export const DSP = `
class Dsp {
  constructor(rate) {
    this.rate = rate; this.len = Math.round(rate / 10);
    let K = Math.tan(Math.PI * 1681.974450955533 / rate), Q = 0.7071752369554196;
    const Vh = Math.pow(10, 3.999843853973347 / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    let a0 = 1 + K / Q + K * K;
    this.s1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
    K = Math.tan(Math.PI * 38.13547087602444 / rate); Q = 0.5003270373238773;
    a0 = 1 + K / Q + K * K;
    this.s2 = [1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
    this.z = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
    this.clear();
  }
  clear() { this.n = 0; this.pk = [0, 0, 0, 0]; this.ms = [0, 0, 0, 0]; this.k = [0, 0, 0, 0]; this.over = 0; }
  /** chs: [left, right, left before the limiter, right before it], each null when silent. Calls out(block) for each full block. */
  push(chs, n, out) {
    const a = this.s1, b = this.s2;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 4; c++) {
        const x = chs[c] ? chs[c][i] : 0, z = this.z[c], m = Math.abs(x);
        if (m > this.pk[c]) this.pk[c] = m;
        if (m >= 1 && c < 2) this.over++;
        this.ms[c] += x * x;
        const y = a[0] * x + z[0]; z[0] = a[1] * x - a[3] * y + z[1]; z[1] = a[2] * x - a[4] * y;
        const w = b[0] * y + z[2]; z[2] = b[1] * y - b[3] * w + z[3]; z[3] = b[2] * y - b[4] * w;
        this.k[c] += w * w;
      }
      if (++this.n >= this.len) {
        out({ pk: Math.max(this.pk[0], this.pk[1]), ms: (this.ms[0] + this.ms[1]) / 2 / this.n, k: (this.k[0] + this.k[1]) / this.n, over: this.over,
          pkIn: Math.max(this.pk[2], this.pk[3]), msIn: (this.ms[2] + this.ms[3]) / 2 / this.n, kIn: (this.k[2] + this.k[3]) / this.n });
        this.clear();
      }
    }
    for (const z of this.z) for (let i = 0; i < 4; i++) if (Math.abs(z[i]) < 1e-20) z[i] = 0;
  }
}`;

export const SOUND_HOOK = (DSP_SRC: string) => {
  const w = window as any;
  const errors: string[] = [];
  const say = (what: string, e: unknown) => { if (errors.length < 60) errors.push(`${what}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`); };
  let meterOn = true;
  try { meterOn = localStorage.getItem('app-test:meter') !== 'off'; } catch { /* no storage */ }

  type Eng = { ctx: any; speakers: any; made: number; states: [string, number][]; meter: any; waiting: [any, number][]; how: string; blocks: any[]; pcm: Float32Array[] | null; pcmFrom: number; lost: number; limiters: any[]; lifts: any[] };
  const engines: Eng[] = [];
  const of = (c: any) => engines.find((e) => e.ctx === c);
  const calls = { limiterAsked: 0, limiterMade: 0, starts: 0, resumes: 0, resumeRefused: 0 };
  const realConnect = AudioNode.prototype.connect as any;

  const WORKLET = `${DSP_SRC}
registerProcessor('app-test-ear', class extends AudioWorkletProcessor {
  constructor() { super(); this.d = new Dsp(sampleRate); this.at = -1; this.lost = 0; this.rec = false; this.port.onmessage = (e) => { this.rec = e.data; }; }
  process(inputs) {
    const p = inputs[0] || [], q = inputs[1] || [];
    if (this.at >= 0 && currentFrame !== this.at) this.lost += currentFrame - this.at;
    this.at = currentFrame + 128;
    this.d.push([p[0], p[1] || p[0], q[0], q[1] || q[0]], 128, (b) => { b.t = this.at / sampleRate; b.lost = this.lost; this.port.postMessage(b); });
    if (this.rec) { const s = new Float32Array(128); if (p[0]) s.set(p[0]); this.port.postMessage(s, [s.buffer]); }
    return true;
  }
});`;

  const got = (e: Eng, m: any) => {
    if (m instanceof Float32Array) { if (e.pcm) e.pcm.push(m); return; }
    m.wall = Date.now();
    m.red = e.limiters.length ? e.limiters[0].reduction : null;
    e.blocks.push(m);
    if (e.blocks.length > 12000) e.blocks.splice(0, 2000);
  };
  const ready = (e: Eng, node: any, how: string) => {
    const mute = e.ctx.createGain();
    mute.gain.value = 0;
    realConnect.call(node, mute);
    realConnect.call(mute, e.speakers);
    e.meter = node;
    e.how = how;
    for (const [n, input] of e.waiting.splice(0)) attach(e, n, input);
  };
  /** Input 0: what reaches the speakers. Input 1: what goes into a limiter. */
  const attach = (e: Eng, node: any, input: number) => {
    if (!e.meter) { if (meterOn && e.how !== 'refused') e.waiting.push([node, input]); return; }
    try {
      if (e.how === 'page') { if (input === 0) realConnect.call(node, e.meter); else realConnect.call(node, e.meter.__in); }
      else realConnect.call(node, e.meter, 0, input);
    } catch (x) { say('meter connect', x); }
  };
  /** The page's own thread, only where the audio thread takes no meter: it can miss sound while the page is busy, and counts that. */
  const pageMeter = (e: Eng) => {
    try {
      const c = e.ctx;
      const merge = c.createChannelMerger(4);
      const a = c.createGain(), b = c.createGain();
      for (const g of [a, b]) { g.channelCount = 2; g.channelCountMode = 'explicit'; }
      const sa = c.createChannelSplitter(2), sb = c.createChannelSplitter(2);
      realConnect.call(a, sa); realConnect.call(b, sb);
      realConnect.call(sa, merge, 0, 0); realConnect.call(sa, merge, 1, 1); realConnect.call(sb, merge, 0, 2); realConnect.call(sb, merge, 1, 3);
      const sp = c.createScriptProcessor(16384, 4, 1);
      realConnect.call(merge, sp);
      const Dsp = new Function(`${DSP_SRC}; return Dsp;`)();
      const d = new Dsp(c.sampleRate);
      let next = -1;
      sp.onaudioprocess = (ev: any) => {
        const at = ev.playbackTime;
        if (next >= 0 && at - next > 0.01) e.lost += Math.round((at - next) * c.sampleRate);
        next = at + 16384 / c.sampleRate;
        const chs = [0, 1, 2, 3].map((i) => ev.inputBuffer.getChannelData(i));
        let nth = 0;
        d.push(chs, 16384, (blk: any) => { blk.t = at + nth++ * 0.1; blk.lost = e.lost; got(e, blk); });
        if (e.pcm) e.pcm.push(new Float32Array(chs[0]));
      };
      const entry: any = a;
      entry.__in = b;
      realConnect.call(sp, e.speakers);
      e.meter = entry;
      e.how = 'page';
      for (const [n, input] of e.waiting.splice(0)) attach(e, n, input);
    } catch (x) { e.how = 'refused'; say('page meter', x); }
  };
  const listen = (e: Eng) => {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    if (!e.ctx.audioWorklet || localStorage.getItem('app-test:meter') === 'page') { say('meter', 'no audioWorklet here'); pageMeter(e); return; }
    e.ctx.audioWorklet.addModule(url).then(() => {
      const node: any = new AudioWorkletNode(e.ctx, 'app-test-ear', { numberOfInputs: 2, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
      node.port.onmessage = (m: MessageEvent) => got(e, m.data);
      node.onprocessorerror = () => say('meter', 'the processor stopped');
      ready(e, node, 'audio thread');
    }).catch((x: unknown) => { say('meter on the audio thread', x); pageMeter(e); });
  };

  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = w[name];
    if (typeof Real !== 'function') continue;
    w[name] = class extends Real {
      constructor(o?: unknown) {
        super(o);
        const self = this as any;
        const e: Eng = { ctx: self, speakers: self.destination, made: Date.now(), states: [[self.state, Date.now()]], meter: null, waiting: [], how: 'none', blocks: [], pcm: null, pcmFrom: 0, lost: 0, limiters: [], lifts: [] };
        engines.push(e);
        self.addEventListener('statechange', () => e.states.push([self.state, Date.now()]));
        if (meterOn) listen(e);
      }
    };
  }
  const proto = (w.BaseAudioContext ?? w.AudioContext).prototype;
  const realLimiter = proto.createDynamicsCompressor;
  proto.createDynamicsCompressor = function (this: any, ...a: unknown[]) {
    calls.limiterAsked++;
    try {
      const n = realLimiter.apply(this, a);
      calls.limiterMade++;
      of(this)?.limiters.push(n);
      return n;
    } catch (x) { say('createDynamicsCompressor', x); throw x; }
  };
  AudioNode.prototype.connect = function (this: any, ...args: any[]) {
    let r: any;
    try { r = realConnect.apply(this, args); } catch (x) { say(`connect ${this?.constructor?.name} to ${args[0]?.constructor?.name}`, x); throw x; }
    const e = of(this.context);
    if (e) {
      if (args[0] === e.speakers) attach(e, this, 0);
      else if (e.limiters.includes(args[0])) { e.lifts.push(this); attach(e, this, 1); }
    }
    return r;
  } as any;
  for (const P of [w.AudioScheduledSourceNode, w.AudioBufferSourceNode, w.OscillatorNode]) {
    if (!P || !Object.prototype.hasOwnProperty.call(P.prototype, 'start')) continue;
    const start = P.prototype.start;
    P.prototype.start = function (...a: any[]) { calls.starts++; try { return start.apply(this, a); } catch (x) { say('start', x); throw x; } };
  }
  const realResume = w.AudioContext.prototype.resume;
  w.AudioContext.prototype.resume = function (...a: any[]) {
    calls.resumes++;
    const p = realResume.apply(this, a);
    p?.catch?.((x: unknown) => { calls.resumeRefused++; say('resume', x); });
    return p;
  };

  w.__snd = {
    info: () => ({
      wall: Date.now(), secure: w.isSecureContext, visible: document.visibilityState, calls: { ...calls }, errors: errors.slice(), session: w.navigator.audioSession ? `${w.navigator.audioSession.type}/${w.navigator.audioSession.state}` : null,
      engines: engines.map((e) => ({
        state: e.ctx.state, clock: e.ctx.currentTime, rate: e.ctx.sampleRate, base: e.ctx.baseLatency, out: e.ctx.outputLatency, made: e.made, states: e.states.slice(-30), meter: e.how, blocks: e.blocks.length, lost: e.blocks.length ? e.blocks[e.blocks.length - 1].lost : 0,
        destination: e.ctx.destination === e.speakers ? 'the speakers' : `${e.ctx.destination?.constructor?.name}, gain ${e.ctx.destination?.gain?.value}`,
        limiters: e.limiters.map((l) => ({ threshold: l.threshold.value, knee: l.knee.value, ratio: l.ratio.value, attack: l.attack.value, release: l.release.value, reduction: l.reduction })),
        intoLimiter: e.lifts.map((g) => `${g.constructor.name}, gain ${g.gain?.value}`),
      })),
    }),
    blocks: (from: number) => (engines[0]?.blocks ?? []).filter((b) => b.wall >= from).map((b) => [b.t, b.wall, b.pk, b.ms, b.k, b.over, b.pkIn, b.msIn, b.kIn, b.red, b.lost]),
    rec: (on: boolean) => {
      const e = engines[0];
      if (!e?.meter) return false;
      if (on) e.pcm = [];
      if (e.how === 'audio thread') e.meter.port.postMessage(on);
      return e.how;
    },
    /** What was recorded, in halves of full scale as 16-bit numbers (so a sample of up to 2.0 is kept), base64, a second at a time. */
    pcm: (second: number) => {
      const e = engines[0];
      if (!e?.pcm) return null;
      const rate = e.ctx.sampleRate;
      const per = e.pcm[0]?.length ?? 128;
      const a = Math.floor((second * rate) / per), b = Math.floor(((second + 1) * rate) / per);
      const parts = e.pcm.slice(a, b);
      if (!parts.length) return null;
      const out = new Int16Array(parts.length * per);
      parts.forEach((p, i) => p.forEach((x, j) => { out[i * per + j] = Math.max(-32768, Math.min(32767, Math.round(x * 16384))); }));
      let s = '';
      const u = new Uint8Array(out.buffer);
      for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
      return btoa(s);
    },
  };
};
