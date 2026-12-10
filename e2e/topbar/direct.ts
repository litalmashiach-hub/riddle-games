/** TEST ONLY: the direct reading of the pinned panel and the top bar (see probe.ts). */
export const DIRECT = `({ sel, words }) => {
  const w = window;
  if (w.__tb) return true;
  const tb = (w.__tb = { looks: 0, pin: {}, bar: {}, seen: 0 });
  const R = (r) => [Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10];
  const gapOf = (a, b) => Math.max(Math.max(a.left, b.left) - Math.min(a.right, b.right), Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
  tb.timer = setInterval(() => {
    const s = w.__riddle && w.__riddle.getState();
    if (!s || s.status.kind !== 'playing') return;
    const bar = document.querySelector('[data-top-bar]');
    if (!bar || getComputedStyle(bar).visibility === 'hidden') return;
    tb.looks++;
    const items = [...bar.querySelectorAll('[data-hud-panel], button, [role="switch"]')]
      .filter((e) => !(e.textContent || '').includes('Turn your phone'))
      .map((e) => ({ k: (e.getAttribute('aria-label') || e.textContent || '').replace(/\\s+/g, ' ').replace(/\\d+/g, '#').trim().slice(0, 30), r: e.getBoundingClientRect() }))
      .filter((p) => p.r.width >= 4 && p.r.height >= 4);
    const found = [...document.querySelectorAll(sel)].find((e) => !words || new RegExp(words).test(e.textContent || ''));
    const pinned = words ? found && found.parentElement : found;
    const state = s.status.kind + ' ' + s.moves.length;
    if (pinned) {
      const m = pinned.getBoundingClientRect();
      if (m.width >= 4 && m.height >= 4) {
        tb.seen++;
        for (const p of items) {
          const xOverlap = Math.min(p.r.right, m.right) - Math.max(p.r.left, m.left);
          const below = m.top - p.r.bottom; // negative: the panel reaches down over the pinned box
          const gap = gapOf(m, p.r);
          const o = tb.pin[p.k] || (tb.pin[p.k] = { minBelow: 1e9, minGap: 1e9, xOverlap: 0, n: 0, overlapLooks: 0, worst: null });
          o.n++;
          if (xOverlap > 0 && below < o.minBelow) { o.minBelow = Math.round(below * 10) / 10; o.xOverlap = Math.round(xOverlap); o.worst = { state, pin: R(m), panel: R(p.r) }; }
          if (gap < o.minGap) o.minGap = Math.round(gap * 10) / 10;
          if (gap < 0) o.overlapLooks++;
        }
      }
    }
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        const g = gapOf(a.r, b.r);
        const key = a.k + ' ~ ' + b.k;
        const o = tb.bar[key] || (tb.bar[key] = { minGap: 1e9, overlapLooks: 0, n: 0, worst: null });
        o.n++;
        if (g < o.minGap) { o.minGap = Math.round(g * 10) / 10; o.worst = { state, a: R(a.r), b: R(b.r) }; }
        if (g < 0) o.overlapLooks++;
      }
  }, 100);
  return true;
}`;
