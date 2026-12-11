// TEST ONLY, never for merging. Put first in <head> of the built page of BOTH versions, unchanged.
// Prints, through the page's console (which the app passes on to its own output), when:
//   html    this script runs (the page has started);
//   content the game has put its first screen into #root (anything but the page's own loading mark, #boot);
//   tap     level 1's card on the map is on top where it would be touched, two frames are drawn and the page is
//           free for a tap (label = the card's name). Both versions open on the map.
//   cover   the app's own launch cover is told the page is drawn (its 450 ms wait ends; the cover then fades 0.3 s and
//           lets taps through). Found by its setTimeout(…, 450) coming from outside the game's own files.
//   resume  the page is shown again after the app came back from the background.
// Each line: STARTPROBE <what> <Date.now()> <performance.now()> [detail]
(() => {
  const say = (m, extra) => console.log('STARTPROBE ' + m + ' ' + Date.now() + ' ' + Math.round(performance.now()) + (extra ? ' ' + extra : ''));
  say('html');
  const realSetTimeout = window.setTimeout;
  let coverSeen = false;
  window.setTimeout = function (fn, delay, ...rest) {
    if (!coverSeen && delay === 450 && typeof fn === 'function') {
      const stack = String(new Error().stack || '').split('\n').slice(1).join(' ');
      if (!/assets\//.test(stack)) {
        coverSeen = true;
        const inner = fn;
        fn = function (...a) { say('cover'); return inner.apply(this, a); };
      }
    }
    return realSetTimeout.call(window, fn, delay, ...rest);
  };
  let contentSeen = false;
  const hit = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const top = document.elementFromPoint(x, y);
    return !!top && (top === el || el.contains(top));
  };
  const check = () => {
    if (!contentSeen && document.querySelector('#root > :not(#boot)')) { contentSeen = true; say('content'); }
    const ready = contentSeen && [...document.querySelectorAll('#root button[aria-label^="Level 1:"]')]
      .find((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && hit(b));
    if (!ready) return realSetTimeout(check, 5);
    const label = (ready.getAttribute('aria-label') || ready.textContent || '').trim().replace(/\s+/g, '_').slice(0, 40);
    requestAnimationFrame(() => requestAnimationFrame(() => realSetTimeout(() => say('tap', label), 0)));
  };
  check();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    requestAnimationFrame(() => requestAnimationFrame(() => realSetTimeout(() => say('resume'), 0)));
  });
})();
