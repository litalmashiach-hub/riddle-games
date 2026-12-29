/* TEST ONLY. First script of the game's page. It asks this test's own server what to look at, and writes down what the page gets:
 * touches with what lay under them, sizes, loads. It presses nothing. No debugger is linked to Safari, as on a phone. */
(function () {
  if (window.__qa) return;
  window.__name = function (f) { return f; };
  // At most __FPS__ pictures a second: a hosted Mac has no graphics chip. The game's code is not changed.
  var fps = __FPS__, T0 = Date.now();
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
  addEventListener('unhandledrejection', function (e) { note('unhandled ' + (e.reason && e.reason.stack || e.reason)); });
  // What an element is, in words: its button, or its place in level 12's panel or ledger.
  Q.name = function (el) {
    if (!el || !el.tagName) return 'page';
    if (el.tagName === 'CANVAS') return 'scene';
    if (el.id === '__calib') return 'test sheet';
    var b = el.closest('button'), p = el.closest('.tc-controls') ? "level 12's panel" : el.closest('.tc-ledger') ? 'ledger' : '';
    return (p ? p + ', ' : '') + (b ? 'button "' + (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 30) + '"' : el.tagName.toLowerCase() + ' "' + (el.textContent || '').trim().slice(0, 30) + '"');
  };
  ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'click', 'webglcontextlost'].forEach(function (type) {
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
