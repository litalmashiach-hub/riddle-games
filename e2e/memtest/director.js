// TEST ONLY (branch test/memory-no-inspector, here test/page-growth-run), never for merging.
// test/page-growth-run: `levels` is the order of play and may repeat a level; holdAfter and snapAfter count
// positions in that order (the k-th level played), not level numbers. A 'snap' hold is a rest on the map with no
// memory warning, while run.sh takes vmmap and heap listings. Every mark also counts the page's elements and CSS rules.
// The first script of the app's page in the memory test build. It plays the levels by itself, through the game's
// debug hook, on a timer: no Appium, no XCUITest, no Safari Web Inspector touches the page. What it did and when
// goes out through three doors that need no inspector: Capacitor's Preferences store (a file in the app's data
// folder), localStorage (WebKit's own file there) and a line of small text at the top of the screen (for the
// simulator's screenshots). The shell script (run.sh) reads those from outside.
// window.__memtestConfig comes from memtest-config.js, which run.sh writes into the built app before each run.
(() => {
  const cfg = Object.assign(
    { name: '?', levels: [], fps: 0, music: true, rest: 30, holdAfter: [], holdSecs: 150, snapAfter: [], snapSecs: 300, endHoldSecs: 600, startDelay: 15, waitForGo: 0, levelLimit: 600, unlockSound: true },
    window.__memtestConfig || {},
  );
  const MOVES = window.__memtestMoves || {};
  const KEY = 'memtest:log';
  const NEXT = 'memtest:next';
  const w = window;

  // All levels open, as for a player who has finished them (the director opens levels by their address).
  try {
    if (!localStorage.getItem(NEXT)) {
      const stars = {};
      for (const l of MOVES.order || []) stars[l.id] = 3;
      localStorage.setItem('riddle-games:progress:v1', JSON.stringify({ stars }));
      // test/safari-screen-holder: sound false turns the game's Sound switch off too (and with it the music), so
      // that no sound engine need be made at all.
      if (cfg.sound === false) localStorage.setItem('riddle-games:settings:v1', JSON.stringify({ sound: false, music: false }));
      else if (cfg.music === false) localStorage.setItem('riddle-games:settings:v1', JSON.stringify({ music: false }));
    }
  } catch (e) { /* no storage */ }

  // Every sound engine the page makes, to say whether sound ran (the game makes them through window.AudioContext).
  const audio = [];
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = w[name];
    if (typeof Real !== 'function') continue;
    w[name] = class extends Real { constructor(o) { super(o); audio.push(this); } };
  }

  // At most cfg.fps frames a second (0: no cap), as in the earlier harness (e2e/app/page-hooks.ts).
  if (cfg.fps > 0) {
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

  const faults = [];
  w.addEventListener('error', (e) => faults.push(String((e.error && e.error.stack) || e.message).slice(0, 300)));
  w.addEventListener('unhandledrejection', (e) => faults.push(('rejection: ' + ((e.reason && e.reason.stack) || e.reason)).slice(0, 300)));

  let lines = [];
  try { lines = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { lines = []; }
  let banner = null;
  const status = { phase: 'boot', level: 0, pos: 0, marks: 0 };
  function gl() {
    try {
      const r = w.__glLedger && w.__glLedger.read();
      if (!r) return null;
      return { mb: r.mb, tex: r.live.Texture, ctx: r.contextsLive, made: r.contextsMade, fps: r.fps };
    } catch (e) { return null; }
  }
  function page() {
    const o = {};
    try { o.dom = document.getElementsByTagName('*').length; o.canv = document.getElementsByTagName('canvas').length; } catch (e) { /* none */ }
    try {
      let rules = 0;
      for (const sh of Array.from(document.styleSheets)) { try { rules += sh.cssRules.length; } catch (e) { /* closed sheet */ } }
      o.sheets = document.styleSheets.length; o.css = rules;
    } catch (e) { /* none */ }
    return o;
  }
  function mark(phase, extra) {
    const m = Object.assign({ t: Date.now(), run: cfg.name, phase, level: status.level, pos: status.pos || 0, pg: page(), pr: w.__probe ? w.__probe.read() : null, gl: gl(), audio: audio.map((a) => a.state).join(',') || 'none', faults: faults.length, hidden: document.visibilityState === 'hidden' ? 1 : 0 }, extra || {});
    lines.push(m);
    status.phase = phase; status.marks = lines.length;
    const text = JSON.stringify(lines);
    try { localStorage.setItem(KEY, text); } catch (e) { /* full */ }
    // test/safari-page-growth: the website in Safari has no Capacitor store; the marks go to the harness's own
    // little server on the Mac (serve.py), which serves the page and writes them to a file. Same origin, no inspector.
    if (cfg.post) { try { fetch('./memtest-log', { method: 'POST', body: text, keepalive: text.length < 60000 }).catch(() => {}); } catch (e) { /* no fetch */ } }
    try {
      const cap = w.Capacitor;
      if (cap && cap.nativePromise) cap.nativePromise('Preferences', 'set', { key: 'memtest.log', value: text }).catch(() => {});
    } catch (e) { /* no bridge */ }
    try {
      if (!banner && document.body) {
        banner = document.createElement('div');
        banner.setAttribute('aria-hidden', 'true');
        banner.style.cssText = 'position:fixed;left:30%;top:0;z-index:99999;font:9px monospace;color:#fff;background:rgba(0,0,0,.55);padding:0 3px;pointer-events:none;';
        document.body.appendChild(banner);
      }
      if (banner) banner.textContent = `${cfg.name} L${status.level} ${phase} ${new Date(m.t).toISOString().slice(11, 19)} gl=${m.gl ? m.gl.mb + 'MB/' + m.gl.tex + 'tex' : '-'} a=${m.audio}`;
    } catch (e) { /* no page yet */ }
    return m;
  }
  w.__memtest = { status: () => Object.assign({ gl: gl(), n: document.getElementsByTagName('*').length }, status), lines: () => lines, cfg };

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
  const onMap = () => !/#\/level\//.test(location.hash) && !document.querySelector('[aria-label="Loading level"]');
  const solvedShown = () => Array.from(document.querySelectorAll('h2')).some((h) => /Solved!/.test(h.textContent || ''));
  const key = (k) => w.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

  async function toMap(secs, label) {
    location.hash = '#/';
    await until(onMap, 20000);
    await sleep(1500);
    mark(label + '-map');
    if (secs > 0) { await sleep(secs * 1000); mark(label + '-map-rest', { secs }); }
  }

  async function playLevel(l, pos) {
    const t0 = Date.now();
    const limit = t0 + cfg.levelLimit * 1000;
    const left = () => Math.max(1000, limit - Date.now());
    status.level = l.number;
    status.pos = pos;
    try { localStorage.setItem(NEXT, String(pos)); } catch (e) { /* ignore */ }
    mark('open', { id: l.id });
    location.hash = '#/level/' + l.id;
    const there = await until(() => session() && session().level.id === l.id, Math.min(left(), 240000));
    if (!there) { mark('fail', { why: 'level did not open' }); return false; }
    await until(() => !document.querySelector('[aria-label="Loading level"]'), Math.min(left(), 240000));
    await sleep(1500);
    // The rules card is closed by Escape, the game's own key. A key press is also "the player's first act",
    // which lets the game start its sound and music (the app allows sound without a touch; see the report).
    for (let i = 0; i < 20 && (document.body.innerText || '').includes("Let's go!"); i++) { key('Escape'); await sleep(1500); }
    await sleep(2500);
    mark('start', { loadSecs: Math.round((Date.now() - t0) / 1000) });
    const moves = (MOVES.moves || {})[l.id] || [];
    for (let i = 0; i < moves.length; i++) {
      const ready = await until(() => { const s = session(); return s.status.kind !== 'playing' || !s.busy; }, Math.min(left(), 90000), 100);
      if (!ready || session().status.kind !== 'playing') break;
      session().play(moves[i]);
      const made = await until(() => session().moves.length >= i + 1, Math.min(left(), 90000), 100);
      if (!made) break;
      if (Date.now() > limit) break;
    }
    const won = await until(() => session() && session().status.kind === 'won' && solvedShown(), Math.min(left(), 120000));
    const s = session();
    mark(won ? 'win' : 'fail', { moves: s ? s.moves.length : -1, of: moves.length, status: s ? s.status.kind : '?', playSecs: Math.round((Date.now() - t0) / 1000) });
    if (cfg.rest > 0) { await sleep(cfg.rest * 1000); mark('win-rest', { secs: cfg.rest }); }
    return won;
  }

  async function run() {
    let from = 0;
    try { from = Number(localStorage.getItem(NEXT) || 0); } catch (e) { from = 0; }
    mark(from ? 'relaunched' : 'boot', { ua: navigator.userAgent, view: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio, fps: cfg.fps, music: cfg.music, settings: (() => { try { return localStorage.getItem('riddle-games:settings:v1'); } catch (e) { return '?'; } })(), quality: (() => { try { return JSON.parse(localStorage.getItem('riddle-games:settings:v1') || '{}').quality || 'default'; } catch (e) { return '?'; } })(), from });
    if (cfg.waitForGo > 0) {
      const go = await until(() => w.__memtestGo, cfg.waitForGo * 1000, 500);
      mark(go ? 'go' : 'go-timeout');
    } else await sleep(cfg.startDelay * 1000);
    if (cfg.unlockSound) key('Enter');
    await sleep(1000);
    mark('map-start');
    // The order of play, by position; a relaunched app goes on after the level it was in.
    const byNumber = new Map((MOVES.order || []).map((l) => [l.number, l]));
    const seq = cfg.levels.map((n) => byNumber.get(n)).filter(Boolean);
    for (let i = from; i < seq.length; i++) {
      const l = seq[i], pos = i + 1;
      let won = false;
      try { won = await playLevel(l, pos); } catch (e) { mark('fail', { why: String(e).slice(0, 200) }); }
      await toMap(cfg.rest, 'after');
      if (cfg.snapAfter.includes(pos)) {
        // The shell script sees this mark and takes vmmap and heap listings of the page's process; no warning.
        mark('snap', { secs: cfg.snapSecs, won });
        await sleep(cfg.snapSecs * 1000);
        mark('snap-end');
      }
      if (cfg.holdAfter.includes(pos)) {
        // The shell script sees this mark and sends the simulator a memory warning; the app just sits on the map.
        mark('hold', { secs: cfg.holdSecs, won });
        await sleep(cfg.holdSecs * 1000);
        mark('hold-end');
      }
    }
    status.level = 99;
    try { localStorage.setItem(NEXT, '999'); } catch (e) { /* ignore */ }
    mark('done', { faultList: faults.slice(0, 10) });
    // Sits on the map while the shell script watches memory, sends warnings, and (in the inspector run) detaches.
    for (let i = 0; i < cfg.endHoldSecs / 30; i++) { await sleep(30000); mark('end-hold', { n: i + 1 }); }
  }
  const begin = () => setTimeout(() => { run().catch((e) => mark('director-error', { why: String(e && e.stack ? e.stack : e).slice(0, 400) })); }, 4000);
  if (document.readyState === 'complete') begin(); else w.addEventListener('load', begin);
})();
