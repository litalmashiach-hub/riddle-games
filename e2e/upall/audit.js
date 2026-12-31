/* TEST ONLY. What the browser really gives every shown element that paints something: fills, inks, edges. For comparing one browser with another. */
() => {
  const out = [], seen = window.__qa.shown;
  const alpha = (c) => { const m = /rgba?\(([^)]*)\)/.exec(c); if (c === 'transparent') return 0; if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? +p[3] : 1; } const s = /\/ ([\d.]+)\)/.exec(c); return s ? +s[1] : 1; };
  const kind = (b) => (b === 'none' ? '' : b.replace(/\(.*$/s, ''));
  const path = (e) => { const p = []; for (; e && e !== document.body; e = e.parentElement) p.unshift(e.tagName.toLowerCase() + Array.prototype.indexOf.call(e.parentElement.children, e)); return p.join('/'); };
  for (const e of document.querySelectorAll('body *')) {
    if (!(e instanceof HTMLElement) || !seen(e) || e.tagName === 'SCRIPT') continue;
    for (const pseudo of ['', '::before', '::after']) {
      const c = getComputedStyle(e, pseudo || null);
      if (pseudo && (c.content === 'none' || c.content === 'normal')) continue;
      const own = !pseudo && Array.prototype.some.call(e.childNodes, (n) => n.nodeType === 3 && n.textContent.trim());
      const r = { path: path(e) + pseudo, text: own ? e.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) : '', cls: (typeof e.className === 'string' ? e.className : '').slice(0, 160), image: kind(c.backgroundImage), fill: alpha(c.backgroundColor), ink: own ? alpha(c.color) : null, edge: parseFloat(c.borderTopWidth) ? alpha(c.borderTopColor) : 0, shadow: c.boxShadow !== 'none' && c.boxShadow !== '', tshadow: c.textShadow !== 'none', mask: (c.webkitMaskImage || c.maskImage || 'none') !== 'none', blur: (c.webkitBackdropFilter || c.backdropFilter || 'none') !== 'none', filter: c.filter !== 'none', opacity: +c.opacity };
      if (/\bbg-(gradient|linear)-to-/.test(e.className) && !pseudo) { const b = e.getBoundingClientRect(); r.full = c.backgroundImage; r.color = c.color; r.box = [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 10) / 10); }
      if (r.image || r.fill || r.text || r.edge || r.shadow || r.mask) out.push(r);
    }
  }
  return out;
}
