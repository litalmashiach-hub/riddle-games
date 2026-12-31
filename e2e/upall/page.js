/* TEST ONLY. First script of the game's page. It asks this test's own server what to look at, and writes down what the page gets:
 * touches with what lay under them, sizes, loads. It presses nothing. No debugger is linked to Safari, as on a phone. */
(function () {
  if (window.__qa) return;
  window.__name = function (f) { return f; };
  // At most __FPS__ pictures a second: a hosted Mac has no graphics chip. The game's code is not changed.
  var fps = /[?&]nofps/.test(location.search) ? 0 : __FPS__, T0 = Date.now();
  if (fps > 0) {
    var raf = requestAnimationFrame.bind(window), caf = cancelAnimationFrame.bind(window), gap = 1000 / fps, nextAt = 0, pending = new Map(), ids = 0;
    window.requestAnimationFrame = function (cb) {
      var id = ++ids, now = performance.now(); nextAt = Math.max(now, nextAt); var wait = nextAt - now;
      pending.set(id, setTimeout(function () { pending.set(id, -raf(function (ts) { pending.delete(id); cb(ts); })); }, wait));
      setTimeout(function () { if (performance.now() >= nextAt) nextAt = performance.now() + gap; }, wait + 1);
      return id;
    };
    window.cancelAnimationFrame = function (id) { var h = pending.get(id); if (h === undefined) return; pending.delete(id); if (h < 0) caf(-h); else clearTimeout(h); };
  }
  var Q = (window.__qa = { id: Math.random().toString(36).slice(2, 9), errors: [], ev: [], sizes: [], fps: fps });
  var note = function (s) { if (Q.errors.length < 60) Q.errors.push(String(s).slice(0, 300)); };
  addEventListener('error', function (e) { note(e.message || 'failed to load ' + (e.target && (e.target.src || e.target.href))); }, true);
  // XirwB: what the game or React writes as an error, such as the reason why a level's scene wasn't made.
  var said = console.error; console.error = function () { note('console: ' + Array.prototype.map.call(arguments, function (a) { return a && a.message ? a.message : String(a); }).join(' | ')); return said.apply(console, arguments); };
  addEventListener('unhandledrejection', function (e) { note('unhandled ' + (e.reason && e.reason.stack || e.reason)); });
  // What an element is, in words. A name label of levels 5, 9 and 11 is a button of its own that hands a touch to the right figure.
  Q.pad = function (e) { return !!e && e.tagName === 'SPAN' && e.getAttribute('aria-hidden') !== null && !e.textContent && !!e.closest('button[aria-pressed]'); };
  Q.label = function (el) { var b = el && el.closest && el.closest('button[aria-pressed]'); return b && Array.prototype.some.call(b.children, Q.pad) ? b.getAttribute('aria-label') : null; };
  Q.name = function (el) {
    if (!el || !el.tagName) return 'page';
    if (el.tagName === 'CANVAS') return 'scene';
    if (el.id === '__calib') return 'test sheet';
    var l = Q.label(el); if (l) return 'name label "' + l + '"';
    var b = el.closest('button');
    if (b) return 'button "' + (b.getAttribute('aria-label') || b.textContent).replace(/\s+/g, ' ').trim().slice(0, 50) + '"';
    var c = el.closest('[class]'), k = c && typeof c.className === 'string' ? '.' + c.className.split(' ')[0] : '';
    return 'panel ' + el.tagName.toLowerCase() + k + ' "' + (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) + '"';
  };
  var norm = function (s) { return (s || '').replace(/\s+/g, ' ').trim(); };
  var fits = function (t, s, exact) { return typeof t === 'string' ? (exact ? norm(s) === norm(t) : norm(s).toLowerCase().indexOf(norm(t).toLowerCase()) >= 0) : new RegExp(t.re, t.flags).test(norm(s)); };
  Q.shown = function (e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert]'); };
  /** The first shown element that a player's search means (pagelike.ts). */
  Q.find = function (q) {
    var all = q.css ? document.querySelectorAll(q.css) : q.role === 'button' ? document.querySelectorAll('button,[role=button]') : q.role === 'heading' ? document.querySelectorAll('h1,h2,h3') : document.querySelectorAll('body *');
    return Array.prototype.find.call(all, function (e) {
      if (q.name && !fits(q.name, e.getAttribute('aria-label') || e.textContent, q.exact)) return false;
      if (q.text && (!fits(q.text, e.textContent) || Array.prototype.some.call(e.children, function (c) { return fits(q.text, c.textContent); }))) return false;
      return (q.has || []).every(function (t) { return fits(t, e.textContent); }) && Q.shown(e);
    }) || null;
  };
  /** What a finger meets around a point of the scene: which piece the game would pick there, and what of the page lies over it. */
  Q.survey = function (a) {
    var T = window.__taps, canvas = Array.prototype.find.call(document.querySelectorAll('canvas'), Q.shown), R = 30, step = 3;
    var over = function (x, y) { return document.elementsFromPoint(x, y).find(function (e) { return !Q.pad(e); }) || null; };
    var inside = a.x >= 1 && a.y >= 1 && a.x <= innerWidth - 1 && a.y <= innerHeight - 1;
    var hit = T.firstHit(a.x, a.y), id = a.uuid || (hit && hit.uuid), top = inside ? over(a.x, a.y) : null, pts = [], own = 0, seen = 0, toPage = R, toOther = R;
    for (var dy = -R; dy <= R; dy += step) for (var dx = -R; dx <= R; dx += step) {
      var x = a.x + dx, y = a.y + dy, d = Math.hypot(dx, dy), out = x < 1 || y < 1 || x > innerWidth - 1 || y > innerHeight - 1, t = out ? null : over(x, y), bare = t === canvas;
      if (!bare) toPage = Math.min(toPage, d);
      var h = T.firstHit(x, y), mine = !!h && !!id && h.uuid === id;
      if (mine) { own++; if (bare) seen++; } else toOther = Math.min(toOther, d);
      pts.push({ x: x, y: y, ok: mine && !out && document.elementFromPoint(x, y) === canvas });
    }
    // A piece whose touches all go to a part of it that listens for itself (level 4's pillars): that part is what counts.
    if (!own && a.uuid && hit && hit.uuid !== a.uuid) { var again = Q.survey({ x: a.x, y: a.y, uuid: hit.uuid }); again.nested = true; return again; }
    var no = pts.filter(function (p) { return !p.ok; }), ok = pts.filter(function (p) { return p.ok; });
    ok.forEach(function (p) { p.d = Math.min.apply(null, [R].concat(no.map(function (q) { return Math.hypot(p.x - q.x, p.y - q.y); }))); });
    ok.sort(function (p, q) { return q.d - p.d; });
    var free = [];
    [9, 6, 3].forEach(function (apart) { ok.forEach(function (p) { if (free.length < 6 && free.concat([{ x: a.x, y: a.y }]).every(function (q) { return Math.hypot(p.x - q.x, p.y - q.y) > apart; })) free.push({ x: p.x, y: p.y }); }); });
    return { inside: inside, top: inside ? Q.name(top) : 'outside the page', label: top && Q.label(top), isButton: !!(top && top.closest('button')), hit: hit, hitsIt: !!hit && hit.uuid === id, part: own ? Math.round((100 * seen) / own) : 0, size: own * step * step, toPage: Math.round(toPage * 10) / 10, toOther: Math.round(toOther * 10) / 10, free: free };
  };
  /** The same for a button of the page. */
  Q.surveyButton = function (a) {
    var el = Q.find(a); if (!el) return null;
    var r = el.getBoundingClientRect(), mid = { x: r.x + r.width / 2, y: r.y + r.height / 2 }, pts = [];
    for (var y = r.y + 2; y < r.bottom - 1; y += 4) for (var x = r.x + 2; x < r.right - 1; x += 4) { var t = document.elementFromPoint(x, y); pts.push({ x: x, y: y, ok: !!t && el.contains(t) }); }
    var no = pts.filter(function (p) { return !p.ok; }), ok = pts.filter(function (p) { return p.ok; });
    ok.forEach(function (p) { p.d = Math.min.apply(null, [p.x - r.x, r.right - p.x, p.y - r.y, r.bottom - p.y].concat(no.map(function (q) { return Math.hypot(p.x - q.x, p.y - q.y); }))); });
    ok.sort(function (p, q) { return q.d - p.d; });
    var free = []; ok.forEach(function (p) { if (free.length < 6 && free.concat([mid]).every(function (q) { return Math.hypot(p.x - q.x, p.y - q.y) > 6; })) free.push({ x: p.x, y: p.y }); });
    var m = document.elementFromPoint(mid.x, mid.y);
    return { mid: mid, name: Q.name(el), top: Q.name(m), own: !!m && el.contains(m), off: !!el.disabled, part: pts.length ? Math.round((100 * ok.length) / pts.length) : 0, box: [r.x, r.y, r.width, r.height].map(Math.round), free: free };
  };
  ['touchstart', 'touchend', 'touchcancel', 'pointerover', 'pointerdown', 'pointerup', 'pointercancel', 'mouseover', 'mousemove', 'mousedown', 'mouseup', 'click', 'webglcontextlost'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      var p = (e.changedTouches && e.changedTouches[0]) || e;
      Q.ev.push({ type: type, t: Date.now() - T0, x: Math.round((p.clientX || 0) * 10) / 10, y: Math.round((p.clientY || 0) * 10) / 10, on: Q.name(e.target) });
      if (Q.ev.length > 400) Q.ev.splice(0, 200);
    }, true);
  });
  // Every size that the page takes, from the first moment on.
  var vv = window.visualViewport;
  Q.size = function () { return innerWidth + 'x' + innerHeight + (vv && (Math.round(vv.height) !== innerHeight || vv.scale !== 1) ? ' (seen ' + Math.round(vv.width) + 'x' + Math.round(vv.height) + ' at ' + vv.scale + ')' : ''); };
  var look = function () { var s = Q.size(), l = Q.sizes[Q.sizes.length - 1]; if (!l || l[1] !== s) Q.sizes.push([Date.now() - T0, s]); };
  setInterval(look, 100); addEventListener('resize', look);
  /** Safari's own answers: the page's height with its bars showing (svh), with them shrunk (lvh), and now (dvh). */
  Q.units = function () { var o = {}; ['svh', 'lvh', 'dvh', 'vh'].forEach(function (u) { var d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;width:1px;height:100' + u; document.body.appendChild(d); o[u] = Math.round(d.getBoundingClientRect().height * 10) / 10; d.remove(); }); o.inner = innerWidth + 'x' + innerHeight; o.outer = outerWidth + 'x' + outerHeight; o.screen = screen.width + 'x' + screen.height; o.dpr = devicePixelRatio; return o; };
  function post(path, o, ms) { var a = new AbortController(), t = setTimeout(function () { a.abort(); }, ms || 30000); return fetch(path, { method: 'POST', body: typeof o === 'string' ? o : JSON.stringify(o), signal: a.signal }).finally(function () { clearTimeout(t); }); }
  var pause = function (ms) { return new Promise(function (d) { setTimeout(d, ms); }); };
  async function loop() {
    for (; ;) {
      try {
        var c = await (await post('/qa/next', Q.id, 15000)).json();
        if (c && c.n) {
          var r = { type: 'did', id: Q.id, n: c.n };
          try { r.v = await (0, eval)('(' + c.src + ')')(c.arg === null ? undefined : c.arg); if (r.v === undefined) r.v = null; r.ok = true; } catch (e) { r.ok = false; r.e = String(e && e.stack || e).slice(0, 900); }
          for (var i = 0; i < 5; i++) try { await post('/qa/say', r); break; } catch (e) { await pause(300); }
        }
      } catch (e) { await pause(300); }
    }
  }
  function born() { return { type: 'born', id: Q.id, href: location.href, how: (performance.getEntriesByType('navigation')[0] || {}).type, w: innerWidth, h: innerHeight, ua: navigator.userAgent, secure: isSecureContext }; }
  (async function () { for (var i = 0; i < 20; i++) try { await post('/qa/say', born()); break; } catch (e) { await pause(300); } loop(); })();
})();
