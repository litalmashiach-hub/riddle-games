// TEST ONLY (branch test/qa-whole-branch-*), never for merging.
// The first script of the app's page in the QA play-through build. It drives the game by itself, with nothing
// attached to the page: the shell script (run.sh) picks a mode by rewriting qaplay-config.js inside the installed
// app between launches, and reads the director's marks from outside (the app's Preferences file and WebKit's
// localStorage file; marks.py). Modes:
//   launch   - marks the moment the level map is drawn, and does nothing else (cold launch time).
//   play     - opens every level from the map by a script click on its card, closes the rules card by a script
//              click on "Let's go!", plays the solver's winning moves through the game's debug hook
//              (window.__riddle), waits for the win card, and goes back by the card's "All levels" button; then
//              Endless Jugs (two riddles, solved in the page from the riddle's own rules). It pauses where the
//              shell sends the app to the background, or ends it, and checks what came back.
//   loadfail - opens one level whose script file the shell has hidden, and records what the game does; then
//              presses "Try again" after the shell has put the file back.
//   rating2  - the rating rule's second day: before the game starts, the progress entry is made to say that the first
//              riddle was solved yesterday and level 1's star is taken away; level 1 is then won from the map and
//              the win card is left alone, so the game should ask iOS for a rating (the simulator always shows it).
//   In play mode, `lostAt` makes the stage's 3D context lost at a level: "back" (mid-level, handed back after a
//   second), "gone" (mid-level, never handed back: the card, then its "Try again") or "start" (as the level opens,
//   handed back after a second). The level must go on to a win.
//   relight  - level 9's label taps as the labels relight after a move (#185): the director plays a move, and while
//              some label is still off it holds the page's frames, picks a point on a still-off label that lies under
//              a lit neighbour's button, and names it on its marker; the UI test (A11yAudit, testRelightTaps) touches
//              that point with a real finger (so WebKit's touch adjustment applies), and the director judges who got
//              picked: the label's own traveller or nobody, never the neighbour.
//   Every mode (copy on test/qa-whole-branch-7b209dd): the world's reflections (#186) are counted at each drawing
//   (as e2e/tests/reflections-after-lost-context.spec.ts does), and the level's brightness read from its own frames.
//   audit    - puts up the screens for Apple's accessibility audit, one by one, named by one marker element that
//              the UI test taps to go on (as on branch test/ios-accessibility-audit).
(() => {
  const cfg = Object.assign(
    { name: '?', mode: 'idle', fps: 0, levels: [], endless: 2, bgAt: [], killAt: [], lostAt: {}, failLevel: 0, shotWait: 5, levelLimit: 600,
      relightLevel: 'bridge-five', relightWant: 3, relightCap: 40, relightTapWait: 30, controlStart: true },
    window.__qaConfig || {},
  );
  const MOVES = window.__qaMoves || { order: [], moves: {} };
  const w = window;
  const KEY = 'qa:log';
  const STATE = 'qa:state';
  const t0 = performance.timeOrigin || Date.now() - performance.now();

  // ---- counters that need no inspector -------------------------------------------------------------------
  const audio = [];
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = w[name];
    if (typeof Real !== 'function') continue;
    w[name] = class extends Real { constructor(o) { super(o); audio.push(this); } };
  }
  // Every sound and every note is a source node's start(); the game wraps start() after this, so this sees them all.
  const sound = { starts: 0, running: 0 };
  for (const name of ['AudioScheduledSourceNode', 'AudioBufferSourceNode', 'OscillatorNode', 'ConstantSourceNode']) {
    const proto = w[name] && w[name].prototype;
    if (!proto || !Object.prototype.hasOwnProperty.call(proto, 'start')) continue;
    const real = proto.start;
    proto.start = function (...args) {
      sound.starts++;
      try { if (this.context.state === 'running' && document.visibilityState !== 'hidden') sound.running++; } catch (e) { /* ignore */ }
      return real.apply(this, args);
    };
  }
  // Every WebGL draw call, counted: tells a scene that draws from a picture that shows nothing.
  const gfx = { draws: 0 };
  for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const proto = w[name] && w[name].prototype;
    if (!proto) continue;
    for (const f of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
      if (!Object.prototype.hasOwnProperty.call(proto, f)) continue;
      const real = proto[f];
      proto[f] = function (...a) { gfx.draws++; return real.apply(this, a); };
    }
  }
  // The world's reflections (#186): each is one CubeCamera update of three.js, six drawings into the faces of a cube,
  // counted at the last face (as the PR's own test does). The renderer is hooked as soon as the page shows it
  // (window.__stage is set as a play screen takes the stage, before the scene is made), new renderers too.
  // The same hook reads the level's brightness from a frame right after it was drawn to the screen.
  const refl = { draws: 0, renderers: 0, gl: null, want: null };
  function readBright(r) {
    const gl = r.getContext();
    const canvas = r.domElement;
    if (!gl || gl.isContextLost()) return -1;
    const px = new Uint8Array(4);
    const colours = new Set();
    let sum = 0;
    for (let x = 1; x < 12; x++) for (let y = 1; y < 8; y++) {
      gl.readPixels(Math.floor((canvas.width * x) / 12), Math.floor((canvas.height * y) / 8), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      colours.add((px[0] << 16) | (px[1] << 8) | px[2]);
      sum += (px[0] + px[1] + px[2]) / 3;
    }
    return colours.size > 8 ? sum / 77 : -1;
  }
  function hookRenderer(r) {
    if (!r || r === refl.gl || r.__qaHooked) return;
    r.__qaHooked = true;
    refl.gl = r;
    refl.renderers++;
    const real = r.render;
    r.render = function (scene, camera) {
      try { if (scene && scene.isScene && camera && camera.parent && camera.parent.type === 'CubeCamera' && r.getActiveCubeFace() === 5) refl.draws++; } catch (e) { /* ignore */ }
      const out = real.call(this, scene, camera);
      try { if (refl.want && r.getRenderTarget() === null) { const f = refl.want; refl.want = null; f(readBright(r)); } } catch (e) { /* ignore */ }
      return out;
    };
  }
  let stageHeld;
  try {
    Object.defineProperty(w, '__stage', {
      configurable: true,
      get: () => stageHeld,
      set: (v) => { stageHeld = v; try { hookRenderer(v && v.gl); } catch (e) { /* ignore */ } },
    });
  } catch (e) { /* ignore */ }
  // One brightness reading from the next frame drawn to the screen, or -1 (no frame in 3 s, lost, or flat).
  const brightness = () => new Promise((done) => {
    const t = setTimeout(() => { refl.want = null; done(-1); }, 3000);
    refl.want = (b) => { clearTimeout(t); done(b); };
  });
  // The level's brightness once three readings 400 ms apart agree within a point; null (with the readings) if not in `ms`.
  async function settledBrightness(ms) {
    const last = [];
    const all = [];
    const end = Date.now() + (ms || 30000);
    while (Date.now() < end) {
      const b = await brightness();
      all.push(Math.round(b * 10) / 10);
      last.push(b);
      if (last.length > 3) last.shift();
      if (last.length === 3 && last.every((x) => x >= 0) && Math.max(...last) - Math.min(...last) < 1) return { mean: Math.round((last.reduce((a, x) => a + x, 0) / 3) * 10) / 10, readings: all.slice(-8) };
      await new Promise((r) => setTimeout(r, 400));
    }
    return { mean: null, readings: all.slice(-8) };
  }
  const textures = () => { try { return w.__stage.gl.info.memory.textures; } catch (e) { return -1; } };
  const reflInfo = () => ({ reflDraws: refl.draws, renderers: refl.renderers, textures: textures() });
  const near = (a, b) => a != null && b != null && Math.abs(a - b) < b * 0.04;

  // The rating rule's second day (rating2 mode): set before the game's own code reads the progress.
  if (cfg.mode === 'rating2' && !sessionStorage.getItem('qa:rating2')) {
    sessionStorage.setItem('qa:rating2', '1');
    try {
      const P = 'riddle-games:progress:v1';
      const p = JSON.parse(localStorage.getItem(P) || '{}');
      const d = new Date(Date.now() - 86400000);
      const two = (n) => String(n).padStart(2, '0');
      w.__qaRatingBefore = { firstWin: p.firstWin, ratingAsked: p.ratingAsked, level1: p.stars && p.stars[cfg.ratingLevelId] };
      p.firstWin = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
      delete p.ratingAsked;
      if (p.stars) delete p.stars[cfg.ratingLevelId];
      localStorage.setItem(P, JSON.stringify(p));
    } catch (e) { w.__qaRatingBefore = { error: String(e) }; }
  }
  const faults = [];
  w.addEventListener('error', (e) => faults.push(String((e.error && e.error.stack) || e.message || (e.target && e.target.src) || 'error').slice(0, 300)), true);
  w.addEventListener('unhandledrejection', (e) => faults.push(('rejection: ' + ((e.reason && e.reason.stack) || e.reason)).slice(0, 300)));
  const consoleLines = [];
  for (const k of ['error', 'warn']) {
    const real = console[k].bind(console);
    console[k] = (...a) => { consoleLines.push(k + ': ' + a.map((x) => (x && x.stack) || String(x)).join(' ').slice(0, 300)); return real(...a); };
  }
  const vis = [];
  document.addEventListener('visibilitychange', () => vis.push([Date.now(), document.visibilityState]));
  w.addEventListener('pagehide', () => vis.push([Date.now(), 'pagehide']));
  w.addEventListener('pageshow', () => vis.push([Date.now(), 'pageshow']));

  // ---- fps cap (play mode only), as in the earlier harnesses: the hosted Macs have no GPU --------------------
  // relight mode: no cap unless asked, but frames can be held (w.__qaHold) while the UI test's finger comes.
  const hold = { on: false, queue: [] };
  if ((cfg.mode === 'play' && cfg.fps > 0) || cfg.mode === 'relight') {
    const raf0 = w.requestAnimationFrame.bind(w), caf = w.cancelAnimationFrame.bind(w);
    const raf = (cb) => raf0((ts) => { if (hold.on) hold.queue.push(cb); else cb(ts); });
    const gap = cfg.fps > 0 ? 1000 / cfg.fps : 0;
    let nextAt = 0, ids = 0;
    const pending = new Map();
    w.requestAnimationFrame = (cb) => {
      const id = ++ids, now = performance.now();
      nextAt = Math.max(now, nextAt);
      const wait = nextAt - now;
      const t = setTimeout(() => { pending.set(id, -raf((ts) => { pending.delete(id); cb(ts); })); }, wait);
      pending.set(id, t);
      setTimeout(() => { if (performance.now() >= nextAt) nextAt = performance.now() + gap; }, wait + 1);
      return id;
    };
    w.cancelAnimationFrame = (id) => {
      const h = pending.get(id);
      if (h === undefined) return;
      pending.delete(id);
      if (h < 0) caf(-h); else clearTimeout(h);
    };
  }
  // React's scheduler runs its work from a MessageChannel message: held with the frames, so no label root renders
  // until the finger is down. A tap's own handling (a discrete event) does not wait for it.
  const heldPosts = [];
  if (cfg.mode === 'relight' && w.MessagePort) {
    const realPost = w.MessagePort.prototype.postMessage;
    w.MessagePort.prototype.postMessage = function (...a) { if (hold.on) { heldPosts.push([this, a]); return; } return realPost.apply(this, a); };
    hold.realPost = realPost;
  }
  const holdFrames = () => { hold.on = true; };
  // One step while held: what was waiting runs once; what it asks for next waits again.
  const stepHeld = () => {
    const posts = heldPosts.splice(0);
    for (const [port, a] of posts) { try { hold.realPost.apply(port, a); } catch (e) { faults.push('held post: ' + String(e).slice(0, 200)); } }
    const q = hold.queue.splice(0);
    for (const cb of q) { try { cb(performance.now()); } catch (e) { faults.push('held frame: ' + String(e).slice(0, 200)); } }
  };
  const releaseFrames = () => {
    hold.on = false;
    const posts = heldPosts.splice(0);
    for (const [port, a] of posts) { try { hold.realPost.apply(port, a); } catch (e) { faults.push('held post: ' + String(e).slice(0, 200)); } }
    const q = hold.queue.splice(0);
    for (const cb of q) { try { cb(performance.now()); } catch (e) { faults.push('held frame: ' + String(e).slice(0, 200)); } }
    return { posts: posts.length, frames: q.length };
  };

  // ---- marks ----------------------------------------------------------------------------------------------
  let lines = [];
  try { lines = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { lines = []; }
  const boot = Math.random().toString(36).slice(2, 8);
  let banner = null;
  const status = { level: 0 };
  function music() {
    const m = w.__music;
    if (!m) return null;
    try { return { wanted: !!m.wanted, playing: !!m.playing, ticking: !!m.ticking, scene: m.currentScene, ticks: m.ticks }; } catch (e) { return null; }
  }
  function progress() {
    try {
      const p = JSON.parse(localStorage.getItem('riddle-games:progress:v1') || '{}');
      return { solved: Object.values(p.stars || {}).filter((n) => n > 0).length, firstWin: p.firstWin || null, ratingAsked: p.ratingAsked || null };
    } catch (e) { return { error: String(e).slice(0, 80) }; }
  }
  function stageInfo() {
    const s = w.__stage;
    if (!s) return null;
    try { const gl = s.gl.getContext(); return { made: s.made(), lost: gl.isContextLost(), canvasIn: document.contains(s.gl.domElement) }; } catch (e) { return { error: String(e).slice(0, 80) }; }
  }
  function settings() { try { return JSON.parse(localStorage.getItem('riddle-games:settings:v1') || '{}'); } catch (e) { return {}; } }
  function mark(phase, extra) {
    const m = Object.assign({
      t: Date.now(), run: cfg.name, mode: cfg.mode, boot, phase, level: status.level, hash: location.hash,
      audio: audio.map((a) => a.state).join(',') || 'none', starts: sound.starts, heard: sound.running, music: music(),
      faults: faults.length, console: consoleLines.length, hidden: document.visibilityState === 'hidden' ? 1 : 0,
      draws: gfx.draws, stage: stageInfo(), progress: progress(),
    }, extra || {});
    lines.push(m);
    const text = JSON.stringify(lines);
    try { localStorage.setItem(KEY, text); } catch (e) { /* full */ }
    try {
      const cap = w.Capacitor;
      if (cap && cap.nativePromise) cap.nativePromise('Preferences', 'set', { key: 'qa.log', value: text }).catch(() => {});
    } catch (e) { /* no bridge */ }
    try {
      if (cfg.mode !== 'audit' && cfg.mode !== 'launch') {
        if (!banner && document.body) {
          banner = document.createElement('div');
          banner.setAttribute('aria-hidden', 'true');
          banner.style.cssText = 'position:fixed;left:30%;top:0;z-index:99999;font:9px monospace;color:#fff;background:rgba(0,0,0,.55);padding:0 3px;pointer-events:none;';
          document.body.appendChild(banner);
        }
        if (banner) banner.textContent = `QA ${cfg.name} L${status.level} ${phase} ${new Date(m.t).toISOString().slice(11, 19)}`;
      }
    } catch (e) { /* no page yet */ }
    return m;
  }
  const loadState = () => { try { return JSON.parse(localStorage.getItem(STATE) || '{}'); } catch (e) { return {}; } };
  const saveState = (s) => { try { localStorage.setItem(STATE, JSON.stringify(s)); } catch (e) { /* ignore */ } };

  // ---- helpers ----------------------------------------------------------------------------------------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(test, ms, step) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      let ok = false;
      try { ok = !!test(); } catch (e) { ok = false; }
      if (ok) return true;
      await sleep(step || 250);
    }
    return false;
  }
  const session = () => (w.__riddle ? w.__riddle.getState() : null);
  const loading = () => !!document.querySelector('[data-testid="level-loading"]') || !!document.querySelector('[aria-label="Loading level"]');
  const onMap = () => !/#\/(level|endless|about)/.test(location.hash) && !!document.querySelector('button[aria-label^="Level 1:"]');
  const text = () => (document.body && document.body.innerText) || '';
  const solvedShown = () => Array.from(document.querySelectorAll('h2')).some((h) => /Solved!/.test(h.textContent || ''));
  const buttonByText = (re) => Array.from(document.querySelectorAll('button')).find((b) => re.test((b.textContent || '').trim()) && b.offsetParent !== null);
  const key = (k) => w.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  const frames = (n) => new Promise((r) => { const step = (i) => (i <= 0 ? r() : requestAnimationFrame(() => step(i - 1))); step(n); });
  const shotPause = () => sleep(cfg.shotWait * 1000);

  async function toMap(label) {
    if (onMap()) return true;
    const all = buttonByText(/^All levels$/) || document.querySelector('button[aria-label="Back to levels"]');
    let how = 'button';
    if (all) all.click(); else { how = 'hash'; location.hash = '#/'; }
    let ok = await until(onMap, 20000);
    if (!ok) { how += '+hash'; location.hash = '#/'; ok = await until(onMap, 20000); }
    await sleep(1200);
    mark('map', { after: label, how, ok });
    return ok;
  }

  async function closeRules(limitMs) {
    const shown = await until(() => text().includes("Let's go!"), limitMs || 15000);
    if (!shown) return 'none';
    mark('rules');
    await shotPause();
    for (let i = 0; i < 10 && text().includes("Let's go!"); i++) {
      const b = buttonByText(/^Let's go!$/);
      if (b) b.click(); else key('Escape');
      await sleep(1500);
    }
    return text().includes("Let's go!") ? 'stuck' : 'closed';
  }

  const bgDone = new Set();
  const lostDone = new Set();
  const sceneCard = () => /can't be shown/.test(text());
  const loseExt = () => { const s = w.__stage; const gl = s && s.gl.getContext(); return gl && gl.getExtension('WEBGL_lose_context'); };
  async function drawsIn(ms) { const d0 = gfx.draws; await sleep(ms); return gfx.draws - d0; }

  // The stage's 3D context taken away mid-level, as an iPhone does when its graphics process stalls.
  async function loseMid(n, how) {
    await sleep(2000);
    const ext = loseExt();
    const before = { moves: session().moves.length, stage: stageInfo(), drawsPer3s: await drawsIn(3000), bright: await settledBrightness(20000), ...reflInfo() };
    if (!ext) { mark('lost-fail', { why: 'no WEBGL_lose_context', before }); return; }
    let sawLost = false;
    const c = w.__stage.gl.domElement;
    c.addEventListener('webglcontextlost', () => (sawLost = true), { once: true });
    ext.loseContext();
    mark('lost-now', { how, before, sawLost });
    if (how === 'back') {
      await sleep(1000);
      const reflAtRestore = refl.draws;
      ext.restoreContext();
      await sleep(5000);
      const card = sceneCard();
      const d = await drawsIn(3000);
      const bright = await settledBrightness(30000);
      await sleep(1000);
      const after = reflInfo();
      mark('lost-back', { how, sawLost, card, drawsPer3s: d, moves: session().moves.length, movesBefore: before.moves,
        reflRedrawn: after.reflDraws - reflAtRestore, reflBefore: before.reflDraws, texturesBefore: before.textures, texturesAfter: after.textures,
        brightBefore: before.bright, brightAfter: bright, asBright: near(bright.mean, before.bright.mean) });
      await shotPause();
      return;
    }
    // "gone": never handed back. The card should come after 2.5 s; then its "Try again", as a player would.
    const cardCame = await until(sceneCard, 15000, 200);
    mark('lost-card', { how, sawLost, card: cardCame, drawsWhileLost: await drawsIn(2000) });
    await shotPause();
    const again = buttonByText(/^Try again$/);
    const tAgain = Date.now();
    const reflAtCard = refl.draws;
    if (again) again.click();
    const gone = await until(() => !sceneCard(), 60000, 200);
    await until(() => !loading(), 60000);
    await sleep(4000);
    const d = await drawsIn(3000);
    const bright = await settledBrightness(30000);
    const after = reflInfo();
    mark('lost-retried', { how, pressed: !!again, cardGone: gone, ms: Date.now() - tAgain, drawsPer3s: d, moves: session().moves.length, movesBefore: before.moves, status: session().status.kind,
      reflSinceCard: after.reflDraws - reflAtCard, renderersBefore: before.renderers, renderersAfter: after.renderers, texturesBefore: before.textures, texturesAfter: after.textures,
      brightBefore: before.bright, brightAfter: bright, asBright: near(bright.mean, before.bright.mean) });
    await shotPause();
  }
  async function playMoves(id, moves, from, limit, n) {
    for (let i = from; i < moves.length; i++) {
      const ready = await until(() => { const s = session(); return s && (s.status.kind !== 'playing' || !s.busy); }, Math.max(1000, limit - Date.now()), 100);
      if (!ready || session().status.kind !== 'playing') return { made: i, why: ready ? 'status ' + session().status.kind : 'busy' };
      if (cfg.bgAt.includes(n) && i === Math.floor(moves.length / 2) && !bgDone.has(n)) { bgDone.add(n); await background(n, i); }
      if (cfg.lostAt[n] && cfg.lostAt[n] !== 'start' && i === Math.floor(moves.length / 2) && !lostDone.has(n)) { lostDone.add(n); await loseMid(n, cfg.lostAt[n]); }
      if (cfg.killAt.includes(n) && i === Math.floor(moves.length / 2) && !(loadState().kill && loadState().kill.n === n)) await kill(id, n, i);
      session().play(moves[i]);
      const made = await until(() => session().moves.length >= i + 1, Math.max(1000, Math.min(90000, limit - Date.now())), 100);
      if (!made) return { made: i, why: 'move not taken' };
      if (Date.now() > limit) return { made: i + 1, why: 'time' };
    }
    return { made: moves.length, why: '' };
  }

  async function background(n, i) {
    await sleep(2500);
    const before = { moves: session().moves.length, music: music(), audio: audio.map((a) => a.state).join(',') };
    vis.length = 0;
    mark('bg-ready', { before });
    const hid = await until(() => document.visibilityState === 'hidden', 120000, 200);
    const back = hid && (await until(() => document.visibilityState === 'visible', 240000, 200));
    await sleep(6000);
    const s = session();
    mark('bg-back', {
      hid, back, vis: vis.slice(0, 10), movesBefore: before.moves, movesAfter: s ? s.moves.length : -1, sameLevel: !!s && s.status.kind === 'playing',
      musicBefore: before.music, audioBefore: before.audio, rules: text().includes("Let's go!"),
    });
    await shotPause();
  }

  async function kill(id, n, i) {
    await sleep(2500);
    const st = loadState();
    st.kill = { id, n, moves: session().moves.length, at: Date.now() };
    saveState(st);
    mark('kill-ready', { moves: session().moves.length });
    // The shell ends the app here. This page never goes on.
    await sleep(600000);
    mark('kill-not-done');
  }

  // ---- one level, from the map ----------------------------------------------------------------------------
  async function playLevel(l) {
    const tStart = Date.now();
    const limit = tStart + cfg.levelLimit * 1000;
    status.level = l.number;
    if (!(await toMap('before'))) { mark('fail', { why: 'map not shown' }); return false; }
    const card = document.querySelector(`button[aria-label^="Level ${l.number}:"]`);
    if (!card) { mark('fail', { why: 'no card on the map' }); return false; }
    const cardName = card.getAttribute('aria-label');
    if (/locked|coming soon/.test(cardName)) { mark('fail', { why: 'card not open', cardName }); await shotPause(); return false; }
    try { card.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* ignore */ }
    await sleep(800);
    const tClick = Date.now();
    card.click();
    const there = await until(() => { const s = session(); return s && s.level.id === l.id; }, 240000, 100);
    const openMs = Date.now() - tClick;
    let lostStart = null;
    if (there && cfg.lostAt[l.number] === 'start') {
      const ext = loseExt();
      if (ext) {
        const reflAtLoss = refl.draws;
        ext.loseContext();
        mark('lost-now', { how: 'start', stage: stageInfo(), reflAtLoss });
        await sleep(1000);
        const reflAtRestore = refl.draws;
        ext.restoreContext();
        lostStart = { done: true, reflAtRestore };
      } else lostStart = { done: false, why: 'no stage or extension yet' };
    }
    if (!there) { mark('fail', { why: 'level did not open', cardName, gate: text().slice(0, 200) }); return false; }
    await until(() => !loading(), 240000);
    const rules = await closeRules(20000);
    await sleep(2500);
    const s0 = { starts: sound.starts, heard: sound.running, ticks: (music() || {}).ticks };
    if (lostStart) {
      await sleep(4000); lostStart.card = sceneCard(); lostStart.drawsPer3s = await drawsIn(3000);
      lostStart.bright = await settledBrightness(30000);
      lostStart.reflRedrawn = refl.draws - (lostStart.reflAtRestore || 0);
      Object.assign(lostStart, reflInfo());
      mark('lost-start-after', lostStart);
      status.startControl = { id: l.id, bright: lostStart.bright };
    }
    mark('start', { id: l.id, cardName, openMs, rules, settings: settings(), drawsPer3s: await drawsIn(3000) });
    await shotPause();
    const won = await finish(l.id, l.number, (MOVES.moves || {})[l.id] || [], 0, limit, s0, tStart);
    if (lostStart && cfg.controlStart && status.startControl) await startControl(l, status.startControl);
    return won;
  }

  // The same level opened again from the map with no loss, read at the same moment: how bright it should be.
  async function startControl(l, lost) {
    status.startControl = null;
    if (!(await toMap('control'))) return;
    const card = document.querySelector(`button[aria-label^="Level ${l.number}:"]`);
    if (!card) return;
    card.click();
    await until(() => { const s = session(); return s && s.level.id === l.id && s.moves.length === 0; }, 240000, 100);
    await until(() => !loading(), 240000);
    const rules = await closeRules(20000);
    await sleep(2500);
    await sleep(4000);
    const bright = await settledBrightness(30000);
    mark('lost-start-control', { id: l.id, rules, brightClean: bright, brightAfterLoss: lost.bright, asBright: near(lost.bright.mean, bright.mean), ...reflInfo() });
    await shotPause();
    await toMap('after-control');
  }

  async function finish(id, n, moves, from, limit, s0, tStart) {
    const r = await playMoves(id, moves, from, limit, n);
    const won = await until(() => { const s = session(); return s && s.status.kind === 'won' && solvedShown(); }, Math.max(1000, Math.min(120000, limit - Date.now())));
    const s = session();
    const m = music() || {};
    mark(won ? 'win' : 'fail', {
      id, moves: s ? s.moves.length : -1, of: moves.length, status: s ? s.status.kind : '?', why: r.why,
      soundStarts: sound.starts - s0.starts, soundHeard: sound.running - s0.heard, musicTicks: (m.ticks || 0) - (s0.ticks || 0),
      playSecs: Math.round((Date.now() - tStart) / 1000), card: won ? text().replace(/\s+/g, ' ').slice(0, 160) : text().slice(0, 300),
      drawsPer2s: await drawsIn(2000),
    });
    await shotPause();
    mark('win-rest', { id, progressAfter: progress(), visible: document.visibilityState });
    return won;
  }

  // ---- Endless Jugs: riddles solved in the page from their own rules ----------------------------------------
  function solveHere(rules, from) {
    if (rules.status(from).kind === 'won') return [];
    const nodes = [{ state: from, parent: -1, move: null }];
    const seen = new Set([rules.key(from)]);
    for (let i = 0; i < nodes.length && nodes.length < 200000; i++) {
      for (const move of rules.legalMoves(nodes[i].state)) {
        const next = rules.apply(nodes[i].state, move);
        const k = rules.key(next);
        if (seen.has(k)) continue;
        seen.add(k);
        const st = rules.status(next);
        if (st.kind === 'lost') continue;
        nodes.push({ state: next, parent: i, move });
        if (st.kind === 'won') {
          const out = [];
          for (let j = nodes.length - 1; j > 0; j = nodes[j].parent) out.push(nodes[j].move);
          return out.reverse();
        }
      }
    }
    return null;
  }

  async function playEndless(count) {
    status.level = 'endless';
    if (!(await toMap('before-endless'))) { mark('fail', { why: 'map not shown' }); return false; }
    const card = document.querySelector('[data-testid="endless-card"]');
    if (!card) { mark('fail', { why: 'no Endless card' }); return false; }
    try { card.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* ignore */ }
    await sleep(800);
    const tClick = Date.now();
    card.click();
    let ok = true;
    for (let k = 1; k <= count; k++) {
      const tStart = Date.now();
      const limit = tStart + cfg.levelLimit * 1000;
      const prevId = k === 1 ? null : session() && session().level.id + '#' + session().level.number;
      const there = await until(() => { const s = session(); return s && s.level.id === 'endless-jugs' && s.level.number === k && s.status.kind === 'playing' && s.moves.length === 0 && /#\/endless/.test(location.hash); }, 240000, 100);
      if (!there) { mark('fail', { why: 'endless riddle ' + k + ' did not open', gate: text().slice(0, 200) }); return false; }
      await until(() => !loading(), 120000);
      const rules = await closeRules(20000);
      await sleep(2500);
      const s = session();
      const moves = solveHere(s.level.rules, s.history[s.history.length - 1]);
      const s0 = { starts: sound.starts, heard: sound.running, ticks: (music() || {}).ticks };
      mark('start', { id: 'endless-' + k, openMs: k === 1 ? Date.now() - tClick : undefined, rules, title: s.level.title, number: s.level.number, solverMoves: moves ? moves.length : null, prev: prevId });
      await shotPause();
      if (!moves) { mark('fail', { why: 'no solution found in the page' }); return false; }
      const won = await finish('endless-' + k, 'endless', moves, 0, limit, s0, tStart);
      ok = ok && won;
      if (!won) return false;
      if (k < count) {
        const next = buttonByText(/^Next riddle$/);
        if (!next) { mark('fail', { why: 'no Next riddle button', card: text().slice(0, 200) }); return false; }
        next.click();
      }
    }
    return ok;
  }

  // ---- modes ------------------------------------------------------------------------------------------------
  async function launchMode() {
    // Drawn: the first level card is in the page, the fonts are in, and two frames have gone to the screen.
    await until(() => !!document.querySelector('button[aria-label^="Level 1:"]'), 120000, 20);
    const cardAt = Date.now();
    try { await document.fonts.ready; } catch (e) { /* ignore */ }
    await frames(2);
    const drawnAt = Date.now();
    mark('map-shown', { timeOrigin: Math.round(t0), cardAt, drawnAt, fromOrigin: Math.round(drawnAt - t0), view: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio, ua: navigator.userAgent });
  }

  async function playMode() {
    const st = loadState();
    const plan = (MOVES.order || []).filter((l) => cfg.levels.includes(l.number));
    mark(st.started ? 'relaunched' : 'play-boot', { view: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio, from: st.i || 0, kill: st.kill || null, hash: location.hash, settings: settings() });
    if (!st.started) { st.started = Date.now(); st.i = 0; saveState(st); }
    await sleep(1000);
    key('Enter'); // the player's first act: lets sound start, as a first touch does (again after each relaunch)
    await sleep(1000);
    // After the shell ended the app mid-level: the game should open that level again with its moves (levelSave).
    if (st.kill && !st.kill.checked) {
      const k = st.kill;
      status.level = k.n;
      const back = await until(() => { const s = session(); return s && s.level.id === k.id; }, 120000, 100);
      await until(() => !loading(), 120000);
      await sleep(3000);
      const s = session();
      const restored = s ? s.moves.length : -1;
      mark('kill-back', { reopened: back, hash: location.hash, movesBefore: k.moves, movesAfter: restored, rules: text().includes("Let's go!"), relaunchMs: Date.now() - k.at });
      await shotPause();
      k.checked = true; saveState(st);
      const rules = await closeRules(5000);
      await sleep(2500);
      const s0 = { starts: sound.starts, heard: sound.running, ticks: (music() || {}).ticks };
      const tStart = Date.now();
      const moves = (MOVES.moves || {})[k.id] || [];
      let won;
      if (back && restored === k.moves) won = await finish(k.id, k.n, moves, restored, tStart + cfg.levelLimit * 1000, s0, tStart);
      else {
        mark('kill-fallback', { rules, why: 'moves not restored: the level is played again from the start' });
        won = await playLevel(plan.find((l) => l.id === k.id));
      }
      st.i = plan.findIndex((l) => l.id === k.id) + 1; saveState(st);
    } else if (/#\/(level|endless)/.test(location.hash)) {
      mark('relaunch-in-level', { hash: location.hash });
    }
    for (let i = st.i || 0; i < plan.length; i++) {
      let won = false;
      try { won = await playLevel(plan[i]); } catch (e) { mark('fail', { why: String(e && e.stack ? e.stack : e).slice(0, 300) }); }
      const now = loadState(); now.i = i + 1; saveState(now);
    }
    if (cfg.endless > 0 && !(loadState().endlessDone)) {
      try { await playEndless(cfg.endless); } catch (e) { mark('fail', { why: 'endless: ' + String(e && e.stack ? e.stack : e).slice(0, 300) }); }
      const now = loadState(); now.endlessDone = true; saveState(now);
    }
    status.level = 99;
    await toMap('end');
    mark('done', { faultList: faults.slice(0, 20), consoleList: consoleLines.slice(0, 30), contexts: audio.length });
  }

  async function loadFailMode() {
    const l = (MOVES.order || []).find((x) => x.number === cfg.failLevel);
    status.level = l.number;
    await until(onMap, 60000);
    await sleep(3000);
    const boots = Number(sessionStorage.getItem('qa:boots') || 0) + 1;
    sessionStorage.setItem('qa:boots', String(boots));
    if (boots > 1) { mark('loadfail-reloaded', { boots, hash: location.hash }); }
    const card = document.querySelector(`button[aria-label^="Level ${l.number}:"]`);
    try { card.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* ignore */ }
    await sleep(800);
    const tClick = Date.now();
    card.click();
    const failedCard = () => /didn't open/.test(text());
    const opened = () => { const s = session(); return s && s.level.id === l.id; };
    await until(() => failedCard() || opened(), 60000, 100);
    mark('loadfail-first', { card: failedCard(), opened: opened(), ms: Date.now() - tClick, words: text().replace(/\s+/g, ' ').slice(0, 200), console: consoleLines.slice(-3), faultList: faults.slice(-3) });
    await shotPause();
    // The shell puts the file back when it sees this mark; then "Try again", as a player would.
    mark('loadfail-restore-please');
    await sleep(20000);
    const again = buttonByText(/^Try again$/);
    const tAgain = Date.now();
    if (again) again.click();
    await until(() => opened() || (failedCard() && Date.now() - tAgain > 3000), 60000, 100);
    await sleep(2000);
    mark('loadfail-try-again', { pressed: !!again, opened: opened(), card: failedCard(), ms: Date.now() - tAgain, words: text().replace(/\s+/g, ' ').slice(0, 200), console: consoleLines.slice(-3) });
    await shotPause();
    if (!opened()) {
      // The other way a player has: back to the map, and the card again.
      const back = buttonByText(/^All levels$/);
      if (back) back.click(); else location.hash = '#/';
      await until(onMap, 20000);
      await sleep(1500);
      const c2 = document.querySelector(`button[aria-label^="Level ${l.number}:"]`);
      const t2 = Date.now();
      c2.click();
      await until(() => opened() || failedCard(), 60000, 100);
      await sleep(2000);
      mark('loadfail-from-map-again', { opened: opened(), card: failedCard(), ms: Date.now() - t2, words: text().replace(/\s+/g, ' ').slice(0, 200) });
      await shotPause();
    }
    mark('loadfail-done', { faultList: faults.slice(0, 10), consoleList: consoleLines.slice(0, 10) });
  }

  async function rating2Mode() {
    const l = (MOVES.order || []).find((x) => x.id === cfg.ratingLevelId);
    mark('rating2-boot', { before: w.__qaRatingBefore || null });
    await until(onMap, 60000);
    await sleep(2000);
    status.level = l.number;
    const s0 = { starts: sound.starts, heard: sound.running, ticks: (music() || {}).ticks };
    const card = document.querySelector(`button[aria-label^="Level ${l.number}:"]`);
    card.click();
    await until(() => { const s = session(); return s && s.level.id === l.id; }, 120000, 100);
    await until(() => !loading(), 120000);
    await closeRules(20000);
    await sleep(2500);
    const tStart = Date.now();
    const r = await playMoves(l.id, (MOVES.moves || {})[l.id] || [], 0, tStart + 300000, -1);
    const won = await until(solvedShown, 60000);
    mark(won ? 'rating2-win' : 'fail', { why: r.why, progressAtWin: progress() });
    // Left alone on the win card: the game asks 2 s after it came; the shell takes pictures and reads the log.
    await sleep(3000);
    mark('rating2-asked?', { progress: progress(), visible: document.visibilityState, focus: document.hasFocus() });
    await sleep(12000);
    mark('rating2-done', { progress: progress(), visible: document.visibilityState, focus: document.hasFocus(), faultList: faults.slice(0, 10) });
  }

  // ---- relight: level 9's label taps as the labels come back after a move (#185) -----------------------------
  // After the spec e2e/tests/level-9-11-label-relight.spec.ts, with a real finger (the UI test) in place of
  // Playwright's touchscreen, and the page's frames held from the look to the touch, so the gap can't close before
  // the finger comes however slow the simulator is.
  const SPOKEN9 = { zip: 'Zip, 1 minute', mira: 'Mira, 3 minutes', bo: 'Bo, 6 minutes', elm: 'Granny Elm, 8 minutes', tuk: 'Tuk, 12 minutes' };
  const PLAN9 = [{ walkers: ['zip', 'mira'] }, { walkers: ['zip'] }, { walkers: ['zip', 'bo'] }, { walkers: ['zip'] }, { walkers: ['zip', 'elm'] }, { walkers: ['zip'] }];
  function relightMarker(t) {
    if (!marker) {
      marker = document.createElement('div');
      marker.setAttribute('role', 'img');
      marker.style.cssText = 'position:fixed;left:0;bottom:0;width:44px;height:44px;z-index:99999;pointer-events:none;';
      document.body.appendChild(marker);
    }
    marker.setAttribute('aria-label', t);
  }
  const ALL9 = Object.values(SPOKEN9);
  const labelBtn = (n) => document.querySelector(`button[aria-label="${n}"]`);
  const drawn9 = (n) => {
    const b = labelBtn(n);
    const pill = b && b.querySelector(':scope > span:not([aria-hidden])');
    if (!b || !pill || pill.closest('[data-off]')) return null;
    const r = pill.getBoundingClientRect();
    return r.width > 0 ? { b, r } : null;
  };
  const picked9 = () => ALL9.filter((n) => { const b = labelBtn(n); return b && b.getAttribute('aria-pressed') === 'true'; });
  // A point of an off label's drawing, 2 px in, that the page's own hit test gives to another label that is on, and
  // that lies on no lit label's drawing: where a touch went to the neighbour before the fix.
  function edgeAim() {
    const back = ALL9.filter((n) => { const d = drawn9(n); return d && !d.b.disabled; });
    if (back.length === ALL9.length) return { all: true };
    const off = ALL9.filter((n) => { const d = drawn9(n); return d && d.b.disabled; });
    for (const n of off.reverse()) {
      const r = drawn9(n).r;
      const lit = back.map((m) => drawn9(m).r);
      for (let y = r.top + 2; y <= r.bottom - 2; y += 3) for (let x = r.left + 2; x <= r.right - 2; x += 3) {
        if (lit.some((o) => x >= o.left - 1 && x <= o.right + 1 && y >= o.top - 1 && y <= o.bottom + 1)) continue;
        const el = document.elementFromPoint(x, y);
        const to = el && el.closest('button') && el.closest('button').getAttribute('aria-label');
        if (to && to !== n && back.includes(to)) return { who: n, x, y, off: off.length, back: back.length };
      }
    }
    return null;
  }
  async function relightMode() {
    const id = cfg.relightLevel;
    await until(onMap, 60000);
    await sleep(2000);
    status.level = 9;
    location.hash = '#/level/' + id;
    await until(() => { const s = session(); return s && s.level.id === id; }, 240000, 100);
    await until(() => !loading(), 240000);
    await closeRules(20000);
    await sleep(3000);
    const gap = { down: null };
    w.addEventListener('pointerdown', (e) => {
      const t = e.target && e.target.closest ? e.target.closest('button') : null;
      gap.down = { x: e.clientX, y: e.clientY, type: e.pointerType, trusted: e.isTrusted, to: t ? t.getAttribute('aria-label') : (e.target && e.target.tagName || '').toLowerCase(),
        off: ALL9.filter((n) => { const b = labelBtn(n); return !b || b.disabled; }), at: Date.now() };
    }, true);
    mark('relight-start', { view: innerWidth + 'x' + innerHeight, labels: ALL9.map((n) => !!labelBtn(n)) });
    relightMarker('relight-ready');
    let inGap = 0, judged = 0, wrong = 0, seq = 0, n = 0;
    const lines = [];
    for (let made = 1; inGap < cfg.relightWant && made <= cfg.relightCap; made++) {
      if (n === PLAN9.length) {
        session().restart();
        await until(() => session().moves.length === 0 && !session().busy, 20000, 100);
        await until(() => ALL9.every((x) => { const b = labelBtn(x); return b && !b.disabled; }), 20000, 100);
        await sleep(800);
        n = 0;
      }
      const before = session().moves.length;
      session().play(PLAN9[n]);
      n++;
      if (session().moves.length !== before + 1) { lines.push({ made, refused: true }); mark('relight-move-refused', { made }); continue; }
      // As soon as the game takes picks again, the page's frames and React's work are held, and let go one step at a
      // time (all that was waiting, once), looking after each step for an aim while some label is still off.
      let aim = null, partial = 0, steps = 0;
      const allBack = () => ALL9.every((x) => { const b = labelBtn(x); return b && !b.disabled; });
      const free = await until(() => !session().busy, 30000, 4);
      if (free) {
        holdFrames();
        for (steps = 0; steps < 400; steps++) {
          if (allBack()) break;
          partial++;
          const a = edgeAim();
          if (a && !a.all) { aim = a; break; }
          stepHeld();
          await sleep(40);
        }
      }
      if (!aim) { releaseFrames(); lines.push({ made, aim: null, partial, steps }); await until(allBack, 20000, 100); await sleep(600); continue; }
      // Held: no label comes back until the finger is down.
      gap.down = null;
      seq++;
      const offAtAim = ALL9.filter((x) => { const b = labelBtn(x); return !b || b.disabled; });
      relightMarker(`relight-tap seq=${seq} nx=${(aim.x / innerWidth).toFixed(5)} ny=${(aim.y / innerHeight).toFixed(5)} who=${aim.who.split(',')[0]}`);
      const touched = await until(() => !!gap.down, cfg.relightTapWait * 1000, 30);
      // The click follows the finger's lift: give it a moment before the frames go on.
      await sleep(touched ? 400 : 0);
      relightMarker(`relight-wait seq=${seq}`);
      const offAtTouch = ALL9.filter((x) => { const b = labelBtn(x); return !b || b.disabled; });
      const released = releaseFrames();
      await until(() => !session().busy && ALL9.every((x) => { const b = labelBtn(x); return b && !b.disabled; }), 20000, 100);
      await sleep(600);
      const picked = picked9();
      const d = gap.down;
      const onAim = !!d && (() => { const dd = drawn9(aim.who); return !!dd; })() && Math.abs(d.x - aim.x) <= 3 && Math.abs(d.y - aim.y) <= 3;
      const toNeighbour = !!d && d.to !== aim.who && ALL9.includes(d.to);
      const landed = !!d && d.off.includes(aim.who) && toNeighbour;
      const other = picked.filter((p) => p !== aim.who);
      if (d && onAim) { judged++; if (landed) inGap++; if (other.length) wrong++; }
      const line = { made, seq, aim: aim.who, x: Math.round(aim.x), y: Math.round(aim.y), offAtAim, offAtTouch, released, touched, down: d, onAim, landed, picked, wrongPick: other };
      lines.push(line);
      mark('relight-touch', line);
      // Put the picks back (script clicks), so the next move starts with nobody picked.
      for (const p of picked) { await sleep(500); const b = labelBtn(p); if (b) b.click(); }
      await until(() => picked9().length === 0, 5000, 100);
      if (!touched) { mark('relight-no-finger', { seq }); }
    }
    relightMarker('relight-done');
    mark('relight-done', { inGap, judged, wrong, moves: lines.length, lines: lines.slice(0, 60), faultList: faults.slice(0, 10), consoleList: consoleLines.slice(0, 10) });
  }

  // Audit screens (after apps/web/src/audit/director.ts on test/ios-accessibility-audit).
  let marker = null;
  let acked = false;
  function signal(t) {
    if (!marker) {
      marker = document.createElement('div');
      marker.setAttribute('role', 'img');
      marker.style.cssText = 'position:fixed;left:25%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;z-index:99999;';
      document.body.appendChild(marker);
      for (const type of ['click', 'pointerdown', 'touchstart']) document.addEventListener(type, () => (acked = true), true);
    }
    marker.setAttribute('aria-label', t);
    mark('audit-signal', { label: t });
  }
  async function auditMode() {
    const lvl = (n) => (MOVES.order || []).find((x) => x.number === n);
    const openLevel = async (n) => {
      location.hash = '#/level/' + lvl(n).id;
      await until(() => { const s = session(); return s && s.level.id === lvl(n).id; }, 240000);
      await until(() => !loading(), 240000);
      await sleep(1500);
    };
    const closeAll = async () => {
      for (let i = 0; i < 10 && text().includes("Let's go!"); i++) { const b = buttonByText(/^Let's go!$/); if (b) b.click(); else key('Escape'); await sleep(1500); }
      await sleep(4000);
    };
    const screens = [
      ['map', async () => { location.hash = '#/'; await until(onMap, 30000); await sleep(3000); }],
      ['settings', async () => { location.hash = '#/about'; await sleep(3500); }],
      ['rules-01', async () => { await openLevel(1); await until(() => text().includes("Let's go!"), 30000); await sleep(1000); }],
      ['level-01', closeAll],
      ['win-01', async () => {
        const moves = (MOVES.moves || {})[lvl(1).id] || [];
        await playMoves(lvl(1).id, moves, 0, Date.now() + 300000, -1);
        await until(solvedShown, 60000); await sleep(3000);
      }],
      ['level-33', async () => { location.hash = '#/'; await until(onMap, 30000); await openLevel(33); await closeAll(); }],
      ['endless', async () => {
        location.hash = '#/'; await until(onMap, 30000); location.hash = '#/endless';
        await until(() => session() && session().level.id === 'endless-jugs', 240000); await until(() => !loading(), 240000); await sleep(1500); await closeAll();
      }],
    ];
    signal('audit-start');
    for (const [name, setUp] of screens) {
      try { await setUp(); } catch (e) { mark('audit-setup-error', { name, why: String(e).slice(0, 200) }); }
      (document.activeElement && document.activeElement.blur) && document.activeElement.blur();
      acked = false;
      signal(`audit-${name} ok view=${innerWidth}x${innerHeight}`);
      const touched = await until(() => acked, 120000, 300);
      signal(`audit-moving ${name} ${touched ? 'touched' : 'timed-out'}`);
    }
    location.hash = '#/';
    await sleep(1500);
    signal('audit-done');
  }

  w.__qa = { cfg, lines: () => lines };
  const begin = () => setTimeout(() => {
    const run = cfg.mode === 'launch' ? launchMode : cfg.mode === 'play' ? playMode : cfg.mode === 'loadfail' ? loadFailMode : cfg.mode === 'rating2' ? rating2Mode : cfg.mode === 'audit' ? auditMode : cfg.mode === 'relight' ? relightMode : null;
    if (!run) return;
    run().catch((e) => mark('director-error', { why: String(e && e.stack ? e.stack : e).slice(0, 400) }));
  }, cfg.mode === 'launch' ? 0 : 4000);
  if (document.readyState === 'complete' || cfg.mode === 'launch') begin(); else w.addEventListener('load', begin);
})();
