// TEST ONLY (branches test/qa-whole-branch-* and test/qa-ipad-*), never for merging.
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
//   audit    - puts up the screens for Apple's accessibility audit, one by one, named by one marker element that
//              the UI test taps to go on (as on branch test/ios-accessibility-audit).
//   review   - drives nothing. For the reviewer's-path UI test (A11yAudit/UITests/ReviewPath.swift), which taps the
//              app itself, it keeps one unseen, untouchable element up to date whose accessibility label says where
//              on the screen level 1's animals and the first-play guide's ring are drawn, and what the page shows.
// In every mode, each call the page makes to the app's Rating plugin is marked (rating-call, rating-answer), and in
// play mode a "can't be shown" card is marked when it appears. Play mode can move the saved day of the first win back
// (`backdate` days) before the game reads it: the stand-in for "a later day" (after test/qa-rating-ipad-6c2ee58).
(() => {
  const cfg = Object.assign(
    { name: '?', mode: 'idle', repeat: 0, holdWin: 0, seedStarsBelow: 0, part: '', fps: 0, levels: [], endless: 2, bgAt: [], killAt: [], failLevel: 0, shotWait: 5, levelLimit: 600, backdate: 0 },
    window.__qaConfig || {},
  );
  const MOVES = window.__qaMoves || { order: [], moves: {} };
  const w = window;

  // ---- review mode: read the 3D scene of the game, read-only (after READ_SCENE in e2e/taps/harness.ts) --------
  // React hands every root it commits to a devtools hook if one is on the page; the 3D root's container holds the
  // scene and the camera. Installed only in review mode, before the game's own code runs.
  // Most recently committed last: a level played again gets a new 3D root, and the old one must not be read.
  const roots = new Map();
  if (cfg.mode === 'review') {
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      renderers: new Map(), supportsFiber: true, isDisabled: false,
      inject(r) { const id = this.renderers.size + 1; this.renderers.set(id, r); return id; },
      onCommitFiberRoot(_id, root) { roots.delete(root); roots.set(root, Date.now()); },
      onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {}, checkDCE() {},
    };
  }
  const three = () => {
    for (const r of Array.from(roots.keys()).reverse()) {
      const c = r.containerInfo;
      if (c && typeof c.getState === 'function' && c.getState().scene) {
        const st = c.getState();
        if (st.gl && st.gl.domElement && st.gl.domElement.isConnected) return st;
      }
    }
    return null;
  };
  const project = (st, x, y, z) => {
    const cam = st.camera;
    cam.updateMatrixWorld();
    const rect = st.gl.domElement.getBoundingClientRect();
    const v = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements;
    const ap = (e, a, b, c, d) => [e[0] * a + e[4] * b + e[8] * c + e[12] * d, e[1] * a + e[5] * b + e[9] * c + e[13] * d, e[2] * a + e[6] * b + e[10] * c + e[14] * d, e[3] * a + e[7] * b + e[11] * c + e[15] * d];
    const a = ap(v, x, y, z, 1);
    const b = ap(p, a[0], a[1], a[2], a[3]);
    return { x: rect.left + ((b[0] / b[3] + 1) / 2) * rect.width, y: rect.top + ((1 - b[1] / b[3]) / 2) * rect.height };
  };
  const listens = (o) => { const h = o.__r3f && o.__r3f.handlers; return h ? Object.keys(h).filter((k) => h[k]) : []; };
  const shownObj = (o) => { for (let n = o; n; n = n.parent) if (!n.visible) return false; return true; };
  const boxOf = (st, root) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    root.traverse((o) => {
      if (!o.geometry || !o.isMesh || !shownObj(o)) return;
      o.updateWorldMatrix(true, false);
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox, e = o.matrixWorld.elements;
      for (const X of [bb.min.x, bb.max.x]) for (const Y of [bb.min.y, bb.max.y]) for (const Z of [bb.min.z, bb.max.z]) {
        const q = project(st, e[0] * X + e[4] * Y + e[8] * Z + e[12], e[1] * X + e[5] * Y + e[9] * Z + e[13], e[2] * X + e[6] * Y + e[10] * Z + e[14]);
        x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
      }
    });
    return x0 === Infinity ? null : { x0, y0, x1, y1 };
  };
  /** The middle of what the listening 3D object nearest `world` (within `within`) draws, as e2e/taps' middleOf. */
  const middleNear = (world, within) => {
    const st = three();
    if (!st) return null;
    let best = null, bd = within;
    st.scene.traverse((o) => {
      if (!listens(o).includes('onClick') || !shownObj(o)) return;
      o.updateWorldMatrix(true, false);
      const e = o.matrixWorld.elements;
      const d = Math.hypot(e[12] - world[0], e[13] - world[1], e[14] - world[2]);
      if (d <= bd) { bd = d; best = o; }
    });
    if (!best) return null;
    const b = boxOf(st, best);
    const e = best.matrixWorld.elements;
    return b ? { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 } : project(st, e[12], e[13], e[14]);
  };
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
  if ((cfg.mode === 'play' || cfg.mode === 'review') && cfg.fps > 0) {
    const raf = w.requestAnimationFrame.bind(w), caf = w.cancelAnimationFrame.bind(w);
    const gap = 1000 / cfg.fps;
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

  // ---- tryagain: stars on every level before the last one played, seeded once, before the game reads them ----
  if ((cfg.mode === 'tryagain' || cfg.mode === 'play') && cfg.seedStarsBelow > 0) {
    try {
      const key0 = 'riddle-games:progress:v1';
      const p = JSON.parse(localStorage.getItem(key0) || '{"stars":{}}');
      if (!p.stars || Object.keys(p.stars).length === 0) {
        p.stars = {};
        for (const l of MOVES.order || []) if (l.number < cfg.seedStarsBelow) p.stars[l.id] = 3;
        localStorage.setItem(key0, JSON.stringify(p));
      }
    } catch (e) { /* ignore */ }
  }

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
  function settings() { try { return JSON.parse(localStorage.getItem('riddle-games:settings:v1') || '{}'); } catch (e) { return {}; } }
  function mark(phase, extra) {
    const m = Object.assign({
      t: Date.now(), run: cfg.name, mode: cfg.mode, boot, phase, level: status.level, hash: location.hash,
      audio: audio.map((a) => a.state).join(',') || 'none', starts: sound.starts, heard: sound.running, music: music(),
      faults: faults.length, console: consoleLines.length, hidden: document.visibilityState === 'hidden' ? 1 : 0,
      rating: typeof ratingCalls === 'number' ? ratingCalls : 0,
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

  // ---- every call to the app's Rating plugin, seen at the bridge (after test/qa-rating-ipad-6c2ee58) ----------
  var ratingCalls = 0; // var: mark() reads it, and may run before this line
  try {
    const cap = w.Capacitor;
    if (cap && typeof cap.nativePromise === 'function') {
      const realNative = cap.nativePromise;
      cap.nativePromise = function (plugin, method, options) {
        const p = realNative.call(this, plugin, method, options);
        if (plugin === 'Rating') {
          ratingCalls++;
          mark('rating-call', { method, card: !!document.querySelector('[role="dialog"][aria-label="Solved!"]') });
          Promise.resolve(p).then((r) => mark('rating-answer', { answer: r }), (e) => mark('rating-error', { error: String((e && e.message) || e) }));
        }
        return p;
      };
    } else mark('no-bridge');
  } catch (e) { /* no bridge */ }

  // ---- "a later day": the saved day of the first win moved back, before the game reads it ------------------------
  const PROGRESS = 'riddle-games:progress:v1';
  const progressBrief = () => {
    try {
      const p = JSON.parse(localStorage.getItem(PROGRESS) || 'null');
      return p ? { solved: Object.values(p.stars || {}).filter((n) => n > 0).length, firstWin: p.firstWin, ratingAsked: p.ratingAsked } : null;
    } catch (e) { return 'unreadable'; }
  };
  if (cfg.mode === 'play' && cfg.backdate > 0) {
    try {
      const p = JSON.parse(localStorage.getItem(PROGRESS) || 'null');
      if (p && p.firstWin) {
        const d = new Date(p.firstWin + 'T12:00:00');
        d.setDate(d.getDate() - cfg.backdate);
        const was = p.firstWin;
        p.firstWin = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        localStorage.setItem(PROGRESS, JSON.stringify(p));
        mark('backdated', { was, now: p.firstWin, progress: progressBrief() });
      } else mark('backdate-skipped', { why: 'no firstWin in the saved progress', progress: progressBrief() });
    } catch (e) { mark('backdate-skipped', { why: String(e) }); }
  }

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
  async function playMoves(id, moves, from, limit, n) {
    for (let i = from; i < moves.length; i++) {
      const ready = await until(() => { const s = session(); return s && (s.status.kind !== 'playing' || !s.busy); }, Math.max(1000, limit - Date.now()), 100);
      if (!ready || session().status.kind !== 'playing') return { made: i, why: ready ? 'status ' + session().status.kind : 'busy' };
      if (cfg.bgAt.includes(n) && i === Math.floor(moves.length / 2) && !bgDone.has(n)) { bgDone.add(n); await background(n, i); }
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
    if (!there) { mark('fail', { why: 'level did not open', cardName, gate: text().slice(0, 200) }); return false; }
    await until(() => !loading(), 240000);
    const rules = await closeRules(20000);
    await sleep(2500);
    const s0 = { starts: sound.starts, heard: sound.running, ticks: (music() || {}).ticks };
    mark('start', { id: l.id, cardName, openMs, rules, settings: settings() });
    await shotPause();
    return finish(l.id, l.number, (MOVES.moves || {})[l.id] || [], 0, limit, s0, tStart);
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
    });
    if (won && cfg.holdWin) await holdWin(n); else await shotPause();
    return won;
  }

  // ---- holdWin (task 8XJKP, run 2): the win card stays up until the shell has taken its pictures --------------
  // What the page itself has on the screen at that moment: the element in the middle, the card, the 3D canvas and
  // whether its WebGL context is lost. If the picture is blank while this says the card is up, WebKit didn't paint.
  function screenState() {
    const cv = Array.from(document.querySelectorAll('canvas'));
    const c = cv[0];
    let lost = null;
    try { const g = c && (c.getContext('webgl2') || c.getContext('webgl')); lost = g ? g.isContextLost() : 'no-context'; } catch (e) { lost = 'error'; }
    const mid = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    const dlg = document.querySelector('[role="dialog"][aria-label="Solved!"]');
    const r = dlg && dlg.getBoundingClientRect();
    return {
      vis: document.visibilityState, hash: location.hash, solved: solvedShown(), dialog: dlg ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), getComputedStyle(dlg).opacity] : null,
      mid: mid ? (mid.tagName + '.' + String(mid.className || '').slice(0, 60) + ' ' + (mid.textContent || '').trim().slice(0, 40)) : null,
      canvases: cv.map((x) => [x.width, x.height, x.isConnected ? 1 : 0, Math.round(x.getBoundingClientRect().width)]), lost,
      status: session() ? session().status.kind : null,
    };
  }
  async function holdWin(n) {
    const t = Date.now();
    mark('win-shot-please', { asked: t, screen: screenState() });
    let got = null;
    while (Date.now() - t < 240000) {
      try { got = await (await fetch('./qaplay-ack.json?t=' + Date.now(), { cache: 'no-store' })).json(); } catch (e) { got = null; }
      if (got && got.done === 'win-shot-please ' + n && got.after >= t) break;
      await sleep(500);
    }
    mark('win-shot-done', { waitMs: Date.now() - t, ok: !!got && got.done === 'win-shot-please ' + n && got.after >= t, screen: screenState() });
    await sleep(1500);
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
    let st = loadState();
    // A new part (a later launch with another config) starts its own plan.
    if ((st.part || '') !== (cfg.part || '')) { st = { part: cfg.part || '' }; saveState(st); }
    let stuckAt = null;
    setInterval(() => {
      const t = text();
      if (/can't be shown/.test(t) && stuckAt !== status.level) { stuckAt = status.level; mark('cant-be-shown', { words: t.replace(/\s+/g, ' ').slice(0, 200) }); }
    }, 1000);
    // cfg.repeat (task 8XJKP): the one level in cfg.levels, played that many times over, each from the map.
    const plan = cfg.repeat > 0 ? Array.from({ length: cfg.repeat }, () => (MOVES.order || []).find((l) => l.number === cfg.levels[0])) : (MOVES.order || []).filter((l) => cfg.levels.includes(l.number));
    mark(st.started ? 'relaunched' : 'play-boot', { view: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio, from: st.i || 0, kill: st.kill || null, hash: location.hash, settings: settings() });
    if (!st.started) { st.started = Date.now(); st.i = 0; st.part = cfg.part || ''; saveState(st); }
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
    mark('done', { faultList: faults.slice(0, 20), consoleList: consoleLines.slice(0, 30), contexts: audio.length, ratingCalls, progress: progressBrief() });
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

  // ---- tryagain: a level whose file failed once, then is back (task 6DWYx) --------------------------------------
  // A: Try again in place.  B: from the map again.  C: a level left unfinished, ended by the system, its file
  // hidden: Try again with the file still away (the app's last resort: one fresh page), then with it back.
  // The shell hides and puts back files when it sees hide-please / restore-please, and ends and relaunches the
  // app at C-kill-please (run.sh). Levels are unlocked by stars seeded before the game starts (below).
  async function tryAgainMode() {
    const st = loadState();
    const nav = ((performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {}).type || '?';
    const L = (n) => (MOVES.order || []).find((x) => x.number === n);
    const [a, b, c] = cfg.levels.map(L);
    const failedCard = () => /didn't open/.test(text());
    const opened = (l) => { const s = session(); return !!s && s.level.id === l.id; };
    const words = () => text().replace(/\s+/g, ' ').slice(0, 200);
    const press = (re) => { const x = buttonByText(re); if (x) x.click(); return !!x; };
    // The shell answers each ask by writing qaplay-ack.json into the app's bundle once the file is hidden or back;
    // the director goes on only then (the marks reach the shell late, up to half a minute on a busy Mac).
    const shell = async (phase, n, extra) => {
      status.level = n;
      const want = phase + ' ' + n + ' ' + Date.now();
      mark(phase, Object.assign({ want }, extra || {}));
      const t = Date.now();
      let got = null;
      while (Date.now() - t < 240000) {
        try { got = await (await fetch('./qaplay-ack.json?t=' + Date.now(), { cache: 'no-store' })).json(); } catch (e) { got = null; }
        if (got && got.done === phase + ' ' + n && got.after >= t - 5000) break;
        await sleep(1000);
      }
      mark('shell-acked', { phase, ok: !!got && got.done === phase + ' ' + n, waitMs: Date.now() - t, got });
      await sleep(2000);
    };
    const openFromMap = async (l) => {
      status.level = l.number;
      await toMap('open ' + l.number);
      const card = document.querySelector(`button[aria-label^="Level ${l.number}:"]`);
      if (!card) { mark('fail', { why: 'no card for ' + l.number }); return false; }
      try { card.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* ignore */ }
      await sleep(800);
      card.click();
      return true;
    };
    const playOut = async (l, from) => {
      await until(() => !loading(), 120000);
      await closeRules(20000);
      await sleep(2000);
      const s0 = { starts: sound.starts, heard: sound.running, ticks: (music() || {}).ticks };
      return finish(l.id, l.number, (MOVES.moves || {})[l.id] || [], from, Date.now() + cfg.levelLimit * 1000, s0, Date.now());
    };
    let stuck = null;
    setInterval(() => { const tx = text(); if (/can't be shown/.test(tx) && stuck !== status.level) { stuck = status.level; mark('cant-be-shown', { words: tx.replace(/\s+/g, ' ').slice(0, 200) }); } }, 1000);
    mark('tryagain-boot', { step: st.step || 'start', nav, view: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio, stars: Object.keys((JSON.parse(localStorage.getItem('riddle-games:progress:v1') || '{}').stars) || {}).length });
    await sleep(1000);
    key('Enter');
    await sleep(1000);

    if (!st.step) {
      // ---- A: Try again in place
      await until(onMap, 60000);
      await shell('hide-please', a.number);
      await openFromMap(a);
      await until(() => failedCard() || opened(a), 60000, 100);
      mark('A-first', { card: failedCard(), opened: opened(a), words: words(), console: consoleLines.slice(-2) });
      await shotPause();
      await shell('restore-please', a.number);
      let t = Date.now();
      const pressedA = press(/^Try again$/);
      await until(() => opened(a) || (failedCard() && Date.now() - t > 3000), 60000, 100);
      mark('A-try-again', { pressed: pressedA, opened: opened(a), card: failedCard(), ms: Date.now() - t, samePage: true, words: words(), console: consoleLines.slice(-2) });
      await shotPause();
      if (opened(a)) await playOut(a, 0);

      // ---- B: back to the map, and the level's card again
      await shell('hide-please', b.number);
      await openFromMap(b);
      await until(() => failedCard() || opened(b), 60000, 100);
      mark('B-first', { card: failedCard(), opened: opened(b), words: words() });
      await shotPause();
      press(/^All levels$/);
      await until(onMap, 20000);
      await sleep(1500);
      await shell('restore-please', b.number);
      t = Date.now();
      await openFromMap(b);
      await until(() => failedCard() || opened(b), 60000, 100);
      mark('B-from-map-again', { opened: opened(b), card: failedCard(), ms: Date.now() - t, samePage: true, words: words() });
      await shotPause();
      if (opened(b)) await playOut(b, 0);

      // ---- C: three moves into level c, then the system ends the app
      await openFromMap(c);
      await until(() => opened(c), 120000, 100);
      await until(() => !loading(), 120000);
      await closeRules(20000);
      await sleep(2000);
      const r = await playMoves(c.id, ((MOVES.moves || {})[c.id] || []).slice(0, 3), 0, Date.now() + 300000, -1);
      await sleep(2500);
      const made = session() ? session().moves.length : -1;
      st.step = 'C'; st.c = { id: c.id, n: c.number, moves: made, save: localStorage.getItem('riddle-games:level:v1') }; saveState(st);
      status.level = c.number;
      mark('C-kill-please', { moves: made, why: r.why, save: st.c.save });
      await sleep(600000);
      mark('C-kill-not-done');
      return;
    }

    status.level = st.c.n;
    if (st.step === 'C') {
      // Launched again: the game opens level c by its save, and its file is away.
      await until(failedCard, 90000, 100);
      mark('C-first', { card: failedCard(), opened: opened(c), hash: location.hash, save: localStorage.getItem('riddle-games:level:v1'), words: words() });
      await shotPause();
      st.step = 'C-pressed'; saveState(st);
      press(/^Try again$/);
      // The last resort reloads the page: this one goes no further.
      await sleep(60000);
      mark('C-no-reload', { card: failedCard(), opened: opened(c), words: words() });
      st.step = 'C-pressed-no-reload'; saveState(st);
    }
    if (st.step === 'C-pressed' || st.step === 'C-pressed-no-reload') {
      await until(failedCard, 90000, 100);
      mark('C-after-press', { nav, reloaded: st.step === 'C-pressed', card: failedCard(), opened: opened(c), hash: location.hash, saveKept: localStorage.getItem('riddle-games:level:v1') === st.c.save, words: words() });
      await shotPause();
      st.step = 'C-back'; saveState(st);
      await shell('restore-please', st.c.n);
      const t = Date.now();
      press(/^Try again$/);
      await until(() => opened(c) || (failedCard() && Date.now() - t > 3000), 60000, 100);
      await until(() => !loading(), 60000);
      await sleep(2500);
      const s = session();
      mark('C-try-again', { opened: opened(c), card: failedCard(), ms: Date.now() - t, samePage: true, movesBefore: st.c.moves, movesAfter: s ? s.moves.length : -1, rules: text().includes("Let's go!"), words: words() });
      await shotPause();
      if (opened(c)) await playOut(c, s.moves.length);
      await toMap('end');
      mark('tryagain-done', { faultList: faults.slice(0, 10), consoleList: consoleLines.slice(0, 10) });
      return;
    }
    mark('tryagain-done', { why: 'a boot after the end', step: st.step });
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

  // ---- review mode -------------------------------------------------------------------------------------------
  // Level 1's animals stand here on the right bank, mirrored on the left (e2e/taps/players/01-wolf-two-sheep.ts).
  const SLOTS = { wolf: { x: 4.1, z: -0.3 }, sheepA: { x: 3.9, z: 1.4 }, sheepB: { x: 5.0, z: 0.8 } };
  async function reviewMode() {
    const probe = document.createElement('div');
    probe.setAttribute('role', 'img');
    probe.setAttribute('aria-label', 'qa-probe starting');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:12px;height:12px;z-index:99999;pointer-events:none;';
    document.body.appendChild(probe);
    // What the page itself received of each touch: counts, and the last pointerdown's place and target.
    const got = { pd: 0, pu: 0, ck: 0, last: 'none' };
    const what = (t) => (t && t.closest ? ((t.closest('button') && (t.closest('button').getAttribute('aria-label') || t.closest('button').textContent || 'button')) || t.tagName) : '?');
    document.addEventListener('pointerdown', (e) => { got.pd++; got.last = `${Math.round(e.clientX)},${Math.round(e.clientY)}:${String(what(e.target)).replace(/\s+/g, '_').slice(0, 24)}`; }, true);
    document.addEventListener('pointerup', () => { got.pu++; }, true);
    document.addEventListener('click', () => { got.ck++; }, true);
    const pt = (p) => (p ? `${Math.round(p.x)},${Math.round(p.y)}` : 'none');
    let n = 0;
    setInterval(() => {
      n++;
      const parts = [`qa-probe n=${n}`, `view=${innerWidth}x${innerHeight}`, `hash=${location.hash || '#/'}`, `roots=${roots.size}`, `pd=${got.pd}`, `pu=${got.pu}`, `ck=${got.ck}`, `lastpd=${got.last}`];
      try { let k = 0; const st = three(); if (st) st.scene.traverse((o) => { if (listens(o).includes('onClick')) k++; }); parts.push(`scene=${st ? 1 : 0}`, `listeners=${k}`); } catch (e) { /* ignore */ }
      try {
        const s = session();
        const lvl1 = s && s.level && s.level.number === 1 && /#\/level\//.test(location.hash);
        if (s) parts.push(`level=${s.level.number}`, `moves=${s.moves.length}`, `status=${s.status.kind}`, `busy=${s.busy ? 1 : 0}`);
        if (lvl1) {
          const state = s.history[s.history.length - 1];
          const plan = (MOVES.moves || {})[s.level.id] || [];
          const next = plan[s.moves.length];
          parts.push(`next=${next ? next.passenger || 'alone' : 'none'}`);
          for (const a of ['wolf', 'sheepA', 'sheepB']) {
            const side = state[a] === 'L' ? -1 : 1;
            parts.push(`${a}=${pt(middleNear([side * SLOTS[a].x, 0, SLOTS[a].z], 1.2))}`);
          }
          const ring = document.querySelector('.guide-ring');
          if (ring && ring.style.visibility !== 'hidden') { const r = ring.getBoundingClientRect(); parts.push(`ring=${Math.round(r.left + r.width / 2)},${Math.round(r.top + r.height / 2)}`); }
          const row = Array.from(document.querySelectorAll('button')).find((b) => /^Row (across|back)/.test(b.getAttribute('aria-label') || ''));
          if (row) parts.push(`row=${(row.getAttribute('aria-label') || '').replace(/\s+/g, '_')}`);
        }
        const g = Array.from(document.querySelectorAll('button')).find((b) => (b.getAttribute('aria-label') || '') === 'Skip the guide');
        if (g) { const say = document.querySelector('[data-testid="first-play-guide-say"]'); parts.push(`guide=${((say && say.textContent) || '').replace(/\s+/g, '_').slice(0, 40)}`); }
        const p = progressBrief();
        if (p && typeof p === 'object') parts.push(`solved=${p.solved}`);
      } catch (e) { parts.push('error=' + String(e).replace(/\s+/g, '_').slice(0, 80)); }
      probe.setAttribute('aria-label', parts.join(' '));
    }, 400);
  }

  w.__qa = { cfg, lines: () => lines };
  const begin = () => setTimeout(() => {
    const run = cfg.mode === 'launch' ? launchMode : cfg.mode === 'play' ? playMode : cfg.mode === 'loadfail' ? loadFailMode : cfg.mode === 'tryagain' ? tryAgainMode : cfg.mode === 'audit' ? auditMode : cfg.mode === 'review' ? reviewMode : null;
    if (!run) return;
    run().catch((e) => mark('director-error', { why: String(e && e.stack ? e.stack : e).slice(0, 400) }));
  }, cfg.mode === 'launch' ? 0 : 4000);
  if (document.readyState === 'complete' || cfg.mode === 'launch') begin(); else w.addEventListener('load', begin);
})();
