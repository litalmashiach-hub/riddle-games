// TEST ONLY (branch test/level-start-loss-run), never for merging.
// The first script of the app's page in this test build. It plays levels by itself through the game's debug hook,
// and before each level named in `stallAt` it asks the run script outside (run.sh) to stop WebKit's graphics
// process for a while ("stall-ask" mark), waits `stallLead` seconds, and then opens the level: the level's 3D scene
// is made while the graphics process does not answer, as on the swamped test Mac where a 3D call threw.
// With `fault: 'kill'` the run script kills that process instead, `killAfter[i]` seconds after the i-th such level
// opens, as when it crashed on the swamped test Mac just as a level's 3D context was made.
// It notes every page error with its message and stack, every "context lost" and "context restored", whether the
// "This level can't be shown" card came up (even for a moment), and how long the loading curtain stayed.
// What it did goes out through Capacitor's Preferences store and localStorage, which run.sh reads from outside.
(() => {
  const cfg = Object.assign(
    { name: '?', levels: [], stallAt: [], stallLead: 25, fault: 'stop', killAfter: [], fps: 0, rest: 20, startDelay: 15, levelLimit: 600, unlockSound: true },
    window.__levelstartConfig || {},
  );
  const MOVES = window.__levelstartMoves || {};
  const KEY = 'levelstart:log';
  const w = window;
  const t0 = Date.now();

  try {
    const stars = {};
    for (const l of MOVES.order || []) stars[l.id] = 3;
    localStorage.setItem('riddle-games:progress:v1', JSON.stringify({ stars }));
  } catch (e) { /* no storage */ }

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

  const since = () => Math.round((Date.now() - t0) / 100) / 10;
  const faults = [];
  const events = [];
  w.addEventListener('error', (e) => faults.push({ at: since(), message: String(e.message || ''), stack: String((e.error && e.error.stack) || '').slice(0, 700) }));
  w.addEventListener('unhandledrejection', (e) => faults.push({ at: since(), message: 'rejection: ' + String((e.reason && e.reason.message) || e.reason), stack: String((e.reason && e.reason.stack) || '').slice(0, 700) }));
  document.addEventListener('webglcontextlost', () => events.push(since() + ' lost'), true);
  document.addEventListener('webglcontextrestored', () => events.push(since() + ' restored'), true);
  const ow = console.warn;
  console.warn = function (...a) { try { events.push(since() + ' warn: ' + a.map(String).join(' ').slice(0, 300)); } catch (x) { /* */ } return ow.apply(console, a); };
  let cardSeen = false;
  const cardNow = () => !!document.querySelector('[role="alertdialog"]');
  new MutationObserver(() => { if (cardNow()) cardSeen = true; }).observe(document, { childList: true, subtree: true });

  let lines = [];
  let banner = null;
  const status = { phase: 'boot', level: 0, pos: 0 };
  function mark(phase, extra) {
    const m = Object.assign({ t: Date.now(), at: since(), run: cfg.name, phase, level: status.level, pos: status.pos, faults: faults.length, events: events.length, card: cardNow() }, extra || {});
    lines.push(m);
    status.phase = phase;
    const text = JSON.stringify(lines);
    try { localStorage.setItem(KEY, text); } catch (e) { /* full */ }
    try {
      const cap = w.Capacitor;
      if (cap && cap.nativePromise) cap.nativePromise('Preferences', 'set', { key: 'levelstart.log', value: text }).catch(() => {});
    } catch (e) { /* no bridge */ }
    try {
      if (!banner && document.body) {
        banner = document.createElement('div');
        banner.setAttribute('aria-hidden', 'true');
        banner.style.cssText = 'position:fixed;left:30%;top:0;z-index:99999;font:9px monospace;color:#fff;background:rgba(0,0,0,.55);padding:0 3px;pointer-events:none;';
        document.body.appendChild(banner);
      }
      if (banner) banner.textContent = `${cfg.name} L${status.level} ${phase} ${new Date(m.t).toISOString().slice(11, 19)} faults=${faults.length} card=${m.card}`;
    } catch (e) { /* no page yet */ }
    return m;
  }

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
  const curtain = () => !!document.querySelector('[aria-label="Loading level"]');
  const onMap = () => !/#\/level\//.test(location.hash) && !curtain();
  const solvedShown = () => Array.from(document.querySelectorAll('h2')).some((h) => /Solved!/.test(h.textContent || ''));
  const key = (k) => w.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  const lostNow = () => { try { return w.__stage.gl.getContext().isContextLost(); } catch (e) { return null; } };
  const made = () => { try { return w.__stage.made(); } catch (e) { return null; } };

  async function playLevel(l, pos) {
    status.level = l.number;
    status.pos = pos;
    const stall = cfg.stallAt.includes(pos);
    if (stall) {
      mark('stall-ask', { id: l.id, lead: cfg.stallLead, fault: cfg.fault || 'stop', after: (cfg.killAfter || [])[cfg.stallAt.indexOf(pos)] || 0 });
      await sleep(cfg.stallLead * 1000);
    }
    const t1 = Date.now();
    const limit = t1 + cfg.levelLimit * 1000;
    const left = () => Math.max(1000, limit - Date.now());
    cardSeen = false;
    const f0 = faults.length, e0 = events.length;
    mark('open', { id: l.id, stall });
    location.hash = '#/level/' + l.id;
    const there = await until(() => session() && session().level.id === l.id, Math.min(left(), 240000));
    if (!there) { mark('fail', { why: 'level did not open' }); return false; }
    // The curtain goes when the scene is drawn. With the card up and nobody to press "Try again", it never does.
    const shown = await until(() => !curtain(), Math.min(left(), 240000));
    const curtainSecs = Math.round((Date.now() - t1) / 1000);
    await sleep(1500);
    for (let i = 0; i < 20 && (document.body.innerText || '').includes("Let's go!"); i++) { key('Escape'); await sleep(1500); }
    await sleep(2500);
    mark('start', { curtainSecs, shown, cardSeen, cardNow: cardNow(), lost: lostNow(), made: made(), newFaults: faults.slice(f0), newEvents: events.slice(e0) });
    const moves = (MOVES.moves || {})[l.id] || [];
    for (let i = 0; i < moves.length; i++) {
      const ready = await until(() => { const s = session(); return s.status.kind !== 'playing' || !s.busy; }, Math.min(left(), 90000), 100);
      if (!ready || session().status.kind !== 'playing') break;
      session().play(moves[i]);
      const did = await until(() => session().moves.length >= i + 1, Math.min(left(), 90000), 100);
      if (!did) break;
      if (Date.now() > limit) break;
    }
    const won = await until(() => session() && session().status.kind === 'won' && solvedShown(), Math.min(left(), 120000));
    const s = session();
    mark(won ? 'win' : 'fail', { moves: s ? s.moves.length : -1, of: moves.length, cardSeen, cardNow: cardNow(), lost: lostNow(), made: made(), newFaults: faults.slice(f0), newEvents: events.slice(e0) });
    if (cfg.rest > 0) await sleep(cfg.rest * 1000);
    return won;
  }

  async function run() {
    mark('boot', { ua: navigator.userAgent, view: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio });
    await sleep(cfg.startDelay * 1000);
    if (cfg.unlockSound) key('Enter');
    await sleep(1000);
    const byNumber = new Map((MOVES.order || []).map((l) => [l.number, l]));
    const seq = cfg.levels.map((n) => byNumber.get(n)).filter(Boolean);
    for (let i = 0; i < seq.length; i++) {
      try { await playLevel(seq[i], i + 1); } catch (e) { mark('fail', { why: String(e).slice(0, 200) }); }
      location.hash = '#/';
      await until(onMap, 20000);
      await sleep(3000);
      mark('map');
    }
    status.level = 99;
    mark('done', { faultList: faults.slice(0, 20), eventList: events.slice(0, 60) });
  }
  const begin = () => setTimeout(() => { run().catch((e) => mark('director-error', { why: String(e && e.stack ? e.stack : e).slice(0, 400) })); }, 4000);
  if (document.readyState === 'complete') begin(); else w.addEventListener('load', begin);
})();
