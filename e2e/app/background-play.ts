/**
 * TEST ONLY (task MGFHu). The app sent to the background in the middle of a puzzle and brought back, the app not ended.
 * Every move is a real touch. For each round "<level>:<seconds>[:mid]":
 *   the level is opened from the map by touch and played by taps to about its middle; Home is pressed, once the last move
 *   has come to rest, or with "mid" straight after it was counted, while it still moves; after <seconds> the app comes
 *   back; the page must be the same one (not loaded anew), the run whole, the 3D scene still drawn frame by frame; then the
 *   level is won by taps from there and its stars are saved. A failed check sets the exit status to 1.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../levels';
import { levelRules } from '../loss-paths';
import { PLAYERS } from '../taps/players';
import { solve } from '../../packages/engine/src/solver';
import { same, type ReopenCtx } from './reopen-play';
import { sleep } from './fake-page';

export async function backgroundPlay(c: Omit<ReopenCtx, 'levels' | 'rounds'>, rounds: string[]) {
  const { page, log } = c;
  const app = c.backend as any;
  const inApp = typeof app.terminate === 'function';
  const all: any[] = [];
  const read = () =>
    page.evaluate(() => {
      const r = (window as any).__riddle;
      if (!r) return null;
      const s = r.getState();
      return { level: s.level.id as string, history: s.history, moves: s.moves, future: s.future, status: s.status.kind as string };
    }) as Promise<any>;
  /** Is the scene alive: its context there, and frames asked for by the page coming? */
  const scene = async () => {
    await page.evaluate(() => { const w = window as any; w.__bgFrames = 0; const f = () => { w.__bgFrames++; if (w.__bgFrames < 100000) requestAnimationFrame(f); }; requestAnimationFrame(f); return true; });
    await sleep(3000);
    return page.evaluate(() => {
      const cv = document.querySelector('canvas') as HTMLCanvasElement | null;
      const gl = (cv?.getContext('webgl2') || cv?.getContext('webgl')) as WebGLRenderingContext | null;
      const frames = (window as any).__bgFrames; (window as any).__bgFrames = 1e9;
      return { lost: gl ? gl.isContextLost() : 'no context', framesIn3s: frames, errorCard: /didn't draw the 3D scene/.test(document.body.innerText), visible: document.visibilityState };
    }) as Promise<any>;
  };
  for (const spec of rounds) {
    const [n, seconds] = spec.split(':').map(Number);
    const mid = spec.endsWith(':mid');
    const level = LEVELS.find((l) => l.number === n)!;
    const rules = (await levelRules(level.dir)) as any;
    const tag = `L${String(n).padStart(2, '0')} ${seconds}s${mid ? ' mid-move' : ''}`;
    const name = `background-L${String(n).padStart(2, '0')}-${seconds}s`;
    const res: any = { spec, checks: [], state: '' };
    all.push(res);
    const check = (what: string, ok: boolean, detail: unknown = '') => {
      res.checks.push({ what, ok, detail });
      log(`BACKGROUND ${tag}: ${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: ${JSON.stringify(detail)}`}`.slice(0, 2000));
      if (!ok) process.exitCode = 1;
      return ok;
    };
    try {
      const taps = c.makeTaps(level);
      const player = PLAYERS[level.id];
      await c.seedAndReload(level);
      const card = page.getByRole('button', { name: new RegExp(`^Level ${n}: `) });
      await card.waitFor({ state: 'attached', timeout: 60_000 });
      await page.evaluate((s) => (window as any).__appScrollTo(s, 0), { steps: (card as any).steps });
      await sleep(800);
      await card.tap();
      const go = page.getByRole('button', { name: "Let's go!" });
      await go.waitFor({ state: 'visible', timeout: 180_000 });
      await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 180_000 });
      await sleep(1500);
      await go.tap();
      await go.waitFor({ state: 'hidden', timeout: 30_000 });
      await c.waitCameraStill(page);
      await c.waitIdle(page);
      await player.setup?.(taps);
      const play = async (move: any, last = false, rest = true) => {
        const now = await read();
        const i = now.moves.length;
        taps.step = i + 1;
        await player.move(taps, move, now.history[now.history.length - 1], i);
        if (last) return;
        await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length === k, i + 1, { timeout: 40_000 });
        if (rest) await c.waitIdle(page);
      };
      const start = await read();
      const way = solve<any, any>(rules, start.history[start.history.length - 1])!.moves;
      const half = Math.max(1, Math.floor(way.length / 2));
      for (let i = 0; i < half; i++) await play(way[i], false, !(mid && i === half - 1));
      const left = await read();
      if (!mid) await c.shot(`${name}-1-before`);
      const id = `${spec}-${Date.now()}`;
      await page.evaluate((m) => { (window as any).__samePage = m; return true; }, id);
      if (inApp) {
        const t = Date.now();
        await app.driver.execute('mobile: backgroundApp', { seconds: -1 });
        await sleep(2000);
        const st = await app.driver.execute('mobile: queryAppState', { bundleId: c.bundleId });
        check('the app is in the background', Number(st) === 2 || Number(st) === 3, `app state ${st}`);
        await sleep(Math.max(0, seconds * 1000 - 2000));
        await app.activate(c.bundleId);
        res.awaySeconds = Math.round((Date.now() - t) / 100) / 10;
        await sleep(1000);
        await c.shot(`${name}-2-back-after-1s`);
        await app.toWebview();
      } else await sleep(seconds * 1000);
      check('the page is the same one, not loaded anew', (await page.evaluate(() => (window as any).__samePage ?? null)) === id);
      await c.waitIdle(page);
      const back = await read();
      check(`the run is whole (${left.moves.length} moves)`, same(back) === same(left), { had: left.moves, has: back?.moves });
      const sc = await scene();
      check('the 3D scene is alive', sc.lost === false && !sc.errorCard && sc.framesIn3s > 3 && sc.visible === 'visible', sc);
      res.scene = sc;
      await c.shot(`${name}-3-back`);
      await player.setup?.(taps);
      const rest = solve<any, any>(rules, back.history[back.history.length - 1])!.moves;
      for (const [i, m] of rest.entries()) await play(m, i === rest.length - 1);
      await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 120_000 });
      const end = await read();
      const stars = await page.evaluate((x) => JSON.parse(localStorage.getItem('riddle-games:progress:v1') ?? '{}').stars?.[x] ?? null, level.id);
      check(`won by taps after coming back, ${end.moves.length} moves, stars ${stars}`, end.status === 'won' && Number(stars) >= 1, { status: end.status, stars });
      await c.shot(`${name}-4-won`);
      const faults: any = await page.evaluate(() => ({ ...(window as any).__appFaults }));
      check('no page or console errors', !(faults.pageErrors?.length || faults.consoleErrors?.length), faults);
      res.state = res.checks.every((x: any) => x.ok) ? 'passed' : 'FAILED';
    } catch (e) {
      res.state = `STOPPED: ${String(e instanceof Error ? e.message : e).slice(0, 700)}`;
      process.exitCode = 1;
      await c.shot(`${name}-stopped`);
    }
    log(`BACKGROUND ${tag}: ${res.state}`);
    writeFileSync(join(c.out, 'background-play.json'), JSON.stringify(all, null, 1));
  }
}
