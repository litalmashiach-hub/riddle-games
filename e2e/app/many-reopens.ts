/**
 * TEST ONLY (task WE986). The app closed and opened again many times, counted. One round for each level in turn:
 *   from the map a touch on the level's card; "Let's go!"; one to three moves by touches on the scene;
 *   CLOSED in the middle of the level and opened: the level must be there with every move, both stars and moves on the disk;
 *   "Let's go!" and Undo by touch (so a touch works after the reopen); "Back to levels" by touch;
 *   CLOSED on the map and opened: the map must be there with every star. The next round's touch on a card is the first one after it.
 * The app is closed in two ways, turn about: sent Home, then ended; or ended from the front.
 *
 * When something stops answering, the Mac looks at the iPad without the test tool (outside.ts), then a new link of the test
 * tool is set up WITHOUT starting the app anew, and the log says what it was: the game, the test tool or the Mac.
 * At the end, with `bare` above 0: that many reopens on the map with no test tool tied to the page at all.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../levels';
import { levelRules } from '../loss-paths';
import { PLAYERS } from '../taps/players';
import { sleep } from './fake-page';
import { same, type ReopenCtx } from './reopen-play';
import { disk, lookFromOutside, newCrashes, outside, procs, run, simShot, within } from './outside';

const J = JSON.stringify;
const PROGRESS = 'riddle-games:progress:v1';
const LEVEL = 'riddle-games:level:v1';
class Fault extends Error {}

export async function manyReopens(c: Omit<ReopenCtx, 'levels' | 'rounds'>, rounds: number, from: number, bare: number) {
  const { page, log } = c;
  const app = c.backend as any;
  const inApp = typeof app.terminate === 'function';
  const reopens: any[] = [];
  const faults: any[] = [];
  app.execLimitMs = 0;
  const save = () => writeFileSync(join(c.out, 'many-reopens.json'), J({ summary: sum(), faults, crashes: outside.crashes, reopens }));
  const fault = (n: number, what: string, detail: unknown = '') => {
    faults.push({ reopen: n, what, detail });
    log(`REOPEN #${n}: FAIL ${what}: ${J(detail)}`.slice(0, 2500));
    process.exitCode = 1;
  };
  const sum = () => {
    const by = (k: string) => reopens.filter((r) => r.kind === k);
    const good = (rs: any[]) => rs.filter((r) => r.good).length;
    return { closedAndOpened: reopens.length, good: good(reopens), midLevel: by('mid-level').length, midLevelGood: good(by('mid-level')), map: by('map').length, mapGood: good(by('map')), noTool: by('no tool').length, noToolGood: good(by('no tool')), stopped: reopens.filter((r) => r.stopped).length, faults: faults.length, crashReports: outside.crashes.length };
  };

  const read = () =>
    within(page.evaluate((k) => {
      // The hook keeps the last level's session after the player has left it: only the address says that one is open.
      const s = location.hash.startsWith('#/level/') ? (window as any).__riddle?.getState() : null;
      const map = !!document.querySelector('[aria-label="About and settings"]');
      const total = Array.from(document.querySelectorAll('[role=img][aria-label*="star"]')).map((e) => e.getAttribute('aria-label')).find((x) => /\d/.test(x ?? '')) ?? null;
      const hud = document.querySelector('[data-hud-panel][role=img]')?.getAttribute('aria-label') ?? null;
      return { map, total: map ? total : null, hud, stars: JSON.parse(localStorage.getItem(k) ?? '{}').stars ?? null, run: s ? { level: s.level.id, history: s.history, moves: s.moves, future: s.future, status: s.status.kind } : null, mark: (window as any).__sameLaunch ?? null };
    }, PROGRESS), 120_000, 'the page, asked what it shows') as Promise<any>;

  // Every level has stars, not all alike, so that a star gone or changed is seen.
  const stars = Object.fromEntries(LEVELS.map((l) => [l.id, 1 + (l.number % 3)]));
  const total = Object.values(stars).reduce((a, b) => a + b, 0);
  await page.evaluate(async ([k, lk, s]) => {
    const text = JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), stars: s });
    localStorage.setItem(k, text);
    localStorage.setItem(lk, '');
    const p = (window as any).Capacitor?.Plugins?.Preferences;
    if (p) { await p.set({ key: k, value: text }); await p.set({ key: lk, value: '' }); }
    history.replaceState(null, '', location.pathname);
    return true;
  }, [PROGRESS, LEVEL, stars] as const);
  // The game holds its old progress in memory: only a new start reads the seeded one.
  const start = async () => {
    if (inApp) {
      await app.terminate(c.bundleId);
      await sleep(2000);
      await app.activate(c.bundleId);
      await sleep(4000);
      await app.toWebview();
    } else await app.page.goto(app.url);
    await page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]') || !!(window as any).__riddle, undefined, { timeout: 180_000 });
  };
  await sleep(2000);
  await start();
  const seeded = await read();
  if (same(seeded.stars) !== same(stars)) throw new Error(`the seeded stars did not stay: ${J(seeded.stars)}`);
  log(`REOPEN: ${total} of 105 stars seeded in every level; the map says "${seeded.total}"; on the disk ${J(await disk())}`);

  /** Something didn't answer: who was it? Leaves the app running as it is, and gives the run a link again. */
  const whoStopped = async (rec: any, before: any, e: unknown) => {
    rec.stopped = String(e instanceof Error ? e.message : e).slice(0, 400);
    log(`REOPEN #${rec.n}: STOPPED: ${rec.stopped}`);
    rec.outside = await lookFromOutside(`reopen-${rec.n}`);
    const last = rec.outside[rec.outside.length - 1];
    const noPicture = rec.outside.filter((o: any) => !o.shot).length;
    try {
      const t = Date.now();
      await within(app.newLink(), 12 * 60_000, 'a new link of the test tool, the app left as it was');
      const now = await read();
      const p = await procs();
      rec.after = { newLinkMs: Date.now() - t, app: p.app, web: p.web, map: now.map, level: now.run?.level ?? null, moves: now.run?.moves.length ?? null, starsWhole: same(now.stars) === same(stars) };
      const alive = now.map || !!now.run;
      rec.verdict = !alive ? 'THE GAME: its page answers a new link but shows neither map nor level'
        : p.app !== before.app ? 'the app was started anew by the new link: not settled, see the pictures'
          : p.web !== before.web ? "the page's process was replaced and the app loaded the page again by itself; the tool's old link was dead"
            : 'the test tool: the same app and page processes answer a new link';
      if (!rec.after.starsWhole) fault(rec.n, 'stars differ after the stop', now.stars);
    } catch (x) {
      rec.verdict = noPicture >= 3 ? 'the Mac: its own screenshot tool did not answer either' : 'NOT ANSWERING to a new link either: see the pictures';
      rec.newLinkError = String(x).slice(0, 400);
      // The tool's own server is ended (ios-play.sh starts it again), then a new session, which starts the app anew.
      await run('pkill', ['-f', 'node_modules/.bin/appium'], 30_000);
      await sleep(20_000);
      await within(app.restartSession(), 20 * 60_000, 'a new session').catch((y: unknown) => log(`REOPEN #${rec.n}: a new session failed too: ${String(y).slice(0, 200)}`));
    }
    log(`REOPEN #${rec.n}: VERDICT ${rec.verdict}; ${J(rec.after ?? rec.newLinkError)}; last look from outside ${J({ app: last.app, web: last.web, load: last.load, shot: last.shot })}`);
    save();
  };

  const closeAndOpen = async (kind: 'mid-level' | 'map', level: any, left: any) => {
    const rec: any = { n: reopens.length + 1, kind, level: level.number, how: reopens.length % 4 < 2 ? 'home, then ended' : 'ended from the front', good: false };
    reopens.push(rec);
    const t0 = Date.now();
    let now: any = null;
    let p: any = null;
    try {
      const id = `${rec.n}-${Date.now()}`;
      await within(page.evaluate((m) => { (window as any).__sameLaunch = m; return true; }, id), 120_000, 'the page before the close');
      if (inApp) {
        if (rec.how === 'home, then ended') {
          await within(app.driver.execute('mobile: backgroundApp', { seconds: -1 }), 240_000, 'Home');
          await sleep(1500);
        }
        await within(app.terminate(c.bundleId), 240_000, 'ending the app');
        rec.disk = await disk();
        const gone = await procs();
        if (gone.app !== '-') fault(rec.n, 'the app still ran after it was ended', gone);
        const t = Date.now();
        await within(app.activate(c.bundleId), 240_000, 'opening the app');
        rec.openCallMs = Date.now() - t;
        p = await procs();
        await within(app.toWebview(150_000), 200_000, 'the tool finding the page after the opening');
        rec.pageAfterMs = Date.now() - t;
      } else await app.page.goto(app.url);
      await within(page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]') || !!(window as any).__riddle, undefined, { timeout: 120_000 }), 180_000, 'the map or the level after the opening');
      rec.upAfterMs = Date.now() - t0;
      now = await read();
    } catch (e) {
      if (!inApp) throw e;
      await whoStopped(rec, p ?? { app: '?', web: '?' }, e);
      now = await read().catch(() => null);
      if (!now) return rec;
    }
    newCrashes();
    const q = await procs();
    rec.app = q.app; rec.web = q.web; rec.load = q.load;
    if (p && !rec.stopped && (p.app !== q.app || (p.web && p.web !== q.web))) log(`REOPEN #${rec.n}: processes changed while it opened: ${J(p)} to ${J(q)}`);
    rec.shot = await simShot(`reopen-${String(rec.n).padStart(3, '0')}-${kind === 'map' ? 'map' : `L${level.number}`}`);
    // What came back.
    const wrong: string[] = [];
    if (now.mark !== null) wrong.push('the page is the old one: the app was not closed');
    if (same(now.stars) !== same(stars)) { wrong.push('stars'); fault(rec.n, 'STARS LOST OR CHANGED', now.stars); }
    if (rec.disk) for (const side of ['copy', 'page']) if (same(rec.disk[side]?.progress) !== same(stars)) { wrong.push(`stars on the disk (${side})`); log(`REOPEN #${rec.n}: on the disk while closed, "${side}" held ${J(rec.disk[side] ?? rec.disk)}`); }
    if (kind === 'map') {
      if (!now.map || now.run) { wrong.push('not on the map'); fault(rec.n, 'did not open on the map', { map: now.map, level: now.run?.level }); }
      else if (!String(now.total).includes(String(total))) { wrong.push('total'); fault(rec.n, "the map's total", now.total); }
    } else {
      const want = same({ level: left.run.level, history: left.run.history, moves: left.run.moves, future: left.run.future, status: left.run.status });
      if (same(now.run) !== want) { wrong.push('moves'); fault(rec.n, 'MOVES LOST: the level did not come back as it was left', { had: left.run.moves, back: now.run?.moves ?? null, map: now.map }); }
    }
    rec.good = wrong.length === 0;
    rec.wrong = wrong;
    rec.seconds = Math.round((Date.now() - t0) / 1000);
    log(`REOPEN #${rec.n} ${kind}, level ${level.number}, ${rec.how}: ${rec.good ? 'ok' : `NOT RIGHT (${wrong.join(', ')})`}${rec.stopped ? ', after a stop' : ''}; ${kind === 'map' ? `map with ${now.total}` : `${now.run?.moves.length} moves back`}; page after ${rec.pageAfterMs} ms, ${rec.seconds} s in all; load ${rec.load}`);
    appendFileSync(join(c.out, 'many-reopens.jsonl'), J(rec) + '\n');
    save();
    return rec;
  };

  /** One touch on a button, and what the page got of it if nothing followed. Touched again at most twice. */
  const press = async (name: string, exact: boolean, done: () => Promise<boolean>, n: number) => {
    const b = page.getByRole('button', { name, exact });
    for (let k = 1; k <= 3; k++) {
      const since = await within(page.evaluate(() => Date.now()), 120_000, `the page before "${name}"`);
      await within(b.tap(), 240_000, `a touch on "${name}"`);
      const end = Date.now() + 30_000;
      while (Date.now() < end) { if (await within(done(), 120_000, `the page after "${name}"`)) { return k; } await sleep(300); }
      const got = await page.evaluate((t) => ((window as any).__appEvents ?? []).filter((x: any) => x.t >= t).map((x: any) => `${x.type}@${x.t - t}:${x.on}(${x.x},${x.y})`).join(' '), since);
      // What lay under the finger when the page got it: the game's own "can't be shown" card can come up while a slow Mac stands still.
      const under = await page.evaluate((t) => JSON.stringify({ under: ((window as any).__appUnder ?? []).filter((x: any) => x.t >= t).map((x: any) => ({ type: x.type, on: x.on, x: x.x, y: x.y })), sceneCard: !!document.querySelector('[role=alertdialog]') }), since).catch((x: unknown) => String(x));
      log(`REOPEN after #${n}: under the finger then: ${under}`);
      const click = / click@|^click@/.test(got);
      log(`REOPEN after #${n}: touch ${k} on "${name}" did nothing in 30 s; the page got: ${got || 'nothing'}`);
      if (click) fault(n, `LOST TAP: the page got the click on "${name}" and nothing followed`, `${got}; under the finger ${under}`);
      else faults.push({ reopen: n, what: `the simulator: the page never got a whole touch on "${name}"`, detail: got });
      await simShot(`after-${n}-${name.replace(/\W+/g, '-')}-nothing-${k}`);
    }
    throw new Fault(`"${name}" did nothing at three touches`);
  };

  /** From the rules card into the level, at rest. */
  const intoLevel = async (n: number) => {
    const go = page.getByRole('button', { name: "Let's go!" });
    await within(go.waitFor({ state: 'visible', timeout: 180_000 }), 240_000, 'the rules card');
    await within(page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 180_000 }), 240_000, 'the scene');
    await sleep(800);
    await press("Let's go!", false, async () => !(await go.isVisible()), n);
    await within(c.waitCameraStill(page), 120_000, 'the camera at rest');
    await within(c.waitIdle(page), 120_000, 'the level at rest');
  };

  for (let i = from; i < from + rounds; i++) {
    const level = LEVELS[i % LEVELS.length];
    const n0 = reopens.length;
    mem(`round ${i + 1}`);
    try {
      const rules = (await levelRules(level.dir)) as any;
      const taps = c.makeTaps(level);
      const player = PLAYERS[level.id];
      const card = page.getByRole('button', { name: new RegExp(`^Level ${level.number}: `) });
      await within(card.waitFor({ state: 'attached', timeout: 60_000 }), 90_000, 'the card on the map');
      const b = await card.boundingBox();
      const { width, height } = c.backend.size();
      if (!b || b.x < 0 || b.y < 0 || b.x + b.width > width || b.y + b.height > height) {
        await page.evaluate((s) => (window as any).__appScrollTo(s, 0), { steps: (card as any).steps });
        await sleep(700);
      }
      await within(card.tap(), 400_000, 'a touch on the card');
      await within(page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, level.id, { timeout: 180_000 }), 240_000, 'the level opening');
      await intoLevel(n0);
      await player.setup?.(taps);
      const want = Math.min(1 + (i % 3), Math.max(1, level.moves.length - 1));
      for (let k = 0; k < want; k++) {
        const now = await read();
        taps.step = k + 1;
        await within(player.move(taps, level.moves[k], now.run.history[now.run.history.length - 1], k), 300_000, `move ${k + 1}`);
        await within(page.waitForFunction((m) => (window as any).__riddle.getState().moves.length === m, k + 1, { timeout: 60_000 }), 90_000, `move ${k + 1} being counted`);
        // The last move is not waited out: a player may leave while it still runs.
        if (k < want - 1) await within(c.waitIdle(page), 120_000, 'the move coming to rest');
      }
      const left = await read();
      if (rules.status(left.run.history[left.run.history.length - 1]).kind !== 'playing') throw new Error('the level was over before the close');
      await closeAndOpen('mid-level', level, left);
      if (!(await read()).run) throw new Error('no level to go on with after the reopen');
      const n1 = reopens.length;
      await intoLevel(n1);
      const undo = await press('Undo', true, async () => (await read()).run?.moves.length === want - 1, n1);
      await within(c.waitIdle(page), 120_000, 'the Undo coming to rest');
      const back = await press('Back to levels', false, async () => { const s = await read(); return s.map && !s.run; }, n1);
      reopens[n1 - 1].touches = { undo, back };
      await sleep(i % 2 ? 300 : 1500);
      await closeAndOpen('map', level, null);
    } catch (e) {
      const what = String(e instanceof Error ? e.message : e).slice(0, 500);
      log(`REOPEN round ${i + 1}, level ${level.number}: ROUND STOPPED: ${what}`);
      await simShot(`round-${i + 1}-stopped`);
      faults.push({ reopen: reopens.length, round: i + 1, level: level.number, what: `round stopped: ${what}` });
      if (inApp) {
        // The app as it is: does it answer a new link? Then a new start, on the map, for the next round.
        const rec: any = { n: reopens.length, between: `after reopen ${reopens.length}` };
        const seen = reopens.filter((r) => r.app).pop();
        await whoStopped(rec, seen ? { app: seen.app, web: seen.web } : await procs(), e);
        faults[faults.length - 1].verdict = rec.verdict;
      }
      try {
        await page.evaluate(async (k) => { localStorage.setItem(k, ''); const p = (window as any).Capacitor?.Plugins?.Preferences; if (p) await p.set({ key: k, value: '' }); history.replaceState(null, '', location.pathname); return true; }, LEVEL);
        await start();
      } catch (x) { log(`REOPEN: could not start anew for the next round: ${String(x).slice(0, 300)}`); }
    }
    log(`REOPEN so far: ${J(sum())}`);
  }

  if (bare > 0 && inApp) {
    // No test tool at all: its session is ended (the app is started and ended by the Mac), so no Web Inspector link is there.
    mem('no tool');
    await Promise.race([app.driver.deleteSession().catch((e: unknown) => log(`deleteSession: ${String(e).slice(0, 200)}`)), sleep(60_000)]);
    for (let i = 1; i <= bare; i++) {
      const rec: any = { n: reopens.length + 1, kind: 'no tool', how: 'ended by the Mac', good: false };
      reopens.push(rec);
      const a = await run('xcrun', ['simctl', 'terminate', outside.udid, c.bundleId], 120_000);
      await sleep(1500);
      rec.disk = await disk();
      const t = Date.now();
      const b = await run('xcrun', ['simctl', 'launch', outside.udid, c.bundleId], 180_000);
      rec.openCallMs = Date.now() - t;
      await sleep(6000);
      const p = await procs();
      await sleep(9000);
      const q = await procs();
      rec.shot = await simShot(`bare-${String(i).padStart(3, '0')}`);
      newCrashes();
      rec.app = q.app; rec.web = q.web; rec.load = q.load;
      rec.wrong = [];
      if (!b.ok) rec.wrong.push(`the Mac could not open it: ${b.text}`);
      if (q.app === '-' || p.app !== q.app) rec.wrong.push(`app process ${p.app}, then ${q.app}`);
      if (!q.web || (p.web && p.web !== q.web)) rec.wrong.push(`page process ${p.web || 'none'}, then ${q.web || 'none'}`);
      for (const side of ['copy', 'page']) if (same(rec.disk?.[side]?.progress) !== same(stars)) rec.wrong.push(`stars on the disk (${side})`);
      rec.good = rec.wrong.length === 0;
      log(`REOPEN #${rec.n} no tool ${i} of ${bare}: ${rec.good ? 'ok so far (the picture says whether the map is there)' : `NOT RIGHT: ${J(rec.wrong)}`}; app ${q.app}, page ${q.web}, load ${q.load}${a.ok ? '' : `; ending it: ${a.text}`}`);
      appendFileSync(join(c.out, 'many-reopens.jsonl'), J(rec) + '\n');
      save();
    }
    // A last look by the tool, the app left as it is, and a touch.
    try {
      await within(app.newLink(), 12 * 60_000, 'the tool coming back');
      const now = await read();
      log(`REOPEN after the ones with no tool: map ${now.map}, "${now.total}", stars whole ${same(now.stars) === same(stars)}`);
      const card = page.getByRole('button', { name: /^Level 1: / });
      await page.evaluate((s) => (window as any).__appScrollTo(s, 0), { steps: (card as any).steps });
      await sleep(700);
      await card.tap();
      await page.waitForFunction(() => !!(window as any).__riddle, undefined, { timeout: 180_000 });
      log('REOPEN after the ones with no tool: a touch opened level 1');
    } catch (e) { fault(reopens.length, 'after the reopens with no tool', String(e).slice(0, 300)); }
  }
  save();
  log(`REOPEN all counted: ${J(sum())}`);
  log(`REOPEN faults: ${J(faults)}`.slice(0, 6000));
}

const mem = (where: string) => { const m = (globalThis as any).__mem; if (m) m.where = where; };
