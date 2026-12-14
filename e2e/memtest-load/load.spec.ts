import { test } from '@playwright/test';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../levels';

/**
 * TEST ONLY (task THbeb). For each level, at the smallest iPhone's size: open it from the map, start it, play the
 * solver's moves to the win, and sample twice a second what a real GPU would hold for it: the game's live WebGL
 * objects and their bytes (gl-ledger.js, mipmaps counted), three.js's renderer.info, and the canvas's drawing
 * buffer. Writes one JSON line per level to MEM_OUT. MEM_QUALITY low (SD) or high (HD).
 */
const here = dirname(fileURLToPath(import.meta.url));
const LEDGER = readFileSync(join(here, '..', 'memory', 'gl-ledger.js'), 'utf8');
const QUALITY = process.env.MEM_QUALITY ?? 'low';
const OUT = process.env.MEM_OUT ?? join(here, '..', '..', 'test-results', 'memtest-load', `${QUALITY}.jsonl`);
const ONLY = process.env.MEM_LEVELS ? process.env.MEM_LEVELS.split(',').map(Number) : null;

// Mipmaps: generateMipmap adds a third to the bound texture's size; the ledger alone counts level 0.
const MIPS = `(() => { for (const P of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) { if (!P) continue;
  const g = P.prototype.generateMipmap; P.prototype.generateMipmap = function (t) { try { window.__mips = (window.__mips || 0) + 1; } catch (e) {} return g.call(this, t); }; } })();`;

test(`drawing load per level: ${QUALITY}`, async ({ page }) => {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, '');
  await page.addInitScript(LEDGER);
  await page.addInitScript(MIPS);
  await page.addInitScript((q) => localStorage.setItem('riddle-games:settings:v1', JSON.stringify({ quality: q, sound: false, music: false })), QUALITY);
  await page.goto(`?all&debug&quality=${QUALITY}#/`);
  await page.getByText(/\d+ \/ \d+/).first().waitFor({ timeout: 120_000 });
  const read = () => page.evaluate(() => {
    const w = window as any;
    const l = w.__glLedger.read();
    const r = w.__stage?.gl;
    const c = r?.domElement as HTMLCanvasElement | undefined;
    const ctx = r?.getContext?.();
    return {
      glMb: l.mb, tex: l.live.Texture, buf: l.live.Buffer, fb: l.live.Framebuffer, rb: l.live.Renderbuffer, prog: l.live.Program,
      ctxLive: l.contextsLive, ctxMade: l.contextsMade,
      info: r ? { geo: r.info.memory.geometries, tex: r.info.memory.textures, progs: r.info.programs?.length ?? 0, calls: r.info.render.calls, tris: r.info.render.triangles } : null,
      canvas: c ? { css: `${c.clientWidth}x${c.clientHeight}`, px: `${c.width}x${c.height}`, buf: ctx ? `${ctx.drawingBufferWidth}x${ctx.drawingBufferHeight}` : '?', pr: r.getPixelRatio(), shadow: r.shadowMap?.enabled } : null,
      mips: w.__mips || 0, dpr: devicePixelRatio, view: `${innerWidth}x${innerHeight}`,
    };
  });
  for (const lv of LEVELS) {
    if (ONLY && !ONLY.includes(lv.number)) continue;
    const t0 = Date.now();
    await page.evaluate((h) => (location.hash = h), `#/level/${lv.id}`);
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, lv.id, { timeout: 180_000 });
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ timeout: 180_000 });
    await page.waitForTimeout(2500);
    await go.tap();
    await go.waitFor({ state: 'hidden' });
    await page.waitForTimeout(3500);
    const start = await read();
    let peak = start; const shadowMaps: number[] = [];
    const take = async () => { const s = await read(); if (s.glMb > peak.glMb) peak = s; };
    let moves = 0;
    for (const m of lv.moves) {
      await page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.status.kind !== 'playing' || !s.busy; }, null, { timeout: 90_000 });
      if ((await page.evaluate(() => (window as any).__riddle.getState().status.kind)) !== 'playing') break;
      await page.evaluate((mv) => (window as any).__riddle.getState().play(mv), m as any);
      moves++;
      await take();
    }
    const won = await page.waitForFunction(() => (window as any).__riddle.getState().status.kind === 'won', null, { timeout: 120_000 }).then(() => true, () => false);
    await page.waitForTimeout(2500);
    await take();
    const end = await read();
    await page.evaluate(() => (location.hash = '#/'));
    await page.getByText(/\d+ \/ \d+/).first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    const map = await read();
    const row = { level: lv.number, id: lv.id, quality: QUALITY, won, moves, secs: Math.round((Date.now() - t0) / 1000), start, peak, end, map };
    appendFileSync(OUT, JSON.stringify(row) + '\n');
    console.log(`L${lv.number} ${QUALITY} won=${won} start=${start.glMb}MB peak=${peak.glMb}MB tex=${peak.tex} fb=${peak.fb} rb=${peak.rb} canvas=${peak.canvas?.buf} pr=${peak.canvas?.pr} map=${map.glMb}MB`);
  }
});
