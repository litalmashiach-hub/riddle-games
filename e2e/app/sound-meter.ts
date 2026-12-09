/**
 * TEST ONLY (branch test/undo-sounds-webkit-FKnPZ, never for merging). A listening probe for the app's web view,
 * put into dist-app/index.html before the game's own code (prepare-app-build.ts), the same in both builds.
 *
 * It is the meter of the Chrome check of #224 (task NgoeA), made to work in Safari's engine (WebKit) as well:
 * - every connection to the engine's speaker output goes through a meter on the audio thread: an AudioWorklet
 *   where the page has one, else a ScriptProcessor. It logs the loudness of each 128-sample block with its time on
 *   the sound clock. A sound that was started and then faded out shows as a fall; one still playing shows as level;
 * - every sound start and stop is logged with its time, the function that asked for it (read from the stack, in
 *   V8's form and in JavaScriptCore's) and `window.event` at that moment.
 * It plays nothing and changes no sound: the meter passes what it hears on to the speaker unchanged.
 */
export const SOUND_METER = () => {
  type N = AudioNode & { __outs?: number; __rec?: any };
  const W = window as any;
  if (W.__qa) return;
  const engines: AudioContext[] = [];
  const blocks: number[][] = []; // [time, rms, peak]
  const recs: any[] = [];
  const info: any = { kind: '', errors: [] as string[], made: 0 };
  const realConnect = AudioNode.prototype.connect as any;
  const realDisconnect = AudioNode.prototype.disconnect as any;
  const src = `
    class M extends AudioWorkletProcessor {
      constructor(){ super(); this.buf=[]; }
      process(inputs, outputs){
        const ch = inputs[0] && inputs[0][0];
        let s=0, p=0;
        if (ch) for (let i=0;i<ch.length;i++){ const v=Math.abs(ch[i]); s+=v*v; if(v>p)p=v; }
        const r = ch ? Math.sqrt(s/ch.length) : 0;
        const o = outputs[0];
        if (ch && o) for (const c of o) c.set(ch);
        this.buf.push(currentTime, r, p);
        if (this.buf.length >= 60) { this.port.postMessage(this.buf); this.buf=[]; }
        return true;
      }
    }
    registerProcessor('qa-meter', M);`;
  let url = '';
  try {
    url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
  } catch (e) {
    info.errors.push('blob: ' + e);
  }
  const push = (t: number, r: number, p: number) => {
    blocks.push([t, r, p]);
    if (blocks.length > 200000) blocks.splice(0, 50000);
  };
  function scriptMeter(c: AudioContext, tap: GainNode, why: string) {
    // 256 frames: the smallest buffer a ScriptProcessor takes. Its input reaches it about two buffers before
    // `playbackTime`, so the time of each block is set back by that much (good to about 6 ms at 44.1 kHz).
    const size = 256;
    const sp = c.createScriptProcessor(size, 1, 1);
    sp.onaudioprocess = (e: AudioProcessingEvent) => {
      const ch = e.inputBuffer.getChannelData(0);
      const out = e.outputBuffer.getChannelData(0);
      out.set(ch);
      const t0 = e.playbackTime - (2 * size) / c.sampleRate;
      for (let k = 0; k < size; k += 128) {
        let s = 0;
        let p = 0;
        for (let i = k; i < k + 128; i++) {
          const v = Math.abs(ch[i]);
          s += v * v;
          if (v > p) p = v;
        }
        push(t0 + k / c.sampleRate, Math.sqrt(s / 128), p);
      }
    };
    realConnect.call(tap, sp);
    realConnect.call(sp, c.destination);
    (c as any).__meter = sp;
    info.kind = 'ScriptProcessor (' + why + ')';
    W.__qaReady = true;
  }
  function setup(c: AudioContext) {
    info.made++;
    const tap = c.createGain();
    (c as any).__tap = tap;
    const worklet = (c as any).audioWorklet;
    if (!worklet || typeof W.AudioWorkletNode !== 'function' || !url) {
      scriptMeter(c, tap, `no AudioWorklet here: audioWorklet ${typeof worklet}, AudioWorkletNode ${typeof W.AudioWorkletNode}, secure ${W.isSecureContext}`);
      return;
    }
    worklet.addModule(url).then(
      () => {
        const m = new W.AudioWorkletNode(c, 'qa-meter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
        m.port.onmessage = (e: MessageEvent) => {
          const d = e.data as number[];
          for (let i = 0; i < d.length; i += 3) push(d[i], d[i + 1], d[i + 2]);
        };
        realConnect.call(tap, m);
        realConnect.call(m, c.destination);
        (c as any).__meter = m;
        info.kind = 'AudioWorklet';
        W.__qaReady = true;
      },
      (e: unknown) => {
        info.errors.push('addModule: ' + e);
        scriptMeter(c, tap, 'AudioWorklet module refused: ' + e);
      },
    );
  }
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = W[name];
    if (typeof Real !== 'function') continue;
    // One class for both names where they are the same engine (iOS has both).
    if (name === 'webkitAudioContext' && W.AudioContext && Real === W.__qaRealAudioContext) {
      W[name] = W.AudioContext;
      continue;
    }
    if (name === 'AudioContext') W.__qaRealAudioContext = Real;
    W[name] = class extends Real {
      constructor(o?: AudioContextOptions) {
        super(o);
        engines.push(this as any);
        setup(this as any);
      }
    };
  }
  AudioNode.prototype.connect = function (this: N, dest: any, ...rest: any[]) {
    this.__outs = (this.__outs ?? 0) + 1;
    if (dest instanceof AudioDestinationNode && (dest.context as any).__tap) {
      realConnect.call(this, (dest.context as any).__tap, ...rest);
      return dest;
    }
    return realConnect.call(this, dest, ...rest);
  } as any;
  AudioNode.prototype.disconnect = function (this: N, ...args: any[]) {
    this.__outs = args.length === 0 ? 0 : Math.max(0, (this.__outs ?? 1) - 1);
    if (args[0] instanceof AudioDestinationNode && (args[0].context as any).__tap) return realDisconnect.call(this, (args[0].context as any).__tap, ...args.slice(1));
    return realDisconnect.apply(this, args);
  } as any;
  // The functions that asked for a sound, nearest first: "tone<win<onWon". V8 writes "at name (url)", JavaScriptCore
  // "name@url"; this meter's own frames and nameless ones are left out.
  const OWN = /^(lines|start|stop|qaStart|qaStop)$/;
  const names = () =>
    (new Error().stack ?? '')
      .split('\n')
      .map((l) => (l.match(/at (?:async )?(?:Object\.)?([\w$.<>]+)(?: \[as \w+\])? \(/) ?? l.match(/^\s*(?:async )?\*?([\w$.<>]+)@/))?.[1])
      // "jw.source" and "OscillatorNode.qaStart" by their own names alone, so the same function reads the same in both engines.
      .map((n) => n?.replace(/^.*\./, ''))
      .filter((n): n is string => !!n && n.length > 2 && !OWN.test(n))
      .slice(0, 4)
      .join('<');
  // TEST ONLY (8kKF7): each audio parameter keeps the last value set on it, so an oscillator's start can say its
  // pitch (WebKit gives no function names here: the Moonbeam crystal's ping is the only sine at 2637 Hz).
  try {
    const setV = AudioParam.prototype.setValueAtTime as any;
    AudioParam.prototype.setValueAtTime = function (this: any, v: number, t: number) {
      if (this.__v === undefined) this.__v = v;
      return setV.call(this, v, t);
    } as any;
  } catch (e) {
    info.errors.push('param: ' + e);
  }
  const protos: any[] = [];
  for (const n of ['AudioScheduledSourceNode', 'AudioBufferSourceNode', 'OscillatorNode', 'ConstantSourceNode']) if (typeof W[n] === 'function') protos.push(W[n].prototype);
  for (const proto of protos) {
    if (Object.prototype.hasOwnProperty.call(proto, 'start')) {
      const start = proto.start as any;
      proto.start = function qaStart(this: N, when?: number, ...rest: number[]) {
        const ctx = (this as any).context as AudioContext;
        const now = ctx.currentTime;
        const at = Math.max(when ?? 0, now);
        const buffer = typeof AudioBufferSourceNode === 'function' && this instanceof AudioBufferSourceNode ? this.buffer : null;
        const rec = { t: performance.now(), clock: now, seq: recs.length, name: names() || '?', when: at, stops: [] as number[][], natural: buffer && !(this as any).loop ? at + (rest[1] ?? buffer.duration) : Infinity, ev: W.event?.type ?? '', heard: false };
        // The raw stack of the first sounds, to see how this engine writes it (names come out empty in WebKit).
        if (recs.length < 40) (rec as any).raw = (new Error().stack ?? '').split('\n').slice(0, 8).map((l: string) => l.slice(0, 120));
        const osc = typeof OscillatorNode === 'function' && this instanceof OscillatorNode ? (this as any) : null;
        if (osc) (rec as any).freq = Math.round(osc.frequency.__v ?? osc.frequency.value);
        if (osc) (rec as any).wave = osc.type;
        this.__rec = rec;
        recs.push(rec);
        const r = start.call(this, when, ...rest);
        rec.heard = (this.__outs ?? 0) > 0;
        return r;
      };
    }
    if (Object.prototype.hasOwnProperty.call(proto, 'stop')) {
      const stop = proto.stop as any;
      proto.stop = function qaStop(this: N, when?: number) {
        const now = ((this as any).context as AudioContext).currentTime;
        this.__rec?.stops.push([now, Math.max(when ?? 0, now)]);
        return stop.call(this, when);
      };
    }
  }
  W.__qa = {
    engines,
    blocks,
    recs,
    info,
    marks: [] as any[],
    clock: () => engines[0]?.currentTime ?? 0,
    mark(kind: string, extra?: unknown) {
      W.__qa.marks.push({ kind, t: performance.now(), clock: engines[0]?.currentTime ?? 0, seq: recs.length, ev: W.event?.type ?? '', extra });
    },
    /** What the meter and the engine are, for the run's log. */
    about() {
      const c = engines[0] as any;
      return {
        meter: info.kind,
        errors: info.errors,
        engines: engines.length,
        made: info.made,
        state: c?.state ?? null,
        clock: c?.currentTime ?? null,
        sampleRate: c?.sampleRate ?? null,
        baseLatency: c?.baseLatency ?? null,
        outputLatency: c?.outputLatency ?? null,
        blocks: blocks.length,
        lastBlock: blocks[blocks.length - 1] ?? null,
        recs: recs.length,
        secure: W.isSecureContext,
        ua: navigator.userAgent,
        worklet: typeof W.AudioWorkletNode,
        webkitAC: typeof W.webkitAudioContext,
      };
    },
  };
};
