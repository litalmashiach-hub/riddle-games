// TEST ONLY (branch test/rating-prompt-mac-test), never for merging. Cut down from test/qa-whole-branch-ff143d1's
// e2e/qaplay/director.js. The first script of the app's page in the test build. It plays levels by itself, with
// nothing attached to the page: run.sh picks what to do by rewriting ratingsim-config.js inside the installed app
// between launches, and reads the marks from outside (marks.py: the app's Preferences file and WebKit's localStorage).
//   play - opens each level of `levels` from the map by a script click on its card, closes the rules card, plays half
//          the solver's winning moves through the game's debug hook (window.__riddle), holds `midHold` seconds
//          mid-riddle, plays the rest, then holds `cardHold` seconds on the win card touching NOTHING (the rating
//          request waits for a resting player), and goes back by the card's "All levels".
//   backdate - before the game starts, moves the progress entry's firstWin back by that many days: the stand-in for
//          "a later day" (the simulator's clock is the Mac's own).
// Every call that the page makes to the app's Rating plugin is marked too (rating-call).
(() => {
  const cfg = Object.assign({ name: '?', mode: 'idle', fps: 6, levels: [], backdate: 0, midHold: 6, cardHold: 9, levelLimit: 600 }, window.__simConfig || {});
  const MOVES = window.__simMoves || { order: [], moves: {} };
  const w = window;
  const KEY = 'qa:log';
  const PROGRESS = 'riddle-games:progress:v1';

  // ---- fps cap: the hosted Macs have no GPU ------------------------------------------------------------------
  if (cfg.mode === 'play' && cfg.fps > 0) {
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

  // ---- marks ----------------------------------------------------------------------------------------------
  let lines = [];
  try { lines = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { lines = []; }
  const boot = Math.random().toString(36).slice(2, 8);
  const status = { level: 0 };
  const progress = () => { try { return JSON.parse(localStorage.getItem(PROGRESS) || 'null'); } catch (e) { return 'unreadable'; } };
  const brief = (p) => (p && typeof p === 'object' ? { solved: Object.values(p.stars || {}).filter((n) => n > 0).length, firstWin: p.firstWin, ratingAsked: p.ratingAsked } : p);
  let banner = null;
  function mark(phase, extra) {
    const m = Object.assign({ t: Date.now(), run: cfg.name, mode: cfg.mode, boot, phase, level: status.level, hash: location.hash, progress: brief(progress()) }, extra || {});
    lines.push(m);
    const text = JSON.stringify(lines);
    try { localStorage.setItem(KEY, text); } catch (e) { /* full */ }
    try {
      const cap = w.Capacitor;
      if (cap && cap.nativePromise) (realNative || cap.nativePromise).call(cap, 'Preferences', 'set', { key: 'qa.log', value: text }).catch(() => {});
    } catch (e) { /* no bridge */ }
    try {
      if (!banner && document.body) {
        banner = document.createElement('div');
        banner.setAttribute('aria-hidden', 'true');
        banner.style.cssText = 'position:fixed;left:30%;top:0;z-index:99999;font:9px monospace;color:#fff;background:rgba(0,0,0,.55);padding:0 3px;pointer-events:none;';
        document.body.appendChild(banner);
      }
      if (banner) banner.textContent = `TEST ${cfg.name} L${status.level} ${phase} ${new Date(m.t).toISOString().slice(11, 19)}`;
    } catch (e) { /* no page yet */ }
    return m;
  }

  // ---- every call to the app's Rating plugin, seen at the bridge ---------------------------------------------
  let realNative = null;
  try {
    const cap = w.Capacitor;
    if (cap && typeof cap.nativePromise === 'function') {
      realNative = cap.nativePromise;
      cap.nativePromise = function (plugin, method, options) {
        const p = realNative.call(this, plugin, method, options);
        if (plugin === 'Rating') {
          mark('rating-call', { method });
          Promise.resolve(p).then((r) => mark('rating-answer', { answer: r }), (e) => mark('rating-error', { error: String(e && e.message || e) }));
        }
        return p;
      };
    }
  } catch (e) { /* no bridge */ }

  // ---- "a later day": the first win's day moved back, before the game reads it ---------------------------------
  if (cfg.mode === 'play' && cfg.backdate > 0) {
    const p = progress();
    if (p && typeof p === 'object' && p.firstWin) {
      const d = new Date(p.firstWin + 'T12:00:00');
      d.setDate(d.getDate() - cfg.backdate);
      const was = p.firstWin;
      p.firstWin = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      localStorage.setItem(PROGRESS, JSON.stringify(p));
      mark('backdated', { was, now: p.firstWin });
    } else mark('backdate-skipped', { why: 'no firstWin in the saved progress' });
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
  const solvedShown = () => !!document.querySelector('[role="dialog"][aria-label="Solved!"]');
  const buttonByText = (re) => Array.from(document.querySelectorAll('button')).find((b) => re.test((b.textContent || '').trim()) && b.offsetParent !== null);
  const key = (k) => w.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

  async function toMap(label) {
    if (onMap()) return true;
    const all = buttonByText(/^All levels$/) || document.querySelector('button[aria-label="Back to levels"]');
    if (all) all.click(); else location.hash = '#/';
    const ok = await until(onMap, 30000);
    await sleep(1200);
    mark('map', { after: label, ok });
    return ok;
  }

  async function closeRules() {
    const shown = await until(() => text().includes("Let's go!"), 20000);
    if (!shown) return 'none';
    await sleep(1500);
    for (let i = 0; i < 10 && text().includes("Let's go!"); i++) {
      const b = buttonByText(/^Let's go!$/);
      if (b) b.click(); else key('Escape');
      await sleep(1500);
    }
    return text().includes("Let's go!") ? 'stuck' : 'closed';
  }

  async function playMoves(moves, from, to, limit) {
    for (let i = from; i < to; i++) {
      const ready = await until(() => { const s = session(); return s && (s.status.kind !== 'playing' || !s.busy); }, Math.max(1000, limit - Date.now()), 100);
      if (!ready || session().status.kind !== 'playing') return false;
      session().play(moves[i]);
      if (!(await until(() => session().moves.length >= i + 1, 90000, 100))) return false;
    }
    return true;
  }

  async function playLevel(l) {
    const limit = Date.now() + cfg.levelLimit * 1000;
    status.level = l.number;
    if (!(await toMap('before'))) { mark('fail', { why: 'map not shown' }); return false; }
    const card = document.querySelector(`button[aria-label^="Level ${l.number}:"]`);
    if (!card) { mark('fail', { why: 'no card on the map' }); return false; }
    try { card.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* ignore */ }
    await sleep(800);
    card.click();
    if (!(await until(() => { const s = session(); return s && s.level.id === l.id; }, 240000, 100))) { mark('fail', { why: 'level did not open' }); return false; }
    await until(() => !loading(), 240000);
    const rules = await closeRules();
    await sleep(2500);
    mark('start', { id: l.id, rules });
    const moves = (MOVES.moves || {})[l.id] || [];
    const half = Math.floor(moves.length / 2);
    await playMoves(moves, 0, half, limit);
    mark('mid', { made: session().moves.length, of: moves.length });
    await sleep(cfg.midHold * 1000);
    mark('mid-held', { made: session().moves.length });
    await playMoves(moves, half, moves.length, limit);
    const won = await until(() => { const s = session(); return s && s.status.kind === 'won' && solvedShown(); }, 120000, 50);
    mark(won ? 'win' : 'fail', { id: l.id, moves: session() ? session().moves.length : -1 });
    if (!won) return false;
    // Hands off: the rating request waits for a player resting on the card.
    await sleep(cfg.cardHold * 1000);
    mark('card-held', { card: solvedShown() });
    return true;
  }

  async function playMode() {
    const plan = (MOVES.order || []).filter((l) => cfg.levels.includes(l.number));
    mark('play-boot', { view: innerWidth + 'x' + innerHeight, plan: plan.map((l) => l.number) });
    await until(onMap, 120000, 100);
    await sleep(1500);
    for (const l of plan) await playLevel(l);
    await toMap('end');
    mark('done');
  }

  const start = () => { if (cfg.mode === 'play') playMode().catch((e) => mark('director-error', { error: String(e && e.stack || e) })); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
