/**
 * TEST ONLY (branch test/ios-touch-clock-1pfFc, never for merging). Drives the touch-clock probe (probe.ts) in Mobile
 * Safari or in the app's web view on an iOS simulator, by XCUITest's own touches (Appium), and prints what it read.
 *
 *   run.ts --target safari --url http://127.0.0.1:PORT/ --udid UDID --out DIR
 *   run.ts --target app --bundle-id ID --udid UDID --out DIR
 *
 * Every reading is printed on a line starting "TC|" (the run's log is the record) and kept in DIR/result.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []),
);
const TARGET = args.target as 'safari' | 'app';
const OUT = args.out ?? 'out';
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lines: string[] = [];
const say = (s: string) => {
  const l = `TC|${TARGET}| ${s}`;
  console.log(l);
  lines.push(l);
};
const result: Record<string, unknown> = { target: TARGET, startedAt: new Date().toISOString() };
const save = () => {
  writeFileSync(join(OUT, 'result.json'), JSON.stringify(result, null, 1));
  writeFileSync(join(OUT, 'summary.txt'), lines.join('\n') + '\n');
};
const r1 = (n: unknown) => (typeof n === 'number' ? Math.round(n * 10) / 10 : n);

type Pt = { x: number; y: number };
let driver: any;
let web = '';

const wrap = (src: string) =>
  `var __name = function (f) { return f; }; try { var v = (${src})(arguments[0]); return { ok: true, v: v === undefined ? null : v }; } catch (e) { return { ok: false, e: String(e && e.message ? e.name + ': ' + e.message : e) }; }`;
async function exec<T = any>(src: string, arg?: unknown): Promise<T> {
  const r = await driver.execute(wrap(src), arg === undefined ? null : arg);
  if (!r || typeof r !== 'object' || !('ok' in r)) return r as T;
  if (!r.ok) throw new Error(`in the page: ${r.e}`);
  return r.v as T;
}

async function findWeb(want: (href: string) => boolean, timeout = 600_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const ctx: any[] = await driver.getContexts().catch(() => []);
    const names = ctx.map((c) => (typeof c === 'string' ? c : c.id)).filter((n: string) => n.startsWith('WEBVIEW'));
    for (const n of names.reverse()) {
      try {
        await driver.switchContext(n);
        const href = await exec<string>('() => location.href');
        if (want(href)) {
          web = n;
          return href;
        }
      } catch {
        /* not ready */
      }
    }
    if (Date.now() > end) throw new Error(`no web view with the wanted page; contexts ${names.join(', ')}`);
    await sleep(2000);
  }
}

async function toNative() {
  await driver.switchContext('NATIVE_APP');
}
async function toWeb() {
  await driver.switchContext(web);
}

