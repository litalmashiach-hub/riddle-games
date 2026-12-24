/* TEST ONLY (8E69T). Put first into the head of the game's page and of the blank page. It asks this test's own server
 * what to do, counts the sounds that the page starts, and holds the drawing at a few frames a second (a hosted Mac has
 * no graphics chip). It presses nothing by itself. No link to a debugger is needed, as on a player's phone. */
(function () {
  if (window.__qa) return;
  var Q = (window.__qa = { id: Math.random().toString(36).slice(2, 9), starts: 0, ctx: null, touches: [], errors: [], leaving: false });
  addEventListener('error', function (e) { Q.errors.push(String(e.message).slice(0, 200)); });
  addEventListener('unhandledrejection', function (e) { Q.errors.push('unhandled ' + String(e.reason).slice(0, 200)); });
  var FPS = __FPS__;
  if (FPS > 0 && !/blank/.test(location.pathname)) {
    var raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window), gap = 1000 / FPS, nextAt = 0, ids = 0, pending = new Map();
    window.requestAnimationFrame = function (cb) {
      var id = ++ids, now = performance.now();
      nextAt = Math.max(now, nextAt);
      var wait = nextAt - now;
      pending.set(id, setTimeout(function () { pending.set(id, -raf(function (ts) { pending.delete(id); cb(ts); })); }, wait));
      setTimeout(function () { if (performance.now() >= nextAt) nextAt = performance.now() + gap; }, wait + 1);
      return id;
    };
    window.cancelAnimationFrame = function (id) { var h = pending.get(id); if (h === undefined) return; pending.delete(id); if (h < 0) caf(-h); else clearTimeout(h); };
  }
  // Counts what the page starts on its sound engine; holds the engine only weakly, and no sound at all.
  [window.AudioScheduledSourceNode, window.AudioBufferSourceNode].forEach(function (C) {
    var p = C && C.prototype;
    if (!p || !Object.prototype.hasOwnProperty.call(p, 'start')) return;
    var real = p.start;
    p.start = function () { Q.starts++; if (!Q.ctx || !Q.ctx.deref()) Q.ctx = new WeakRef(this.context); return real.apply(this, arguments); };
  });
  Q.sound = function () { var c = Q.ctx && Q.ctx.deref(); return { starts: Q.starts, state: c ? c.state : 'none', clock: c ? Math.round(c.currentTime * 100) / 100 : null, music: !!(window.__music && window.__music.playing) }; };
  addEventListener('touchstart', function (e) { var t = e.changedTouches[0]; Q.touches.push({ x: Math.round(t.clientX), y: Math.round(t.clientY) }); }, { capture: true, passive: true });
  if (!('ontouchstart' in window)) addEventListener('pointerdown', function (e) { Q.touches.push({ x: Math.round(e.clientX), y: Math.round(e.clientY) }); }, true);
  addEventListener('pagehide', function (e) { try { var o = JSON.stringify({ id: Q.id, kept: e.persisted, sound: Q.sound() }); localStorage.setItem('qa:left', o); localStorage.setItem('qa:left:' + Q.id, o); } catch (x) { } });
  addEventListener('pageshow', function (e) { if (e.persisted) { Q.leaving = false; say({ type: 'back', id: Q.id, tab: tab, href: location.href }); setTimeout(loop, 300); } });
  function say(o) { return fetch('/qa/say', { method: 'POST', body: JSON.stringify(o) }).catch(function () { }); }
  Q.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  Q.until = async function (f, ms) { var t = Date.now(); for (; ;) { var v = null; try { v = f(); } catch (e) { } if (v) return Date.now() - t; if (Date.now() - t > ms) return null; await Q.sleep(100); } };
  async function loop() {
    if (Q.leaving) return;
    try {
      var c = await (await fetch('/qa/next', { method: 'POST', body: Q.id })).json();
      if (c && c.n) {
        var r = { type: 'did', id: Q.id, n: c.n };
        try { r.v = await (0, eval)('(' + c.src + ')')(c.arg); r.ok = true; } catch (e) { r.ok = false; r.e = String(e && e.stack || e).slice(0, 600); }
        await say(r);
        if (c.go) { Q.leaving = true; location.href = c.go; return; }
      }
    } catch (e) { }
    setTimeout(loop, 200);
  }
  var tab = 'none';
  try { tab = sessionStorage.getItem('qa:tab') || Q.id; sessionStorage.setItem('qa:tab', tab); } catch (e) { }
  function born() { var left = null; try { left = JSON.parse(localStorage.getItem('qa:left')); localStorage.removeItem('qa:left'); } catch (e) { }
    // Every page of this website that was left since the last time, the ones before another website's page too.
    var all = []; try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('qa:left:') === 0) { all.push(JSON.parse(localStorage.getItem(k))); localStorage.removeItem(k); } }); } catch (e) { } say({ type: 'born', id: Q.id, tab: tab, href: location.href, left: left, all: all, w: innerWidth, h: innerHeight, how: (performance.getEntriesByType('navigation')[0] || {}).type, ua: navigator.userAgent }).then(function () { setTimeout(loop, 50); }); }
  if (document.readyState === 'complete') born(); else addEventListener('load', function () { setTimeout(born, 50); });
})();
