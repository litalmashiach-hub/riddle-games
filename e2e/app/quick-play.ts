/**
 * TEST ONLY (task PbhDK). Levels 31 and 32 as the app: quick second taps while a move runs, on a piece that the taps
 * before have taken away (#380), then the app closed and opened again. The cases are those of
 * e2e/taps/tests/quick-taps-gone-piece.spec.ts, which is a browser test; here every tap is a real touch of the simulator, sent as one
 * chain so that nothing waits between them. A case counts only if every later tap reached the game while the first move
 * was the only one made; else it is tried again. What must follow is worked out from the rules. A failed check sets the
 * process's exit status to 1.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../levels';
import { levelRules } from '../loss-paths';
import { BENCH_TOP, slotX } from '../../levels/32-pumpkin-shuffle/src/layout';
import { acornPos } from '../../levels/31-last-acorn/src/layout';
import { sleep } from './fake-page';
import { same, type ReopenCtx } from './reopen-play';

const J = JSON.stringify;
type V = [number, number, number];
const place = (slot: number): V => [slotX(slot), BENCH_TOP + 0.35, 0];
const acorn = (row: number, i: number): V => acornPos(row, i) as V;

const CASES: { level: number; name: string; taps: V[]; moves: any[] }[] = [
  { level: 32, name: 'the same pumpkin twice', taps: [place(4), place(0), place(0)], moves: [{ at: 4 }, { at: 0 }] },
  { level: 32, name: 'a pumpkin, then the pear that went with it', taps: [place(4), place(0), place(1)], moves: [{ at: 4 }, { at: 0 }] },
  { level: 32, name: 'a place that is emptied and filled again counts', taps: [place(4), place(0), place(2), place(0)], moves: [{ at: 4 }, { at: 0 }, { at: 2 }, { at: 0 }] },
  { level: 31, name: 'the same acorn twice', taps: [acorn(0, 0), acorn(2, 2), acorn(2, 2)], moves: [{ row: 0, take: 3 }, { row: 2, take: 2 }] },
  { level: 31, name: 'an acorn, then one that is still there', taps: [acorn(0, 0), acorn(2, 2), acorn(2, 1)], moves: [{ row: 0, take: 3 }, { row: 2, take: 2 }, { row: 2, take: 1 }] },
];
/** Milliseconds from a lift to the next finger down (each finger is down for about 60 ms more). */
const GAPS = [20, 60, 180];
const TRIES = 10;