// Page point -> device point, found by touching the device and reading where the page saw it.
let toDevice = (p: Pt): Pt => p;
async function calibrate() {
  await toNative();
  const win = await driver.getWindowRect();
  await toWeb();
  const size = await exec<{ w: number; h: number }>('() => ({ w: innerWidth, h: innerHeight })');
  say(`native window ${JSON.stringify(win)}, page ${JSON.stringify(size)}`);
  const W = win.width;
  const H = win.height;
  const shots: Pt[] = [
    { x: Math.round(W * 0.3), y: Math.round(H * 0.45) },
    { x: Math.round(W * 0.7), y: Math.round(H * 0.7) },
    { x: Math.round(W * 0.55), y: Math.round(H * 0.3) },
  ];
  const seen: Pt[] = [];
  for (const d of shots) {
    await exec('() => window.__reset()');
    await driver.execute('mobile: tap', { x: d.x, y: d.y });
    await sleep(900);
    const ev = await exec<any[]>("() => window.__probe.events.filter((e) => e.type === 'pointerdown' || e.type === 'touchstart')");
    seen.push(ev.length ? { x: ev[0].x, y: ev[0].y } : { x: NaN, y: NaN });
  }
  // Rotations of the device's axes; the offset is fitted from the first point and checked on the others.
  const rots: { name: string; m: [number, number, number, number] }[] = [
    { name: 'same', m: [1, 0, 0, 1] },
    { name: 'turned right', m: [0, 1, -1, 0] },
    { name: 'turned left', m: [0, -1, 1, 0] },
    { name: 'upside down', m: [-1, 0, 0, -1] },
  ];
  let best = { name: 'none', err: Infinity, m: [1, 0, 0, 1] as [number, number, number, number], o: { x: 0, y: 0 } };
  for (const r of rots) {
    const [a, b, c, d] = r.m;
    const ap = (p: Pt) => ({ x: a * p.x + b * p.y, y: c * p.x + d * p.y });
    const o = { x: seen[0].x - ap(shots[0]).x, y: seen[0].y - ap(shots[0]).y };
    let err = 0;
    for (let i = 1; i < shots.length; i++) err += Math.hypot(ap(shots[i]).x + o.x - seen[i].x, ap(shots[i]).y + o.y - seen[i].y);
    if (err < best.err) best = { name: r.name, err, m: r.m, o };
  }
  const [a, b, c, d] = best.m;
  // Inverse of a rotation matrix is its transpose.
  toDevice = (p: Pt) => {
    const q = { x: p.x - best.o.x, y: p.y - best.o.y };
    return { x: Math.round(a * q.x + c * q.y), y: Math.round(b * q.x + d * q.y) };
  };
  say(`calibration: touched ${JSON.stringify(shots)}, page saw ${JSON.stringify(seen)}: ${best.name}, offset ${JSON.stringify(best.o)}, error ${best.err.toFixed(1)} pt`);
  result.calibration = { win, size, shots, seen, best };
}

/** XCUITest's touches, one sequence: down, hold 40 ms, up, wait `gap` ms, down, hold 40 ms, up. */
async function doubleTap(p: Pt, gap: number) {
  const d = toDevice(p);
  await toNative();
  try {
    await driver.performActions([
      {
        type: 'pointer',
        id: 'finger1',
        parameters: { pointerType: 'touch' },
        actions: [
          { type: 'pointerMove', duration: 0, x: d.x, y: d.y },
          { type: 'pointerDown', button: 0 },
          { type: 'pause', duration: 40 },
          { type: 'pointerUp', button: 0 },
          { type: 'pause', duration: gap },
          { type: 'pointerMove', duration: 0, x: d.x, y: d.y },
          { type: 'pointerDown', button: 0 },
          { type: 'pause', duration: 40 },
          { type: 'pointerUp', button: 0 },
        ],
      },
    ]);
    await driver.releaseActions().catch(() => undefined);
  } finally {
    await toWeb();
  }
}

const probe = () => exec<any>('() => JSON.parse(JSON.stringify(window.__probe))');

async function partInfo() {
  const info = await exec<any>('() => window.__probe.info');
  const clock = await exec<any>('() => ({ now: performance.now(), date: Date.now(), timeOrigin: performance.timeOrigin })');
  say(`page: ${JSON.stringify(info)}`);
  say(`clocks: performance.now ${r1(clock.now)}, Date.now ${clock.date}, timeOrigin ${r1(clock.timeOrigin)}, Date.now - (timeOrigin + now) = ${r1(clock.date - (clock.timeOrigin + clock.now))} ms`);
  result.info = { info, clock };
}

/** A. Single taps on an idle page: the stamp against the clock at handling. */
async function partIdle() {
  const rows: any[] = [];
  for (let i = 0; i < 8; i++) {
    await exec('() => window.__reset()');
    await driver.execute('mobile: tap', toDevice({ x: 80 + i * 20, y: 200 + (i % 3) * 30 }));
    await sleep(700);
    const p = await probe();
    for (const e of p.events) if (e.type === 'touchstart' || e.type === 'pointerdown' || e.type === 'click') rows.push({ i, type: e.type, ts: r1(e.ts), now: r1(e.now), gap: r1(e.now - e.ts), date: e.date, ptype: e.ptype });
  }
  for (const r of rows) say(`idle tap ${r.i}: ${r.type} timeStamp ${r.ts} handled at performance.now ${r.now} (gap ${r.gap} ms)${r.ptype ? ` pointerType ${r.ptype}` : ''}`);
  result.idle = rows;
}

