/** TEST ONLY (PBzn1). What the nineteen saved repairs change, as the page itself shows it: words drawn over the scene, the "turn your phone" tip, the game's name on the map, the Rules button. Nothing here presses anything. */

/** From the page's first moment on: notes each of these words while it shows, how much of it lies under the top bar and how much is off the page; and what the tip covers. */
export const WATCH_GAME = `function () {
  var W = (window.__words = {}), C = (window.__tipCover = []), MINE = /^(WHOA!|BZZZT!|We quit!|Hehe!.*|The balloon is.*|Pour into.*|Uh-oh!|HMPH!|Oops!)$/;
  var box = function (e) { var r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  var meet = function (a, b) { return Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t)); };
  var ink = function (e) { var o = 1; for (var p = e; p; p = p.parentElement) { var c = getComputedStyle(p); if (c.visibility === 'hidden' || c.display === 'none') return 0; o *= +c.opacity; } return o; };
  var say = function (b) { return [b.l, b.t, b.w, b.h].map(Math.round).join(','); };
  var bars = function () { return Array.prototype.filter.call(document.querySelectorAll('[data-top-bar] button, [data-top-bar] [data-hud-panel], [data-top-bar] [role=switch]'), function (e) { return ink(e) > 0.5; }); };
  var name = function (e) { return (e.getAttribute('aria-label') || e.textContent || e.tagName).replace(/\\s+/g, ' ').trim().slice(0, 40); };
  var words = function () {
    if (!/#\\/(level|endless)/.test(location.hash)) return;
    var t = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n;
    while ((n = t.nextNode())) {
      var s = (n.nodeValue || '').trim(); if (!MINE.test(s)) continue;
      var e = n.parentElement, o = ink(e); if (o < 0.4) continue;
      var b = box(e); if (b.w < 4 || b.h < 4) continue;
      var key = s + ' @' + innerWidth + 'x' + innerHeight, r = (W[key] = W[key] || { seen: 0, underBar: 0, offPage: 0, worst: null }), area = b.w * b.h, u = 0, who = [];
      bars().forEach(function (q) { var m = meet(b, box(q)); if (m > 1) { u += m; who.push(name(q)); } });
      var off = 1 - meet(b, { l: 0, t: 0, r: innerWidth, b: innerHeight }) / area; u = u / area; r.seen++;
      if (u > r.underBar + 0.001 || off > r.offPage + 0.001 || !r.worst) r.worst = { box: say(b), under: who, opacity: +o.toFixed(2), underBar: +u.toFixed(2), offPage: +off.toFixed(2) };
      r.underBar = Math.max(r.underBar, +u.toFixed(3)); r.offPage = Math.max(r.offPage, +off.toFixed(3)); r.last = say(b);
    }
  };
  var tipOn = 0, marks = [];
  var tip = function () {
    var e = document.querySelector('[data-tip-drop] [data-hud-panel]'), on = !!e && /Turn your phone/.test(e.textContent) && ink(e) > 0.9;
    if (!on) { tipOn = 0; return; }
    if (!tipOn) { tipOn = performance.now(); marks = [300, 2000]; }
    if (!marks.length || performance.now() - tipOn < marks[0]) return;
    var b = box(e), over = [], canvas = Array.prototype.find.call(document.querySelectorAll('canvas'), function (c) { return c.getBoundingClientRect().width > 9; }), scene = canvas && canvas.parentElement && canvas.parentElement.parentElement;
    if (scene) Array.prototype.forEach.call(scene.querySelectorAll('button, [data-hint-avoid], [data-hud-panel]'), function (q) { if (ink(q) > 0.5) { var m = meet(b, box(q)); if (m > 4) over.push([name(q), Math.round(m)]); } });
    if (window.__taps && window.__taps.ready()) window.__taps.targets().forEach(function (q) { if (q.visible && q.drawn) { var m = meet(b, { l: q.drawn.x0, t: q.drawn.y0, r: q.drawn.x1, b: q.drawn.y1 }); if (m > 4) over.push(['a piece', Math.round(m)]); } });
    var st = getComputedStyle(e);
    C.push({ after: marks.shift(), box: say(b), page: innerWidth + 'x' + innerHeight, offPage: b.l < 0 || b.t < 0 || b.r > innerWidth || b.b > innerHeight, glass: st.backgroundColor + ' ' + st.backgroundImage.slice(0, 80), over: over });
  };
  setInterval(function () { try { words(); tip(); } catch (e) { (window.__watchErr = window.__watchErr || []).length < 5 && window.__watchErr.push(String(e)); } }, 100);
}`;

/** The game's name on the map: where it stands, whether it is whole, what lies over it, and whether it has its gold. */
export const TITLE = `() => {
  const h = Array.prototype.find.call(document.querySelectorAll('h1'), window.__qa.shown); if (!h) return null;
  const s = h.querySelector('span') || h, r = s.getBoundingClientRect(), c = getComputedStyle(s), over = [];
  document.querySelectorAll('button,[role=img],[role=switch]').forEach((e) => { if (!window.__qa.shown(e)) return; const q = e.getBoundingClientRect(), m = Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)) * Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top)); if (m > 1) over.push([(e.getAttribute('aria-label') || e.textContent).slice(0, 40), Math.round(m)]); });
  return { words: h.textContent, page: innerWidth + 'x' + innerHeight, box: [r.x, r.y, r.width, r.height].map(Math.round), onPage: r.left >= 0 && r.right <= innerWidth && r.top >= 0, size: c.fontSize, painted: /gradient/.test(c.backgroundImage), over };
}`;

/** Every button that shows now: whole on the page or not, and its fill. */
export const BUTTONS = `() => Array.from(document.querySelectorAll('button,[role=switch]')).filter((b) => window.__qa.shown(b) && !b.closest('[data-testid=moves-list],.sr-only') && !b.hasAttribute('aria-pressed') | b.getAttribute('aria-label') === 'Sound').slice(0, 24).map((b) => { const r = b.getBoundingClientRect(), c = getComputedStyle(b); return { name: (b.getAttribute('aria-label') || b.textContent).replace(/\\s+/g, ' ').trim().slice(0, 40), box: [r.x, r.y, r.width, r.height].map(Math.round), cut: Math.round(Math.max(0, -r.left, -r.top, r.right - innerWidth, r.bottom - innerHeight)), gold: /gradient/.test(c.backgroundImage), ink: c.color, font: c.fontSize }; })`;
export const SAW = `() => ({ words: window.__words, tipCover: window.__tipCover, err: window.__watchErr })`;
