/* TEST ONLY (task FJMjf). The second script of the test app's page, after app-test-hooks.js and before the game's own code.
 * It writes down, on the Mac's own clock (Date.now, the simulator shares it):
 *   every finger, lift, cancel and click the page gets, WHAT LAY UNDER IT, whether "Let's go!" sat inside [inert] then,
 *   and whether #scene-message-title was in the page; when that message came and went and when it began to take touches;
 *   when the picture was lost and restored; how long the level's scene took to draw, seen and unseen time apart; when the
 *   page was hidden and shown; and every standstill of the page.
 * It changes nothing in the game. Only what the run asks for by name forces anything: __lt.force (picture and standstill). */
(() => {
  const w = window, d = document, now = () => Date.now();
  // An event's own time stamp, on the same clock: how long it waited for the page is `late`.
  const stamp = (e) => now() - (performance.now() - e.timeStamp);
  const L = { build: w.__ltBuild || '?', id: Math.random().toString(36).slice(2), born: now(), ev: [], msg: [], inert: [], guard: [], pic: [], vis: [], still: [], card: [], hash: [], scenes: [], plans: [], errs: [] };
  const cut = (a, n) => { if (a.length > n) a.splice(0, a.length - n); };
  const go = () => { for (const b of d.querySelectorAll('button')) if ((b.textContent || '').trim() === "Let's go!") return b; return null; };
  const title = () => d.getElementById('scene-message-title');
  const msg = () => { const t = title(); return t && t.closest('[role=alertdialog]'); };
  const leaving = (b) => { for (let e = b; e && e !== d.body; e = e.parentElement) if (e.style && e.style.pointerEvents === 'none') return true; return false; };
  const button = (m, words) => { for (const b of m ? m.querySelectorAll('button') : []) if ((b.textContent || '').trim() === words) return b; return null; };
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10); };
  const name = (e) => {
    if (!e || e.nodeType !== 1) return 'nothing';
    const m = msg(), b = go(), t = e.closest('button');
    if (m && m.contains(e)) return 'MESSAGE' + (t ? ' "' + t.textContent.trim() + '"' : '');
    if (b && b.contains(e)) return "Let's go!";
    if (t) return 'button "' + (t.getAttribute('aria-label') || t.textContent.trim()).slice(0, 30) + '"';
    const c = b && b.closest('[role=dialog]');
    if (c && c.contains(e)) return 'rules card, beside the button';
    return e.tagName + (e.id ? '#' + e.id : '') + (e.getAttribute('role') ? '[' + e.getAttribute('role') + ']' : '') + ' ' + String(e.getAttribute('class') || '').slice(0, 40);
  };
  const see = (e) => {
    const p = e.changedTouches ? e.changedTouches[0] : e, b = go(), r = b && b.getBoundingClientRect(), x = p.clientX, y = p.clientY, top = d.elementFromPoint(x, y);
    const at = stamp(e);
    L.ev.push({ type: e.type, at: Math.round(at), late: Math.round(now() - at), x: Math.round(x), y: Math.round(y), on: name(e.target), top: name(top), topInert: !!(top && top.closest('[inert]')),
      // A dead button is never what the browser finds under the finger, so the button is asked itself.
      overGo: !!(r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom), goThere: !!b, goInert: !!(b && b.closest('[inert]')), title: !!title(), hidden: d.hidden });
    cut(L.ev, 400);
  };
  for (const t of ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'click']) w.addEventListener(t, see, { capture: true, passive: true });
  w.addEventListener('error', (e) => L.errs.push('error ' + e.message));
  w.addEventListener('unhandledrejection', (e) => L.errs.push('rejection ' + e.reason));

  // The level's scene: from the opening of the play screen (its loading curtain) to its first drawn frames ("Setting the scene" ends).
  let hiddenSince = d.hidden ? now() : 0, hiddenAll = 0;
  const hiddenMs = () => hiddenAll + (hiddenSince ? now() - hiddenSince : 0);
  const was = { msg: false, inert: false, guard: null, card: 'none', curtain: false };
  let sceneNow = null;
  const look = () => {
    const t = now(), b = go(), m = msg();
    const card = !b ? 'none' : leaving(b) ? 'leaving' : 'up';
    if (card !== was.card) { was.card = card; L.card.push([card, t]); cut(L.card, 200); }
    if (!!m !== was.msg) {
      was.msg = !!m; was.guard = null;
      const drawn = !!(sceneNow && sceneNow.drawn);
      L.msg.push([m ? 'up' : 'gone', t, m ? { sceneDrawn: drawn, sceneMs: sceneNow ? t - sceneNow.from : null, sceneHiddenMs: sceneNow ? hiddenMs() - sceneNow.h0 : null, lost: picLost(), hidden: d.hidden } : null]);
      cut(L.msg, 100);
      if (m) { L.over = { screen: [innerWidth, innerHeight], go: box(b), all: box(button(m, 'All levels')), again: box(button(m, 'Try again')) }; }
    }
    // The mended build's message lets touches through at first (pointer-events: none); then it takes them.
    const g = m ? (m.style.pointerEvents === 'none' ? 'lets touches through' : 'takes touches') : null;
    if (g !== was.guard) { was.guard = g; if (g) { L.guard.push([g, t]); cut(L.guard, 100); } }
    const q = !!(b && b.closest('[inert]'));
    if (q !== was.inert) { was.inert = q; L.inert.push([q ? 'dead' : 'alive', t]); cut(L.inert, 100); }
    const cur = !!d.querySelector('[role=status][aria-label="Loading level"]');
    const set = d.querySelector('[data-testid="rules-loading"]');
    if (cur && !was.curtain) { sceneNow = { from: t, h0: hiddenMs(), hash: location.hash, drawn: 0 }; L.scenes.push(sceneNow); cut(L.scenes, 40); }
    was.curtain = cur;
    if (sceneNow && !sceneNow.drawn && ((set && set.getAttribute('aria-hidden') === 'true') || (!cur && !set))) { sceneNow.drawn = t; sceneNow.ms = t - sceneNow.from; sceneNow.hiddenMs = hiddenMs() - sceneNow.h0; }
  };
  new MutationObserver(look).observe(d, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'aria-hidden', 'inert'] });
  w.addEventListener('hashchange', () => { L.hash.push([location.hash, now()]); cut(L.hash, 60); look(); });
  d.addEventListener('visibilitychange', () => {
    const t = now();
    if (d.hidden) hiddenSince = hiddenSince || t; else if (hiddenSince) { hiddenAll += t - hiddenSince; hiddenSince = 0; }
    L.vis.push([d.hidden ? 'hidden' : 'shown', t]); cut(L.vis, 100);
    if (d.hidden && plan && plan.when === 'hidden') run(plan);
    if (!d.hidden && plan && plan.giveBackAfterShown != null) { const p = plan; plan = null; setTimeout(() => giveBack(p), p.giveBackAfterShown); }
  });
  // Standstills: this clock ticks every 100 ms, so a gap is time in which the page ran nothing (or slept).
  let tick = now();
  setInterval(() => { const t = now(); if (t - tick > 700) { L.still.push([tick, t]); cut(L.still, 200); } tick = t; }, 100);

  // The pictures (WebGL contexts), as they are made. The key to losing one is taken at once: a lost one hands out none.
  const pics = [];
  const picLost = () => pics.some((p) => p.gl.isContextLost() && p.canvas.isConnected);
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
    const gl = real.call(this, kind, ...a);
    if (gl && /webgl/.test(kind) && !pics.some((p) => p.gl === gl)) {
      const p = { gl, canvas: this, key: gl.getExtension('WEBGL_lose_context') };
      pics.push(p); L.pic.push(['made', now(), pics.length]);
      this.addEventListener('webglcontextlost', () => L.pic.push(['lost', now(), pics.indexOf(p) + 1]));
      this.addEventListener('webglcontextrestored', () => L.pic.push(['restored', now(), pics.indexOf(p) + 1]));
      cut(L.pic, 200);
    }
    return gl;
  };
  // Held: a picture that the system gives back is dropped again at once, before the game hears of it, so that the
  // message stays up. A new canvas ("Try again" makes one) isn't touched.
  let held = null;
  w.addEventListener('webglcontextrestored', (e) => {
    const p = held && held.find((x) => x.canvas === e.target);
    if (!p) return;
    e.stopImmediatePropagation();
    L.pic.push(['given back, dropped again', now(), pics.indexOf(p) + 1]);
    try { (p.gl.getExtension('WEBGL_lose_context') || p.key).loseContext(); } catch (x) { L.errs.push('hold: ' + x); }
  }, true);

  // The way that needs no process to be ended: the page itself drops the picture, stands still, and asks for the picture back.
  let plan = null;
  const giveBack = (p) => { for (const k of p.keys || []) { try { k.restoreContext(); } catch (e) { L.errs.push('give back: ' + e); } } p.gaveBack = now(); };
  const run = (p) => {
    p.ran = now();
    p.keys = pics.filter((x) => x.key && !x.gl.isContextLost() && x.canvas.isConnected).map((x) => x.key);
    for (const k of p.keys) k.loseContext();
    if (p.loseFor != null) setTimeout(() => giveBack(p), p.loseFor);
    if (p.standFor) setTimeout(() => { p.stoodFrom = now(); const end = performance.now() + p.standFor; while (performance.now() < end); p.stoodTo = now(); }, 50);
  };
  const lt = (w.__lt = {
    /** { in: ms from now, or when: 'hidden'; loseFor: ms, or giveBackAfterShown: ms; standFor: ms } */
    force(p) { const q = { ...p, asked: now() }; L.plans.push(q); cut(L.plans, 50); if (q.when) plan = q; else setTimeout(() => run(q), q.in || 0); return { pictures: pics.filter((x) => x.key && x.canvas.isConnected).length, at: q.asked + (q.in || 0) }; },
    hold(on) { held = on ? pics.filter((x) => x.canvas.isConnected) : null; return held ? held.length : 0; },
    /** Where things are now, and the last place where the message's buttons were seen. */
    where() { const b = go(); return { now: now(), id: L.id, build: L.build, hash: location.hash, screen: [innerWidth, innerHeight], go: box(b), card: was.card, msg: !!msg(), dead: !!(b && b.closest('[inert]')), lost: picLost(), guard: was.guard, again: box(button(msg(), 'Try again')), all: box(button(msg(), 'All levels')), drawn: !!(sceneNow && sceneNow.drawn), over: L.over || null, hidden: d.hidden, moves: (() => { try { return w.__riddle.getState().moves.length; } catch { return null; } })(), saved: (() => { try { return JSON.parse(localStorage.getItem('riddle-games:level:v1') || 'null')?.moves?.length ?? 0; } catch { return null; } })(), rules: !!d.querySelector('button[aria-label="Rules"]'), map: !!d.querySelector('[aria-label="About and settings"]') }; },
    /** All that was written down since `t`, with the state each thing had just before. */
    since(t) {
      const f = (a, at = 1) => { const i = a.findIndex((x) => x[at] >= t); return i < 0 ? a.slice(-1) : a.slice(Math.max(0, i - 1)); };
      const bare = ({ keys, ...p }) => p;
      return { ...lt.where(), ev: L.ev.filter((e) => e.at >= t - 5 || e.at + e.late >= t), msgs: f(L.msg), inert: f(L.inert), guard: f(L.guard), pic: f(L.pic), vis: f(L.vis), still: L.still.filter((x) => x[1] >= t), cards: f(L.card), hashes: L.hash.filter((x) => x[1] >= t), scene: sceneNow, plans: L.plans.filter((p) => (p.ran || p.asked) >= t - 100).map(bare), errs: L.errs.slice(-5) };
    },
  });
  if (d.documentElement) look();
})();