/** A2. A stall starts at the first press; the second press is made during it. Is its stamp when it was made? */
async function partClockStall() {
  const rows: any[] = [];
  for (let i = 0; i < 6; i++) {
    await exec('() => window.__reset()');
    await exec('(n) => window.__armClock(n)', 800);
    await doubleTap({ x: 160, y: 260 }, 150 + i * 50);
    await sleep(1600);
    const p = await probe();
    const downs = p.events.filter((e: any) => e.type === 'pointerdown');
    const starts = p.events.filter((e: any) => e.type === 'touchstart');
    const st = p.stalls[0];
    const sec = downs[1];
    const row = {
      i,
      gap: 150 + i * 50,
      stall: st ? [r1(st.from), r1(st.to)] : null,
      downs: downs.map((e: any) => ({ ts: r1(e.ts), now: r1(e.now) })),
      touchstarts: starts.map((e: any) => ({ ts: r1(e.ts), now: r1(e.now) })),
      secondStampInStall: sec && st ? sec.ts >= st.from && sec.ts <= st.to : null,
      secondHandledAfterStall: sec && st ? r1(sec.now - st.to) : null,
      secondHandlingMinusStamp: sec ? r1(sec.now - sec.ts) : null,
    };
    rows.push(row);
    say(`stall tap ${i} (gap ${row.gap} ms): stall ${JSON.stringify(row.stall)}, pointerdowns ${JSON.stringify(row.downs)}, touchstarts ${JSON.stringify(row.touchstarts)}; second press stamped inside the stall: ${row.secondStampInStall}; handled ${row.secondHandledAfterStall} ms after the stall ended; handled minus stamp ${row.secondHandlingMinusStamp} ms`);
  }
  result.clockStall = rows;
}

/** B. The fix's own rule: a card whose button's click takes it out, then a 300 ms stall; a double tap on the button. */
async function partCard() {
  const rows: any[] = [];
  const gaps = [30, 60, 90, 120, 150, 180, 210, 240, 280, 320, 380, 450];
  for (const [i, gap] of gaps.entries()) {
    await exec('() => window.__reset()');
    const card = await exec<any>('(n) => window.__showCard(n)', 300);
    await sleep(400);
    await doubleTap({ x: card.btn.x, y: card.btn.y }, gap);
    await sleep(1500);
    const p = await probe();
    const st = p.stalls.find((s: any) => s.kind === 'card');
    const downs = p.events.filter((e: any) => e.type === 'pointerdown');
    const clicks = p.events.filter((e: any) => e.type === 'click');
    const sec = downs[1];
    const dec = p.decisions;
    const strays = p.scene.filter((s: any) => !s.card);
    const madeInStall = !!(sec && st && sec.now >= st.to && sec.now - st.to < 40 && !sec.card);
    const row = {
      i,
      gap,
      cardRemoved: !!st,
      stall: st ? [r1(st.from), r1(st.to)] : null,
      clickOfFirst: clicks[0] ? r1(clicks[0].now) : null,
      downs: downs.map((e: any) => ({ ts: r1(e.ts), now: r1(e.now), card: e.card, target: e.target })),
      frames: p.frames.map((f: any) => r1(f.t)),
      decisions: dec.map((d: any) => ({ made: r1(d.made), now: r1(d.now), shownAt: r1(d.shownAt), framesBefore: d.framesBefore, known: d.known, onPlace: d.onPlace, kept: d.kept, rule: d.rule })),
      secondWaitedOutTheStall: madeInStall,
      secondStampInStall: sec && st ? sec.ts >= st.from && sec.ts <= st.to : null,
      strays: strays.map((s: any) => s.type),
      events: p.events.map((e: any) => [e.type, r1(e.ts), r1(e.now), e.target, e.card]),
    };
    rows.push(row);
    say(
      `card try ${i} (gap ${gap} ms): card removed ${row.cardRemoved}, stall ${JSON.stringify(row.stall)}, pointerdowns ${JSON.stringify(row.downs)}, frames ${JSON.stringify(row.frames)}; rule: ${JSON.stringify(row.decisions)}; second press waited out the stall ${madeInStall}, its stamp inside the stall ${row.secondStampInStall}; scene got ${JSON.stringify(row.strays)}`,
    );
  }
  result.card = rows;
  const tried = rows.filter((r) => r.decisions.some((d: any) => d.onPlace));
  const byRule: Record<string, number> = {};
  for (const r of tried) for (const d of r.decisions) if (d.onPlace) byRule[d.rule] = (byRule[d.rule] ?? 0) + 1;
  const strayTries = rows.filter((r) => r.strays.length).length;
  say(`CARD SUMMARY: tries ${rows.length}; card removed in ${rows.filter((r) => r.cardRemoved).length}; presses judged on the kept place by rule ${JSON.stringify(byRule)}; kept ${tried.flatMap((r) => r.decisions).filter((d: any) => d.onPlace && d.kept).length}; second press waited out the stall in ${rows.filter((r) => r.secondWaitedOutTheStall).length}; tries where the scene got the second touch: ${strayTries}`);
}

