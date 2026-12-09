/**
 * TEST ONLY. What the run in the simulator puts into the app's web view, as the first script of
 * dist-app/index.html (see prepare-app-build.ts). It only reads: the 3D scene (READ_SCENE from the
 * real-tap harness), page errors and console errors, requests to other hosts, where touches land, and
 * the page's elements for the run's look-ups. It makes no move and presses nothing.
 */
export const PAGE_HOOKS = () => {
  const w = window as any;
  // TEST ONLY, off unless the run asks for it (--fps N sets this key): hands the page at most N frames a
  // second. A hosted Mac has no graphics chip; the simulator's drawing process then takes in frames
  // faster than it can draw them and holds gigabytes of waiting work. The game's code is not changed.
  try {
    const fps = Number(localStorage.getItem('app-test:fps') || 0);
    if (fps > 0) {
      const raf = w.requestAnimationFrame.bind(w);
      const caf = w.cancelAnimationFrame.bind(w);
      const gap = 1000 / fps;
      let nextAt = 0;
      const pending = new Map<number, number>();
      let ids = 0;
      w.requestAnimationFrame = (cb: FrameRequestCallback) => {
        const id = ++ids;
        const now = performance.now();
        nextAt = Math.max(now, nextAt);
        const wait = nextAt - now;
        const t = setTimeout(() => {
          pending.set(id, -raf((ts: number) => { pending.delete(id); cb(ts); }));
        }, wait);
        pending.set(id, t as unknown as number);
        // Every callback asked for before the next slot runs in that slot; the slot after it is one gap later.
        setTimeout(() => { if (performance.now() >= nextAt) nextAt = performance.now() + gap; }, wait + 1);
        return id;
      };
      w.cancelAnimationFrame = (id: number) => {
        const h = pending.get(id);
        if (h === undefined) return;
        pending.delete(id);
        if (h < 0) caf(-h); else clearTimeout(h);
      };
      w.__appFpsCap = fps;
    }
  } catch { /* no storage */ }
  const faults = { pageErrors: [] as string[], consoleErrors: [] as string[], consoleWarnings: [] as string[], outsideRequests: [] as string[] };
  w.__appFaults = faults;
  const cut = (s: unknown) => String(s).slice(0, 600);
  w.addEventListener('error', (e: ErrorEvent) => faults.pageErrors.push(cut(e.error?.stack || e.message)));
  w.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => faults.pageErrors.push(cut('unhandled rejection: ' + ((e.reason as any)?.stack || e.reason))));
  const text = (args: unknown[]) => cut(args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' '));
  const err = console.error.bind(console);
  console.error = (...a: unknown[]) => { faults.consoleErrors.push(text(a)); err(...a); };
  const warn = console.warn.bind(console);
  console.warn = (...a: unknown[]) => { faults.consoleWarnings.push(text(a)); warn(...a); };
  const outside = (u: string) => {
    try {
      const url = new URL(u, location.href);
      if (url.origin !== location.origin && !/^(data|blob):/.test(url.protocol)) faults.outsideRequests.push(url.href);
    } catch { /* not a URL */ }
  };
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => outside(e.name))).observe({ type: 'resource', buffered: true });
  } catch { /* old engine */ }
  const f = w.fetch?.bind(w);
  if (f) w.fetch = (input: any, init?: any) => { outside(typeof input === 'string' ? input : input?.url); return f(input, init); };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, m: string, u: string | URL, ...rest: any[]) { outside(String(u)); return (open as any).call(this, m, u, ...rest); } as any;

  // Where touches land, as the page sees them: for the run's calibration and its log.
  const touches: { x: number; y: number; t: number; kind: string; on: string }[] = [];
  w.__appTouches = touches;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target as Element | null;
    touches.push({ x: e.clientX, y: e.clientY, t: Date.now(), kind: e.pointerType, on: el ? el.tagName : '' });
    if (touches.length > 400) touches.splice(0, 200);
  }, true);
  // TEST ONLY (level 1 diagnosis): every pointer, touch and click event the page gets, with its target and ids.
  const events: any[] = [];
  w.__appEvents = events;
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointerover', 'click', 'touchstart', 'touchend', 'touchcancel', 'gotpointercapture', 'lostpointercapture']) {
    document.addEventListener(type, (e: any) => {
      const el = e.target as Element | null;
      events.push({ type, t: Date.now(), ts: Math.round(e.timeStamp), on: el ? el.tagName + (el.id ? '#' + el.id : '') : '', x: Math.round(e.clientX ?? e.changedTouches?.[0]?.clientX ?? -1), y: Math.round(e.clientY ?? e.changedTouches?.[0]?.clientY ?? -1), id: e.pointerId, primary: e.isPrimary, ptype: e.pointerType, prevented: e.defaultPrevented });
      if (events.length > 600) events.splice(0, 300);
    }, true);
  }

  // TEST ONLY (QA's look at pull request 201, branch test/qa-late-click-6feFs): every press, lift and click the page
  // gets, in order, with each scene click's own fields and, read after its dispatch, whether the game stopped it.
  // Reads only. On window, capture, before the game's own listeners.
  const lk = { seq: [] as string[], clicks: [] as any[], lifts: {} as Record<number, { ts: number; now: number }> };
  w.__lookClicks = lk;
  const onCanvas = (e: Event) => e.target instanceof HTMLCanvasElement;
  const at = () => Math.round(performance.now());
  window.addEventListener('pointerdown', (e: any) => { lk.seq.push('d' + e.pointerId + (onCanvas(e) ? '' : '(page)') + '@' + at()); }, true);
  window.addEventListener('pointerup', (e: any) => { lk.lifts[e.pointerId] = { ts: e.timeStamp, now: performance.now() }; lk.seq.push('u' + e.pointerId + (onCanvas(e) ? '' : '(page)') + '@' + at()); }, true);
  window.addEventListener('pointercancel', (e: any) => { lk.seq.push('x' + e.pointerId + '@' + at()); }, true);
  // TEST ONLY (branch test/late-click-order-Ro4oD): when `lateMs` is set, the scene's own clicks are taken off the
  // page before the game sees them and handed over that much later, as the same kind of event the system made
  // (iOS before 18.2: a plain mouse event with no number of its touch; later: a pointer event with the touch's
  // number), at the same place. The next touch can then begin before the first touch's click comes.
  (lk as any).lateMs = 0;
  (lk as any).pending = 0;
  window.addEventListener('click', (e: any) => {
    if (e.__lateCopy) return;
    if (!onCanvas(e)) {
      lk.seq.push('c(page,id' + e.pointerId + ',detail' + e.detail + ')@' + at());
      // A system late with one click is late with every one, in turn: the page's buttons' clicks are held too.
      if ((lk as any).lateMs > 0 && e.isTrusted) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const target = e.target as EventTarget;
        const init: any = { bubbles: true, cancelable: true, composed: true, view: window, detail: e.detail, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, button: e.button };
        const pointer = typeof PointerEvent !== 'undefined' && e instanceof PointerEvent;
        (lk as any).pending++;
        setTimeout(() => {
          const again: any = pointer ? new PointerEvent('click', { ...init, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary }) : new MouseEvent('click', init);
          again.__lateCopy = true;
          lk.seq.push('c(page-late,id' + e.pointerId + ')@' + at());
          target.dispatchEvent(again);
          (lk as any).pending--;
        }, (lk as any).lateMs);
      }
      return;
    }
    const lift = lk.lifts[e.pointerId];
    const rec = { id: e.pointerId === undefined ? 'none' : e.pointerId, own: !!lift, ctor: e.constructor ? e.constructor.name : '?', ptype: e.pointerType === undefined ? 'none' : e.pointerType, detail: e.detail, trusted: e.isTrusted, stampedMs: lift ? Math.round(e.timeStamp - lift.ts) : null, cameMs: lift ? Math.round(performance.now() - lift.now) : null, stopped: null as null | boolean, late: 0 };
    lk.clicks.push(rec);
    const lateMs = (lk as any).lateMs;
    if (lateMs > 0 && e.isTrusted) {
      e.stopImmediatePropagation();
      e.preventDefault();
      lk.seq.push('w' + e.pointerId + '@' + at());
      const target = e.target as EventTarget;
      const init: any = { bubbles: true, cancelable: true, composed: true, view: window, detail: e.detail, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, button: e.button };
      const pointer = typeof PointerEvent !== 'undefined' && e instanceof PointerEvent;
      (lk as any).pending++;
      setTimeout(() => {
        const again: any = pointer ? new PointerEvent('click', { ...init, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary }) : new MouseEvent('click', init);
        again.__lateCopy = true;
        rec.late = lateMs;
        rec.cameMs = lift ? Math.round(performance.now() - lift.now) : null;
        lk.seq.push('c' + e.pointerId + '@' + at());
        rec.stopped = !target.dispatchEvent(again);
        (lk as any).pending--;
      }, lateMs);
      return;
    }
    lk.seq.push('c' + e.pointerId + '@' + at());
    setTimeout(() => { rec.stopped = e.defaultPrevented; }, 0);
  }, true);

  // Look-ups for the run's stand-in of Playwright's locators: by role and name, by text, by CSS.
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const nameOf = (el: Element) => {
    const lab = el.getAttribute('aria-label');
    if (lab) return norm(lab);
    const by = el.getAttribute('aria-labelledby');
    if (by) return norm(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '));
    if (el instanceof HTMLInputElement) return norm(el.value);
    return norm(el.textContent);
  };
  const ROLE: Record<string, string> = {
    button: 'button, [role=button], input[type=button], input[type=submit]',
    heading: 'h1, h2, h3, h4, h5, h6, [role=heading]',
    link: 'a[href], [role=link]',
    tab: '[role=tab]',
    switch: '[role=switch]',
    status: '[role=status]',
    dialog: 'dialog, [role=dialog], [role=alertdialog]',
    alertdialog: '[role=alertdialog]',
    __labelled: '[aria-label]',
  };
  type M = { s: string; re: boolean; flags?: string; exact?: boolean };
  const match = (m: M, value: string) => {
    if (m.re) return new RegExp(m.s, m.flags).test(value);
    return m.exact ? value === norm(m.s) : value.toLowerCase().includes(norm(m.s).toLowerCase());
  };
  const find = (spec: { steps: any[] }): Element[] => {
    let els: Element[] = [document.documentElement];
    for (const st of spec.steps) {
      const next: Element[] = [];
      for (const root of els) {
        if (st.kind === 'css') next.push(...Array.from(root.querySelectorAll(st.css)));
        else if (st.kind === 'role') next.push(...Array.from(root.querySelectorAll(ROLE[st.role] ?? `[role=${st.role}]`)).filter((e) => !st.name || match(st.name, nameOf(e))));
        else if (st.kind === 'text') {
          const all = Array.from(root.querySelectorAll('body *')).filter((e) => !/^(SCRIPT|STYLE)$/.test(e.tagName) && match(st.text, norm(e.textContent)));
          next.push(...all.filter((e) => !all.some((o) => o !== e && e.contains(o))));
        } else if (st.kind === 'hasText') {
          if (match(st.text, norm(root.textContent))) next.push(root);
        }
      }
      els = Array.from(new Set(next));
    }
    return els;
  };
  w.__appq = (spec: { steps: any[] }) =>
    find(spec).map((e) => {
      const r = e.getBoundingClientRect();
      return { visible: visible(e), text: e.textContent ?? '', inner: (e as HTMLElement).innerText ?? '', name: nameOf(e), box: { x: r.x, y: r.y, width: r.width, height: r.height }, disabled: (e as HTMLButtonElement).disabled === true };
    });
  /** The element a finger would find for a look-up: the n-th one shown, else the n-th one. */
  w.__appOne = (spec: { steps: any[] }, n: number) => {
    const all = find(spec);
    return all.filter(visible)[n] ?? all[n] ?? null;
  };
  /**
   * TEST ONLY, reads only. Words and controls that crowd each other on the screen as it is now: every
   * visible piece of text (its own words, not a button's) and every visible control, kept only where it is
   * what a finger finds at its middle (so what lies under a card does not count). Pairs whose boxes overlap
   * by at least 2 points each way, and anything that runs past the screen's edge or into the unsafe border.
   */
  w.__appCrowd = () => {
    const W = innerWidth, H = innerHeight;
    const cs = getComputedStyle(document.documentElement);
    const inset = (k: string) => { const d = document.createElement('div'); d.style.cssText = `position:fixed;left:0;top:0;width:env(safe-area-inset-${k},0px);height:0`; document.body.appendChild(d); const v = d.getBoundingClientRect().width; d.remove(); return v; };
    const safe = { left: inset('left'), right: inset('right'), top: 0, bottom: 0 };
    void cs;
    const shown = (e: Element) => {
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      for (let n: Element | null = e; n; n = n.parentElement) {
        const st = getComputedStyle(n);
        if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.15) return false;
        if (n.classList?.contains('sr-only')) return false;
      }
      return true;
    };
    // Many words on the scene let touches through (pointer-events: none), so a look-up by point would miss them.
    // What a card covers is left out instead: an element under a shown dialog's box, and not inside it.
    const dialogs = Array.from(document.querySelectorAll('[role=dialog], [role=alertdialog], dialog[open]')).filter((d) => shown(d));
    const meets = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
    const onTop = (e: Element) => {
      if (dialogs.some((d) => d.contains(e))) return true;
      const r = e.getBoundingClientRect();
      return !dialogs.some((d) => meets(r, d.getBoundingClientRect()));
    };
    /** True when a box that scrolls or clips (a list, the map's strip) cuts the element off: that is meant. */
    const clipped = (e: Element) => {
      const r = e.getBoundingClientRect();
      for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) {
        const st = getComputedStyle(n);
        if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
        const b = n.getBoundingClientRect();
        if (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) return true;
      }
      return false;
    };
    const label = (e: Element) => (e.getAttribute('aria-label') || (e.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 50);
    const controls = Array.from(document.querySelectorAll('button, [role=button], [role=switch], a[href], input')).filter((e) => shown(e) && onTop(e));
    const texts: Element[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (!(t.textContent || '').trim()) continue;
      const el = t.parentElement;
      if (!el || el.closest('button, [role=button], [role=switch], a[href], script, style') || texts.includes(el)) continue;
      if (shown(el) && onTop(el)) texts.push(el);
    }
    const box = (e: Element) => { const r = e.getBoundingClientRect(); return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; };
    const over = (a: any, b: any) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) >= 2 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) >= 2;
    const r1 = (b: any) => [Math.round(b.x0), Math.round(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)];
    const items = [...controls.map((e) => ({ e, kind: 'control' })), ...texts.map((e) => ({ e, kind: 'text' }))];
    const overlaps: any[] = [];
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
        const ba = box(a.e), bb = box(b.e);
        if (over(ba, bb)) overlaps.push({ a: `${a.kind} "${label(a.e)}"`, aBox: r1(ba), b: `${b.kind} "${label(b.e)}"`, bBox: r1(bb) });
      }
    const outside = items
      .map(({ e, kind }) => ({ e, kind, b: box(e) }))
      .filter(({ e }) => !clipped(e))
      .filter(({ b }) => b.x0 < safe.left - 1 || b.x1 > W - safe.right + 1 || b.y0 < -1 || b.y1 > H + 1)
      .map(({ e, kind, b }) => ({ what: `${kind} "${label(e)}"`, box: r1(b) }));
    return { screen: [W, H], safe, controls: controls.length, texts: texts.length, overlaps, outside, words: texts.map((e) => label(e)).slice(0, 40) };
  };
  /** Puts the n-th element of a look-up into view (used only where the report says so). */
  w.__appScrollTo = (spec: { steps: any[] }, n: number) => {
    const el = find(spec)[n];
    if (!el) return false;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    return true;
  };
};
