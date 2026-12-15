/**
 * TEST ONLY (branch test/touch-cancel-ATfc8, never for merging). Many touches, one after another, on clear parts of an
 * open level's scene: points where the page has the 3D view on top and no object that takes taps lies near, so the
 * game does nothing with them and the level stays as it is. The page counts each press, lift and cancel; a press that
 * ends in a cancel with no lift is the fault under study (the app's touch probe writes down the native side of it).
 *
 *   how = 'tap'         XCTest's own tap ('mobile: tap', as the play uses)
 *   how = 'press<ms>'   one finger by W3C actions: down, a pause of <ms>, up
 */
import { saveSystemLog } from './syslog';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Backend, Point } from './fake-page';
import { sleep } from './fake-page';

const PICK = `(a) => {
  const canvas = document.querySelector('canvas');
  if (!canvas) return { points: [], why: 'no canvas' };
  const r = canvas.getBoundingClientRect();
  const boxes = (window.__taps && window.__taps.targets ? window.__taps.targets() : []).map((t) => t.drawn || t.box).filter(Boolean);
  const near = (x, y) => boxes.some((b) => x > b.x0 - a.margin && x < b.x1 + a.margin && y > b.y0 - a.margin && y < b.y1 + a.margin);
  const pts = [];
  for (let y = Math.max(r.top, 0) + a.edge; y < Math.min(r.bottom, innerHeight) - a.edge; y += a.step)
    for (let x = Math.max(r.left, 0) + a.edge; x < Math.min(r.right, innerWidth) - a.edge; x += a.step) {
      const top = document.elementsFromPoint(x, y).find((e) => !(e.dataset && e.dataset.touchPad));
      if (top !== canvas) continue;
      if (near(x, y)) continue;
      // No object that takes taps under the point or 15 px around it, by the game's own picking.
      const hit = (px, py) => !!(window.__taps && window.__taps.firstHit && window.__taps.firstHit(px, py));
      if ([[0, 0], [15, 0], [-15, 0], [0, 15], [0, -15]].some(([dx, dy]) => hit(x + dx, y + dy))) continue;
      pts.push({ x: Math.round(x), y: Math.round(y) });
    }
  return { points: pts, boxes: boxes.length, canvas: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
}`;

const COUNT = `() => {
  const w = window;
  if (w.__storm) return 'there';
  const s = { downs: 0, ups: 0, cancels: [], open: {}, durs: [], clicks: 0 };
  w.__storm = s;
  window.addEventListener('pointerdown', (e) => { s.downs++; s.open[e.pointerId] = { t: Date.now(), ts: e.timeStamp, x: Math.round(e.clientX), y: Math.round(e.clientY), on: e.target && e.target.tagName }; }, true);
  window.addEventListener('pointerup', (e) => {
    s.ups++;
    const o = s.open[e.pointerId];
    if (o) { s.durs.push(Math.round(e.timeStamp - o.ts)); delete s.open[e.pointerId]; }
    if (s.durs.length > 4000) s.durs.splice(0, 2000);
  }, true);
  window.addEventListener('pointercancel', (e) => {
    const o = s.open[e.pointerId];
    s.cancels.push({ t: Date.now(), ts: Math.round(e.timeStamp), afterMs: o ? Math.round(e.timeStamp - o.ts) : null, x: Math.round(e.clientX), y: Math.round(e.clientY), on: o ? o.on : '?' });
    delete s.open[e.pointerId];
  }, true);
  window.addEventListener('click', () => { s.clicks++; }, true);
  return 'made';
}`;

const READ = `() => {
  const s = window.__storm;
  if (!s) return null;
  const d = s.durs.slice().sort((a, b) => a - b);
  const q = (f) => (d.length ? d[Math.min(d.length - 1, Math.floor(d.length * f))] : null);
  return { downs: s.downs, ups: s.ups, clicks: s.clicks, cancels: s.cancels, open: Object.keys(s.open).length, pressMs: { min: d[0] ?? null, median: q(0.5), p99: q(0.99), max: d[d.length - 1] ?? null } };
}`;

export interface StormResult {
  how: string;
  level: number;
  points: number;
  sent: number;
  sendMs: { median: number; max: number };
  page: unknown;
  moves: { before: number; after: number };
  stoppedBy: string;
}