/**
 * B2. The same card, but the second touch is a separate XCUITest tap sent right after the first one returns, so it is
 * made well after the first (XCUITest's own action chains turned out to squeeze their pauses). The card goes at its
 * button's click, or a set time after it, so that the page stalls while the second finger comes down.
 */
async function partTwoTaps() {
  // How far apart two taps sent one after the other are made, and how long after a press its click comes.
  await exec('() => window.__reset()');
  await driver.execute('mobile: tap', toDevice({ x: 120, y: 240 }));
  await driver.execute('mobile: tap', toDevice({ x: 120, y: 240 }));
  await sleep(1500);
  const p0 = await probe();
  const d0 = p0.events.filter((e: any) => e.type === 'pointerdown');
  const c0 = p0.events.filter((e: any) => e.type === 'click');
  const apart = d0.length >= 2 ? d0[1].ts - d0[0].ts : 500;
  const clickLag = c0.length ? c0[0].now - d0[0].ts : 120;
  say(`two taps sent one after the other: made ${r1(apart)} ms apart; a click comes ${r1(clickLag)} ms after its press (${JSON.stringify(p0.events.map((e: any) => [e.type, r1(e.ts), r1(e.now)]))})`);
  const plan: { stall: number; delay: number; wait: number }[] = [];
  for (let i = 0; i < 6; i++) plan.push({ stall: 300, delay: Math.max(0, Math.round(apart - clickLag - 150)), wait: 0 });
  for (let i = 0; i < 4; i++) plan.push({ stall: 1500, delay: 0, wait: 0 });
  for (let i = 0; i < 2; i++) plan.push({ stall: 1500, delay: 0, wait: 500 });
  const rows: any[] = [];
  for (const [i, t] of plan.entries()) {
    await exec('() => window.__reset()');
    const card = await exec<any>('(a) => window.__showCard(a[0], a[1])', [t.stall, t.delay]);
    await sleep(500);
    const at = toDevice({ x: card.btn.x, y: card.btn.y });
    await driver.execute('mobile: tap', at);
    if (t.wait) await sleep(t.wait);
    await driver.execute('mobile: tap', at);
    await sleep(t.stall + 1500);
    const p = await probe();
    const st = p.stalls.find((s: any) => s.kind === 'card');
    const downs = p.events.filter((e: any) => e.type === 'pointerdown');
    const after = downs.filter((e: any) => !e.card);
    const sec = after[0];
    const dec = p.decisions.filter((d: any) => st && d.now >= st.from);
    const strays = p.scene.filter((s: any) => !s.card);
    const row = {
      i,
      ...t,
      stall: st ? [r1(st.clickAt), r1(st.removedAt), r1(st.to)] : null,
      downs: downs.map((e: any) => ({ ts: r1(e.ts), now: r1(e.now), card: e.card })),
      frames: p.frames.filter((f: any) => st && f.t >= st.from).map((f: any) => r1(f.t)),
      madeWhen: sec && st ? (sec.ts < st.removedAt ? 'before the card was taken out' : sec.ts <= st.to ? 'during the stall after the card was taken out' : 'after the stall') : 'no touch after the card',
      handledAfterStall: sec && st ? r1(sec.now - st.to) : null,
      decisions: dec.map((d: any) => ({ made: r1(d.made), now: r1(d.now), shownAt: r1(d.shownAt), framesBefore: d.framesBefore, known: d.known, onPlace: d.onPlace, kept: d.kept, rule: d.rule })),
      strays: strays.map((s: any) => s.type),
      events: p.events.map((e: any) => [e.type, r1(e.ts), r1(e.now), e.target, e.card]),
    };
    rows.push(row);
    say(`two taps ${i} (stall ${t.stall} ms, card goes ${t.delay} ms after the click, second tap sent ${t.wait} ms after the first returned): click, removal, stall end ${JSON.stringify(row.stall)}; pointerdowns ${JSON.stringify(row.downs)}; frames ${JSON.stringify(row.frames)}; second touch made ${row.madeWhen}, handled ${row.handledAfterStall} ms after the stall; rule: ${JSON.stringify(row.decisions)}; scene got ${JSON.stringify(row.strays)}`);
  }
  result.twoTaps = { apart, clickLag, rows };
  const judged = rows.flatMap((r) => r.decisions.filter((d: any) => d.onPlace));
  const byRule: Record<string, number> = {};
  for (const d of judged) byRule[d.rule] = (byRule[d.rule] ?? 0) + 1;
  const inStall = rows.filter((r) => r.madeWhen.startsWith('during'));
  say(`TWO-TAP SUMMARY: tries ${rows.length}; second touch made during the stall after the card was taken out in ${inStall.length}, before it was taken out (handled after) in ${rows.filter((r) => r.madeWhen.startsWith('before')).length}; presses on the kept place judged by ${JSON.stringify(byRule)}; kept ${judged.filter((d: any) => d.kept).length} of ${judged.length}; tries where the scene got a touch after the card: ${rows.filter((r) => r.strays.length).length}`);
}