export async function quickPlay(c: ReopenCtx): Promise<boolean> {
  const { page, backend, log } = c;
  const app = backend as any;
  const inApp = typeof app.terminate === 'function';
  const rows: any[] = [];

  const read = () =>
    page.evaluate(() => {
      const s = (window as any).__riddle?.getState();
      return s ? { level: s.level.id as string, moves: s.moves, history: s.history, status: s.status.kind as string, busy: !!s.busy } : null;
    }) as Promise<any>;
  const run = (r: any) => ({ moves: r?.moves, history: r?.history, status: r?.status });
  const ready = async () => {
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 180_000 });
    await sleep(1500);
    for (let k = 1; k <= 3; k++) {
      await go.tap();
      try { await go.waitFor({ state: 'hidden', timeout: 30_000 }); break; } catch (e) { if (k === 3) throw e; log(`QUICK: the rules card still up after touch ${k}`); }
    }
    await c.waitCameraStill(page);
    await c.waitIdle(page);
  };

  let closes = 0;
  for (const cs of CASES.filter((x) => c.levels.includes(x.level))) {
    const level = LEVELS.find((l) => l.number === cs.level)!;
    const rules = (await levelRules(level.dir)) as any;
    const boards = cs.moves.reduce<any[]>((h, m) => [...h, rules.apply(h[h.length - 1], m)], [rules.initialState]);
    const want = { moves: cs.moves, history: boards, status: 'playing' };
    const taps = c.makeTaps(level);
    for (const gap of GAPS.filter((g) => (g + 60) * (cs.taps.length - 1) <= 500)) {
      const tag = `QUICK L${cs.level} "${cs.name}", ${gap} ms after each lift`;
      const row: any = { level: cs.level, name: cs.name, gap, tries: 0, state: '' };
      const t0 = Date.now();
      try {
        await c.seedAndReload(level);
        const card = page.getByRole('button', { name: new RegExp(`^Level ${cs.level}: `) });
        await card.waitFor({ state: 'attached', timeout: 60_000 });
        await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
        await sleep(800);
        await card.tap();
        await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, level.id, { timeout: 180_000 });
        await ready();
        // How many moves had been made as each touch reached the page, before the game's own listeners.
        await page.evaluate(() => {
          const w = window as any;
          w.__quick = [];
          for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click'])
            window.addEventListener(type, (e: any) => { if (e.target instanceof HTMLCanvasElement) { const s = w.__riddle.getState(); w.__quick.push({ type, t: Math.round(performance.now()), x: Math.round(e.clientX), moves: s.moves.length, busy: !!s.busy }); } }, true);
          return true;
        });
        const points = [];
        for (const p of cs.taps) points.push(await taps.screenOf(p));
        for (;;) {
          row.tries++;
          await page.evaluate(() => { (window as any).__quick.length = 0; return true; });
          row.sent = await app.tapChain(points, points.slice(1).map(() => gap));
          // Every held tap has been taken or let go: no move and nothing busy for 2.5 s.
          for (let quiet = Date.now(), last = -1, end = Date.now() + 40_000; Date.now() - quiet < 2500 && Date.now() < end; await sleep(200)) {
            const s = await read();
            if (s.busy || s.moves.length !== last) { quiet = Date.now(); last = s.moves.length; }
          }
          row.seen = await page.evaluate(() => (window as any).__quick.slice());
          // The game acts as a finger lifts; a click may follow or not (none does after a chain of touches in Chromium).
          const clicks = row.seen.filter((e: any) => e.type === 'pointerup');
          row.clicks = clicks.map((e: any) => `${e.moves} made${e.busy ? ', a move running' : ''}`);
          row.apart = clicks.slice(1).map((e: any, i: number) => e.t - clicks[i].t);
          if (clicks.length === points.length && clicks[0].moves === 0 && clicks.slice(1).every((e: any) => e.moves === 1 && e.busy)) break;
          log(`${tag}: try ${row.tries} proves nothing, the later taps did not all come during the first move: ${J(row.seen)}`);
          if (row.tries >= TRIES) throw new Error(`NOT PROVEN: in ${TRIES} tries the later taps never all came during the first move`);
          await taps.tapButton(page.getByRole('button', { name: 'Restart', exact: true }) as any, 'Restart').catch(async (e) => { log(`${tag}: Restart: ${String(e).slice(0, 200)}`); await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; }); });
          await page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.moves.length === 0 && !s.busy; }, undefined, { timeout: 30_000 });
          await sleep(1500);
          await c.waitCameraStill(page);
        }
        const now = await read();
        row.played = now.moves;
        await c.shot(`quick-L${cs.level}-${rows.length + 1}-before`);
        if (same(run(now)) !== same(want)) row.state = `FAILED: the taps made ${J(now.moves)} (${now.status}), the rules want ${J(cs.moves)}; board ${J(now.history[now.history.length - 1])}`;

        // Closed and opened again, whatever the taps did: the saved run must come back as it was left.
        closes++;
        await page.evaluate(() => { (window as any).__sameLaunch = 1; return true; });
        if (inApp) {
          if (closes % 2) { await app.driver.execute('mobile: backgroundApp', { seconds: -1 }); await sleep(2500); }
          await app.terminate(c.bundleId);
          await sleep(2000);
          const st = await app.driver.execute('mobile: queryAppState', { bundleId: c.bundleId });
          if (Number(st) !== 1) throw new Error(`the app was not ended (state ${st})`);
          await app.activate(c.bundleId);
          await sleep(5000);
          await app.toWebview();
        } else {
          await app.page.goto('about:blank');
          await app.page.goto(app.url);
        }
        await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id || !!document.querySelector('[aria-label="About and settings"]'), level.id, { timeout: 180_000 });
        if (await page.evaluate(() => !!(window as any).__sameLaunch)) throw new Error('the page is not a new one');
        const back = await read();
        row.back = back ? back.moves.length : 'the level map';
        if (same(run(back)) !== same(run(now))) row.state += `${row.state ? '; ' : 'FAILED: '}closed and opened again: ${back ? `${back.moves.length} of ${now.moves.length} moves came back` : 'the game opened on the level map'}`;
        else if (back) { await ready(); await c.shot(`quick-L${cs.level}-${rows.length + 1}-after`); }
        row.state ||= 'passed';
      } catch (e) {
        row.state = `STOPPED: ${String(e instanceof Error ? e.message : e).slice(0, 600)}`;
        await c.shot(`quick-L${cs.level}-${rows.length + 1}-stopped`);
      }
      const f: any = await page.evaluate(() => { const a = (window as any).__appFaults; return { page: [...a.pageErrors], console: [...a.consoleErrors] }; }).catch(() => null);
      if (f && (f.page.length || f.console.length)) { row.faults = f; log(`${tag}: page faults ${J(f).slice(0, 900)}`); }
      row.seconds = Math.round((Date.now() - t0) / 1000);
      if (row.state !== 'passed') process.exitCode = 1;
      log(`${tag}: ${row.state}; tries ${row.tries}; at each lift: ${(row.clicks ?? []).join(' / ')}; lifts ${(row.apart ?? []).join(', ')} ms apart; moves back after closing: ${row.back}; ${row.sent}; ${row.seconds} s`);
      rows.push(row);
      appendFileSync(join(c.out, 'quick-taps.jsonl'), J(row) + '\n');
    }
  }
  const ok = rows.length > 0 && rows.every((r) => r.state === 'passed');
  if (!ok) process.exitCode = 1;
  log(`QUICK all: ${ok ? 'PASSED' : 'FAILED'}; ${rows.filter((r) => r.state === 'passed').length} of ${rows.length} runs`);
  writeFileSync(join(c.out, 'quick-summary.json'), J(rows, null, 1));
  return ok;
}
