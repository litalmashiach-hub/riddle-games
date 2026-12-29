/**
 * TEST ONLY (task PbhDK). Levels 31 and 32 as the app: quick second taps while a move runs, on a piece that the taps
 * before have taken away (#380), then the app closed and opened again. The cases are those of
 * e2e/taps/tests/quick-taps-gone-piece.spec.ts, which is a browser test; here every tap is a real touch of the simulator, sent as one
 * chain so that nothing waits between them. What must follow is worked out from the rules and from the touches that the
 * page really got, in their order. A case counts only if at least two later touches lifted during the first move, and, in
 * the cases about a gone piece, one of them on a piece that an earlier touch then took away; else it is tried again. A failed check sets the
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

/** What one tap plays on this board, by the level's rules card; null: nothing. `n` is the place, or [row, acorn]. */
const tapOn: Record<number, (st: any, n: any) => any> = {
  32: ({ row }, n: number) => (row[n] === null || row[n] === undefined ? null : row[n + 1] !== null && row[n + 1] !== undefined ? { at: n } : n > 0 && row[n - 1] !== null ? { at: n - 1 } : null),
  31: ({ rows }, [row, i]: [number, number]) => (i < rows[row] ? { row, take: rows[row] - i } : null),
};
const CASES: { level: number; name: string; gone: boolean; taps: V[]; at: any[] }[] = [
  { level: 32, name: 'the same pumpkin twice', gone: true, taps: [place(4), place(0), place(0)], at: [4, 0, 0] },
  { level: 32, name: 'a pumpkin, then the pear that went with it', gone: true, taps: [place(4), place(0), place(1)], at: [4, 0, 1] },
  { level: 32, name: 'a place that is emptied and filled again counts', gone: false, taps: [place(4), place(0), place(2), place(0)], at: [4, 0, 2, 0] },
  { level: 31, name: 'the same acorn twice', gone: true, taps: [acorn(0, 0), acorn(2, 2), acorn(2, 2)], at: [[0, 0], [2, 2], [2, 2]] },
  { level: 31, name: 'an acorn, then one that is still there', gone: false, taps: [acorn(0, 0), acorn(2, 2), acorn(2, 1)], at: [[0, 0], [2, 2], [2, 1]] },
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
            window.addEventListener(type, (e: any) => { if (e.target instanceof HTMLCanvasElement) { const s = w.__riddle.getState(); w.__quick.push({ type, t: Math.round(performance.now()), x: Math.round(e.clientX), y: Math.round(e.clientY), moves: s.moves.length, busy: !!s.busy }); } }, true);
          return true;
        });
        const points: { x: number; y: number }[] = [];
        let want: any = null;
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
          // The game acts as a finger lifts; a click may follow or not. Each lift is matched with the planned point it came at.
          const lifts = row.seen.filter((e: any) => e.type === 'pointerup');
          const hits = lifts.map((e: any) => points.findIndex((p) => Math.hypot(p.x - e.x, p.y - e.y) < 6));
          row.lifts = lifts.map((e: any, i: number) => `${J(cs.at[hits[i]] ?? null)} with ${e.moves} made${e.busy ? ', a move running' : ''}`);
          row.apart = lifts.slice(1).map((e: any, i: number) => e.t - lifts[i].t);
          const model: any = { moves: [], history: [rules.initialState], status: 'playing' };
          row.gone = 0;
          for (const [i, e] of lifts.entries()) {
            const st = model.history[model.history.length - 1];
            if (model.status !== 'playing' || hits[i] < 0) continue;
            const m = tapOn[cs.level](st, cs.at[hits[i]]);
            if (!m) { if (e.busy && model.history[e.moves] && tapOn[cs.level](model.history[e.moves], cs.at[hits[i]])) row.gone++; continue; }
            model.moves.push(m);
            model.history.push(rules.apply(st, m));
            model.status = rules.status(model.history[model.history.length - 1]).kind;
          }
          want = model;
          const during = lifts.filter((e: any) => e.moves === 1 && e.busy).length;
          if (hits.every((h: number) => h >= 0) && lifts[0]?.moves === 0 && during >= 2 && (!cs.gone || row.gone > 0)) break;
          log(`${tag}: try ${row.tries} proves nothing, ${J(row.lifts)}, ${J(row.apart)} ms apart; sent as ${row.sent}`);
          if (row.tries >= TRIES) throw new Error(`NOT PROVEN: in ${TRIES} tries the later taps never came as the case needs`);
          await taps.tapButton(page.getByRole('button', { name: 'Restart', exact: true }) as any, 'Restart').catch(async (e) => { log(`${tag}: Restart: ${String(e).slice(0, 200)}`); await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; }); });
          await page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.moves.length === 0 && !s.busy; }, undefined, { timeout: 30_000 });
          await sleep(1500);
          await c.waitCameraStill(page);
        }
        const now = await read();
        row.played = now.moves;
        await c.shot(`quick-L${cs.level}-${rows.length + 1}-before`);
        if (same(run(now)) !== same(want)) row.state = `FAILED: the taps made ${J(now.moves)} (${now.status}), the rules want ${J(want.moves)}; board ${J(now.history[now.history.length - 1])}`;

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
      log(`${tag}: ${row.state}; tries ${row.tries}; lifts: ${(row.lifts ?? []).join(' / ')}; taps on a gone piece ${row.gone}; played ${J(row.played)}; ${(row.apart ?? []).join(', ')} ms apart; moves back after closing: ${row.back}; ${row.sent}; ${row.seconds} s`);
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