/** C (app only). The real game: level 1's rules card, "Let's go!" double tapped while the page stalls as the card goes. */
const GAME_HOOK = () => {
  const w = window as any;
  if (w.__g) return true;
  const g: any = (w.__g = { downs: [], all: [], removed: [], stall: [], raf: [], armed: 0, listeners: 0 });
  window.addEventListener('pointerdown', (e) => g.all.push({ ts: e.timeStamp, now: performance.now(), made: performance.timeOrigin + e.timeStamp, dialog: !!document.querySelector('[role="dialog"]') }), true);
  const real = EventTarget.prototype.addEventListener;
  // The fix adds its listener on the window, capturing, at the card's removal: wrap that one to see what it did.
  (window as any).addEventListener = function (this: any, type: string, fn: any, opts: any) {
    const capture = opts === true || (opts && opts.capture);
    if (type === 'pointerdown' && capture && typeof fn === 'function') {
      g.listeners++;
      const inner = fn;
      const outer = function (this: any, e: PointerEvent) {
        let stopped = false;
        const s = e.stopImmediatePropagation;
        e.stopImmediatePropagation = function () {
          stopped = true;
          return s.call(e);
        };
        const at = performance.now();
        const r = inner.call(this, e);
        g.downs.push({ ts: e.timeStamp, now: at, x: e.clientX, y: e.clientY, stopped, dialog: !!document.querySelector('[role="dialog"]') });
        return r;
      };
      (fn as any).__outer = outer;
      return real.call(this, type, outer, opts);
    }
    return real.call(this, type, fn, opts);
  };
  const realRemove = EventTarget.prototype.removeEventListener;
  (window as any).removeEventListener = function (this: any, type: string, fn: any, opts: any) {
    return realRemove.call(this, type, (fn && fn.__outer) || fn, opts);
  };
  new MutationObserver((recs) => {
    for (const r of recs)
      for (const n of Array.from(r.removedNodes))
        if (n instanceof Element && (n.matches('[role="dialog"]') || n.querySelector('[role="dialog"]'))) {
          const t = performance.now();
          g.removed.push(t);
          if (g.armed) {
            const len = g.armed;
            g.armed = 0;
            let k = 0;
            const fr = () => {
              g.raf.push(performance.now());
              if (++k < 6) requestAnimationFrame(fr);
            };
            requestAnimationFrame(fr);
            while (performance.now() - t < len) {
              /* busy */
            }
            g.stall.push([t, performance.now()]);
          }
        }
  }).observe(document, { childList: true, subtree: true });
  return true;
};