export async function storm(o: {
  backend: Backend;
  log(s: string): void;
  level: number;
  count: number;
  how: string;
  gapMs: number;
  endAt: number;
  out: string;
  /** The simulator, to save its system log around each cancel (syslog.ts). */
  udid?: string;
}): Promise<StormResult> {
  const { backend, log } = o;
  const picked = await backend.exec<{ points: Point[]; boxes?: number; canvas?: number[]; why?: string }>(PICK, { step: 37, margin: 36, edge: 70 });
  if (!picked.points.length) throw new Error(`storm: no clear point on the scene (${JSON.stringify(picked).slice(0, 300)})`);
  // Spread the points out: every 3rd one, in a scrambled but fixed order.
  const pts = picked.points.filter((_, i) => i % 3 === 0);
  for (let i = pts.length - 1; i > 0; i--) {
    const j = (i * 7919) % (i + 1);
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }
  log(`storm L${o.level}: ${pts.length} clear points (of ${picked.points.length}; ${picked.boxes} objects that take taps; canvas ${JSON.stringify(picked.canvas)}); ${o.count} touches by ${o.how}, ${o.gapMs} ms apart`);
  const moves = async () => backend.exec<number>('() => window.__riddle.getState().moves.length').catch(() => -1);
  const before = await moves();
  await backend.exec(COUNT);
  const sendMs: number[] = [];
  let sent = 0;
  let stoppedBy = 'all sent';
  let lastCancels = 0;
  const b = backend as any;
  for (let i = 0; i < o.count; i++) {
    if (Date.now() > o.endAt) {
      stoppedBy = 'time';
      break;
    }
    const p = pts[i % pts.length];
    const t0 = Date.now();
    try {
      if (o.how === 'tap') await backend.tap(p.x, p.y);
      else if (o.how.startsWith('press')) await b.press(p.x, p.y, Number(o.how.slice(5)));
      else throw new Error(`storm: unknown way "${o.how}"`);
    } catch (e) {
      log(`storm: touch ${i + 1} at (${p.x}, ${p.y}) failed: ${String(e).slice(0, 300)}`);
      await sleep(2000);
      continue;
    }
    sendMs.push(Date.now() - t0);
    sent++;
    if (o.gapMs > 0) await sleep(o.gapMs);
    if (sent % 50 === 0 || i === o.count - 1) {
      if ((await backend.exec<string>(COUNT).catch(() => '?')) === 'made') log('storm: the page was new (reloaded?); counting again from here');
      const page = await backend.exec<any>(READ).catch((e) => ({ error: String(e).slice(0, 200) }));
      const cancels = page?.cancels?.length ?? 0;
      if (cancels > lastCancels) {
        log(`storm: CANCEL(S) at touch ${sent}: ${JSON.stringify(page.cancels.slice(lastCancels))}`);
        for (const [k, c] of (page.cancels as any[]).slice(lastCancels).entries()) {
          if (!o.udid) break;
          const size = await saveSystemLog(o.udid, o.out, lastCancels + k + 1, c.t - (c.afterMs ?? 300) - 8000, c.t + 8000);
          log(`storm: system log around cancel ${lastCancels + k + 1} saved (${size} bytes)`);
        }
      }
      lastCancels = cancels;
      if (sent % 500 === 0) log(`storm: ${sent} sent; page ${JSON.stringify({ downs: page?.downs, ups: page?.ups, clicks: page?.clicks, cancels, open: page?.open, pressMs: page?.pressMs })}`);
      writeFileSync(join(o.out, `storm-L${String(o.level).padStart(2, '0')}-${o.how}.json`), JSON.stringify({ sent, page, points: pts.length }, null, 1));
    }
  }
  const page = await backend.exec<any>(READ).catch((e) => ({ error: String(e).slice(0, 200) }));
  const after = await moves();
  const s = sendMs.slice().sort((a, c) => a - c);
  const result: StormResult = {
    how: o.how,
    level: o.level,
    points: pts.length,
    sent,
    sendMs: { median: s[Math.floor(s.length / 2)] ?? 0, max: s[s.length - 1] ?? 0 },
    page,
    moves: { before, after },
    stoppedBy,
  };
  writeFileSync(join(o.out, `storm-L${String(o.level).padStart(2, '0')}-${o.how}.json`), JSON.stringify(result, null, 1));
  log(`storm L${o.level} done: ${JSON.stringify({ ...result, page: { downs: page?.downs, ups: page?.ups, clicks: page?.clicks, cancels: page?.cancels?.length, open: page?.open, pressMs: page?.pressMs } })}`);
  return result;
}
