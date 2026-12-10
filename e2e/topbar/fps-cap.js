/* TEST ONLY (branch test/ipad-topbar-largest-9uKun): off unless localStorage 'app-test:fps' is set. Hands the page at
   most N frames a second, as the 7 December iPad runs did (e2e/app/page-hooks.ts there): a hosted Mac has no graphics
   chip, and uncapped drawing swamps the simulator. The game's code is not changed. */
(function () {
  var w = window;
  try {
    var fps = Number(localStorage.getItem('app-test:fps') || 0);
    if (fps > 0) {
      var raf = w.requestAnimationFrame.bind(w);
      var caf = w.cancelAnimationFrame.bind(w);
      var gap = 1000 / fps;
      var nextAt = 0;
      var pending = new Map();
      var ids = 0;
      w.requestAnimationFrame = function (cb) {
        var id = ++ids;
        var now = performance.now();
        nextAt = Math.max(now, nextAt);
        var wait = nextAt - now;
        var t = setTimeout(function () {
          pending.set(id, -raf(function (ts) { pending.delete(id); cb(ts); }));
        }, wait);
        pending.set(id, t);
        setTimeout(function () { if (performance.now() >= nextAt) nextAt = performance.now() + gap; }, wait + 1);
        return id;
      };
      w.cancelAnimationFrame = function (id) {
        var h = pending.get(id);
        if (h === undefined) return;
        pending.delete(id);
        if (h < 0) caf(-h); else clearTimeout(h);
      };
      w.__appFpsCap = fps;
    }
  } catch (e) { /* no storage */ }
})();