async function partGame() {
  await exec("() => { location.href = 'capacitor://localhost/index.html#/level/wolf-two-sheep'; return true; }").catch(() => undefined);
  await sleep(4000);
  await findWeb((h) => h.startsWith('capacitor://localhost') && !h.includes('/probe/'), 120_000);
  const goBtn = `() => { const b = Array.from(document.querySelectorAll('[role="dialog"] button')).find((x) => x.textContent.trim() === "Let's go!"); const l = document.querySelector('[data-testid="rules-loading"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, loading: l ? !l.classList.contains('invisible') : null }; }`;
  let b: any = null;
  for (let i = 0; i < 120; i++) {
    b = await exec(goBtn).catch(() => null);
    if (b && b.loading === false) break;
    await sleep(1000);
  }
  if (!b) throw new Error('no "Let\'s go!" button');
  await exec(`(${GAME_HOOK.toString()})`);
  const openRules = async () => {
    await exec(`() => { if (!document.querySelector('[role="dialog"]')) document.querySelector('button[aria-label="Rules"]').click(); return true; }`);
    await sleep(1800);
    return exec(goBtn);
  };
  const resetG = (armed: number) => exec('(n) => { const g = window.__g; g.downs = []; g.all = []; g.removed = []; g.stall = []; g.raf = []; g.armed = n; return true; }', armed);
  const readG = () => exec<any>('() => JSON.parse(JSON.stringify(window.__g))');
  // How long the card takes to leave after the finger comes down, and how long a tap takes from asking to touching
  // (this Mac's clock and the simulator's are one), from one tap with no stall.
  await resetG(0);
  const asked = Date.now();
  await driver.execute('mobile: tap', toDevice(b));
  await sleep(2500);
  const g0 = await readG();
  const first0 = g0.all[0];
  const leave = first0 && g0.removed[0] ? Math.round(g0.removed[0] - first0.ts) : 1000;
  const lag = first0 ? Math.round(first0.made - asked) : 200;
  say(`game: "Let's go!" at ${JSON.stringify(b)}; the card was taken out ${leave} ms after the finger came down; a tap touches ${lag} ms after it is asked for`);
  const rows: any[] = [];
  // The second tap is aimed at `x` ms after the card is taken out; the page stalls `stall` ms right then.
  for (const [stall, x] of [[300, 100], [300, 150], [300, 200], [1500, 200], [1500, 600], [1500, 1000], [300, 100], [300, 150], [300, 200], [1500, 200], [1500, 600], [1500, 1000]]) {
    b = await openRules();
    if (!b) {
      say('game: rules card did not open again');
      break;
    }
    await resetG(stall);
    const at = toDevice(b);
    const t1 = Date.now();
    await driver.execute('mobile: tap', at);
    const wait = t1 + leave + x - Date.now();
    if (wait > 0) await sleep(wait);
    const late = -wait;
    await driver.execute('mobile: tap', at);
    await sleep(stall + 2500);
    const g = await readG();
    const st = g.stall[0];
    const sec = g.downs.find((d: any) => !d.dialog);
    const row = {
      stall,
      aim: x,
      late: late > 0 ? late : 0,
      stallAt: st ? st.map(r1) : null,
      raf: g.raf.map(r1),
      presses: g.all.map((d: any) => ({ ts: r1(d.ts), now: r1(d.now), dialog: d.dialog })),
      seenByFix: g.downs.map((d: any) => ({ ts: r1(d.ts), now: r1(d.now), stopped: d.stopped, dialog: d.dialog })),
      madeWhen: sec && st ? (sec.ts < st[0] ? 'before the card was taken out' : sec.ts <= st[1] ? 'during the stall after the card was taken out' : 'after the stall') : 'no press after the card',
      handledBeforeSecondFrame: sec && g.raf[1] !== undefined ? sec.now < g.raf[1] : null,
      stampBeforeSecondFrame: sec && g.raf[1] !== undefined ? sec.ts < g.raf[1] : null,
      stopped: sec ? sec.stopped : null,
    };
    rows.push(row);
    say(`game try (stall ${stall} ms, second tap aimed ${x} ms after the card goes${row.late ? `, sent ${row.late} ms late` : ''}): stall ${JSON.stringify(row.stallAt)}, frames after removal ${JSON.stringify(row.raf)}, all presses ${JSON.stringify(row.presses)}, presses the fix judged ${JSON.stringify(row.seenByFix)}; second press made ${row.madeWhen}, handled before the second frame ${row.handledBeforeSecondFrame}, stamped before it ${row.stampBeforeSecondFrame}, stopped by the fix ${row.stopped}`);
  }
  const hit = rows.filter((r) => r.madeWhen !== 'no press after the card');
  say(`GAME SUMMARY: tries ${rows.length}; a press after the card in ${hit.length}; made during the stall ${hit.filter((r) => r.madeWhen.startsWith('during')).length}; handled before the second frame ${hit.filter((r) => r.handledBeforeSecondFrame).length}; stopped by the fix ${hit.filter((r) => r.stopped).length}`);
  result.game = { leave, rows };
}

