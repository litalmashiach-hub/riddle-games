/**
 * TEST ONLY (task MGFHu). Two small looks, by touch, with pictures:
 *  1. the star beside the total on the level map, after a win and "All levels" (it was seen hollow after Endless Jugs),
 *     how long that lasts, and what brings the gold back; beside it the way by "Back to levels", where it was right;
 *  2. whether iOS says that a mouse is there (then the rules cards of levels 15 and 24 speak of arrow keys).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../levels';
import { levelRules } from '../loss-paths';
import { PLAYERS } from '../taps/players';
import { solve } from '../../packages/engine/src/solver';
import type { ReopenCtx } from './reopen-play';
import { sleep } from './fake-page';

export async function starLook(c: Omit<ReopenCtx, 'levels' | 'rounds'>, relaunch: () => Promise<void>, waitMap: () => Promise<void>) {
  const { page, log } = c;
  const seen: any[] = [];
  const look = async (name: string) => {
    const file = await c.shot(`star-${name}`);
    const facts = await page.evaluate(() => {
      const w = window as any;
      if (!w.__keysSeen) { w.__keysSeen = []; window.addEventListener('keydown', (e) => w.__keysSeen.push(`${e.key}/${e.code}`), true); }
      const m = (q: string) => window.matchMedia(q).matches;
      return {
        anyFine: m('(any-pointer: fine)'), fine: m('(pointer: fine)'), coarse: m('(pointer: coarse)'), anyHover: m('(any-hover: hover)'), keys: w.__keysSeen.slice(),
        gradients: document.querySelectorAll('#star-gold').length, touchPoints: navigator.maxTouchPoints,
        keyLine: /Arrow keys or WASD/.test(document.body.innerText), total: Array.from(document.querySelectorAll('[role=img][aria-label]')).map((e) => e.getAttribute('aria-label')).filter((t) => /star/i.test(t ?? '')).slice(0, 2),
      };
    });
    seen.push({ name, file, ...(facts as any) });
    log(`STAR ${name}: ${JSON.stringify(facts)}`);
    writeFileSync(join(c.out, 'star-look.json'), JSON.stringify(seen, null, 1));
  };
  const go = page.getByRole('button', { name: "Let's go!" });
  const openLevel = async (n: number) => {
    const card = page.getByRole('button', { name: new RegExp(`^Level ${n}: `) });
    await card.waitFor({ state: 'attached', timeout: 60_000 });
    await page.evaluate((s) => (window as any).__appScrollTo(s, 0), { steps: (card as any).steps });
    await sleep(800);
    await card.tap();
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 180_000 });
    await sleep(1500);
  };
  const pass = async () => {
    await go.tap();
    await go.waitFor({ state: 'hidden', timeout: 30_000 });
    await c.waitCameraStill(page);
    await c.waitIdle(page);
  };
  const read = () => page.evaluate(() => { const s = (window as any).__riddle.getState(); return { h: s.history[s.history.length - 1], n: s.moves.length }; }) as Promise<any>;
  const win = async (n: number) => {
    const level = LEVELS.find((l) => l.number === n)!;
    const rules = (await levelRules(level.dir)) as any;
    const taps = c.makeTaps(level);
    const player = PLAYERS[level.id];
    await player.setup?.(taps);
    const way = solve<any, any>(rules, (await read()).h)!.moves;
    for (const [i, m] of way.entries()) {
      const now = await read();
      taps.step = i + 1;
      await player.move(taps, m, now.h, now.n);
      if (i === way.length - 1) break;
      await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length === k, i + 1, { timeout: 40_000 });
      await c.waitIdle(page);
    }
    await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 120_000 });
    await sleep(3500);
  };
  const step = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (e) {
      log(`STAR ${name} stopped: ${String(e instanceof Error ? e.message : e).slice(0, 500)}`);
      await c.shot(`star-${name}-stopped`);
      process.exitCode = 1;
      await relaunch().then(waitMap).catch(() => undefined);
    }
  };
  const toMapFromLevel = async () => { await page.getByRole('button', { name: 'Back to levels' }).tap(); await waitMap(); await sleep(2500); };

  for (const [k, n] of [[1, 2], [2, 14]]) {
    await step(`win-${k}`, async () => {
      await c.seedAndReload(LEVELS.find((l) => l.number === n)!);
      await waitMap();
      await sleep(1500);
      await look(`${k}-a-map-at-start`);
      await openLevel(n);
      await pass();
      await win(n);
      await look(`${k}-b-win-card-of-level-${n}`);
      await page.getByRole('button', { name: 'All levels', exact: true }).tap();
      await waitMap();
      await sleep(3000);
      await look(`${k}-c-map-after-all-levels-3s`);
      await sleep(20_000);
      await look(`${k}-d-map-after-all-levels-23s`);
      const { width, height } = c.backend.size();
      await c.backend.drag({ x: width * 0.3, y: height * 0.6 }, { x: width * 0.7, y: height * 0.6 }, { steps: 10, stepMs: 25, holdMs: 80 });
      await sleep(2000);
      await look(`${k}-e-after-a-swipe`);
      await openLevel(n);
      await pass();
      await toMapFromLevel();
      await look(`${k}-f-after-a-level-and-back-to-levels`);
    });
  }
  for (const n of [15, 24]) {
    await step(`keys-${n}`, async () => {
      await c.seedAndReload(LEVELS.find((l) => l.number === n)!);
      await openLevel(n);
      await look(`keys-level-${n}-rules-card`);
      await pass();
      await toMapFromLevel();
    });
  }
}
