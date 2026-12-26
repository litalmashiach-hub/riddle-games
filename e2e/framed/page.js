/* TEST ONLY. First script of the outer page and of the framed game. It asks this test's own server what to look at, and writes
 * down what the page gets: touches, scrolls, zoom, sound, loads. It presses nothing. No debugger is linked to Safari, as on a phone. */
(function () {
  if (window.__qa) return;
  window.__name = function (f) { return f; };
  var WHERE = '__WHERE__', T0 = Date.now();
  var Q = (window.__qa = { id: Math.random().toString(36).slice(2, 9), where: WHERE, errors: [], ev: [], moved: null });
  var note = function (s) { if (Q.errors.length < 60) Q.errors.push(String(s).slice(0, 300)); };
  addEventListener('error', function (e) { note(e.message || 'failed to load ' + (e.target && (e.target.src || e.target.href))); }, true);
  addEventListener('unhandledrejection', function (e) { note('unhandled ' + (e.reason && e.reason.stack || e.reason)); });
  document.addEventListener('securitypolicyviolation', function (e) { note('policy ' + e.violatedDirective + ' ' + e.blockedURI); });
  ['touchstart', 'touchend', 'touchcancel', 'pointercancel', 'click', 'dblclick', 'gesturestart', 'gestureend', 'scroll', 'resize', 'pagehide', 'pageshow', 'visibilitychange', 'webglcontextlost', 'webglcontextrestored'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      var p = (e.changedTouches && e.changedTouches[0]) || e, el = e.target;
      Q.ev.push([type, Date.now(), Math.round(p.clientX === undefined ? -1 : p.clientX), Math.round(p.clientY === undefined ? -1 : p.clientY), el && el.tagName || 'page', e.persisted === undefined ? document.visibilityState : 'kept ' + e.persisted]);
      if (Q.ev.length > 600) Q.ev.splice(0, 200);
    }, true);
  });
  // How far this page moved or grew since it was last asked: the worst of samples taken all the time.
  var vv = window.visualViewport;
  Q.look = function () { var f = document.querySelector('iframe'), r = f && f.getBoundingClientRect(); return { scale: vv ? Math.round(vv.scale * 1000) / 1000 : null, left: vv ? Math.round(vv.offsetLeft) : 0, top: vv ? Math.round(vv.offsetTop) : 0, sx: Math.round(scrollX), sy: Math.round(scrollY), rx: Math.round(document.documentElement.getBoundingClientRect().left), ry: Math.round(document.documentElement.getBoundingClientRect().top), w: innerWidth, h: innerHeight, frame: r && [r.left, r.top, r.width, r.height].map(Math.round) }; };
  var seen = {};
  setInterval(function () { var s = JSON.stringify(Q.look()); seen[s] = (seen[s] || 0) + 1; }, 60);
  Q.states = function () { var o = seen; seen = {}; return o; };
  if (WHERE === 'frame') {
    // The sound engine, and the highest level that reaches the speakers' end of it.
    var E = (Q.ear = { list: [], peak: 0, starts: 0, states: [] });
    var C = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (d) {
      if (d === this.context.destination) {
        var c = this.context, x = E.list.find(function (l) { return l.c === c; });
        if (!x) { x = { c: c, a: new AnalyserNode(c, { fftSize: 8192 }) }; E.list.push(x); E.states.push([c.state, Date.now() - T0]); c.addEventListener('statechange', function () { E.states.push([c.state, Date.now() - T0]); }); }
        if (this !== x.a) C.call(this, x.a);
      }
      return C.apply(this, arguments);
    };
    [window.AudioScheduledSourceNode, window.AudioBufferSourceNode, window.OscillatorNode].forEach(function (K) { var p = K && K.prototype; if (!p || !Object.prototype.hasOwnProperty.call(p, 'start')) return; var real = p.start; p.start = function () { E.starts++; return real.apply(this, arguments); }; });
    var buf = new Float32Array(8192);
    setInterval(function () { E.list.forEach(function (l) { l.a.getFloatTimeDomainData(buf); for (var i = 0; i < buf.length; i += 4) { var v = Math.abs(buf[i]); if (v > E.peak) E.peak = v; } }); }, 180);
    Q.sound = function () { var p = E.peak; E.peak = 0; return { engines: E.list.length, now: E.list.map(function (l) { return l.c.state + ' ' + Math.round(l.c.currentTime * 10) / 10; }), changes: E.states.slice(-8), starts: E.starts, peak: Math.round(p * 1000) / 1000 }; };
  }
  function post(path, o, ms) { var a = new AbortController(), t = setTimeout(function () { a.abort(); }, ms || 30000); return fetch(path, { method: 'POST', body: typeof o === 'string' ? o : JSON.stringify(o), signal: a.signal }).finally(function () { clearTimeout(t); }); }
  async function loop() {
    for (; ;) {
      try {
        var c = await (await post('/qa/next', WHERE + ' ' + Q.id, 15000)).json();
        if (c && c.n) {
          var r = { type: 'did', id: Q.id, n: c.n };
          try { r.v = await (0, eval)('(' + c.src + ')')(c.arg === null ? undefined : c.arg); if (r.v === undefined) r.v = null; r.ok = true; } catch (e) { r.ok = false; r.e = String(e && e.stack || e).slice(0, 900); }
          for (var i = 0; i < 5; i++) try { await post('/qa/say', r); break; } catch (e) { await new Promise(function (d) { setTimeout(d, 300); }); }
        }
      } catch (e) { await new Promise(function (d) { setTimeout(d, 300); }); }
    }
  }
  function born(type) { return { type: type, where: WHERE, id: Q.id, href: location.href, how: (performance.getEntriesByType('navigation')[0] || {}).type, w: innerWidth, h: innerHeight, ua: navigator.userAgent, secure: isSecureContext }; }
  addEventListener('pageshow', function (e) { if (e.persisted) post('/qa/say', born('back')).catch(function () { }); });
  (async function () { for (var i = 0; i < 20; i++) try { await post('/qa/say', born('born')); break; } catch (e) { await new Promise(function (d) { setTimeout(d, 300); }); } loop(); })();
})();