async function main() {
  const { remote } = await import('webdriverio');
  const caps: Record<string, unknown> =
    TARGET === 'safari'
      ? { platformName: 'iOS', browserName: 'Safari', 'appium:automationName': 'XCUITest', 'appium:udid': args.udid, 'appium:newCommandTimeout': 1800, 'appium:wdaLaunchTimeout': 1200000, 'appium:wdaConnectionTimeout': 1200000, 'appium:safariInitialUrl': args.url, 'appium:waitForIdleTimeout': 0 }
      : { platformName: 'iOS', 'appium:automationName': 'XCUITest', 'appium:udid': args.udid, 'appium:bundleId': args['bundle-id'], 'appium:noReset': true, 'appium:newCommandTimeout': 1800, 'appium:wdaLaunchTimeout': 1200000, 'appium:wdaConnectionTimeout': 1200000, 'appium:webviewConnectTimeout': 120000, 'appium:webviewConnectRetries': 20, 'appium:additionalWebviewBundleIds': ['*'], 'appium:forceAppLaunch': true, 'appium:waitForIdleTimeout': 0 };
  driver = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: 25 * 60_000, connectionRetryCount: 1, capabilities: caps as any });
  await driver.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0 }).catch(() => undefined);
  say(`session started ${new Date().toISOString()}`);
  if (TARGET === 'safari') {
    await findWeb(() => true);
    await driver.url(args.url);
    await findWeb((h) => h.startsWith(args.url), 120_000);
  } else {
    // The app's own page first, then the probe page, which the run put into the app's content (probe/).
    const first = await findWeb((h) => h.startsWith('capacitor:'));
    say(`app page: ${first}`);
    await exec("() => { location.href = 'capacitor://localhost/probe/index.html'; return true; }").catch(() => undefined);
    await sleep(3000);
    await findWeb((h) => h.includes('/probe/'), 120_000);
  }
  for (let i = 0; i < 30; i++) {
    if (await exec('() => window.__ready === true').catch(() => false)) break;
    await sleep(1000);
  }
  await partInfo();
  await calibrate();
  save();
  for (const [name, fn] of [
    ['idle taps', partIdle],
    ['clock under a stall', partClockStall],
    ['card rule', partCard],
    ['card rule, two separate taps', partTwoTaps],
  ] as const) {
    try {
      await fn();
    } catch (e) {
      say(`${name} failed: ${String(e).slice(0, 400)}`);
    }
    save();
  }
  // The app's own game last: same web view and screen, so the same calibration holds.
  if (TARGET === 'app' && args.game !== '0') {
    try {
      await partGame();
    } catch (e) {
      say(`game part failed: ${String(e).slice(0, 400)}`);
    }
  }
  result.endedAt = new Date().toISOString();
  save();
  await driver.deleteSession().catch(() => undefined);
}

main().catch((e) => {
  say(`run stopped: ${String(e?.stack ?? e).slice(0, 800)}`);
  save();
  process.exit(1);
});
