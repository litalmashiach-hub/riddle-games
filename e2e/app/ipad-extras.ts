/**
 * TEST ONLY (branch test/qa-ipad-launch-7A8BJ, never for merging). The looks of the iPad play that are not one of
 * the 35 levels' wins. Every press is a real touch; the run's scripts only read the page and the scene, apart from
 * the text size (set on the simulator by `simctl ui`, as Settings would; in local Chromium by a style on the probe).
 *
 *   ending       level 35 won again by taps, its card's "Play Endless Jugs" tapped, two Endless riddles won by taps,
 *                then Endless opened from the map's own card
 *   loss         level 31 lost so that one Undo can't save it (the card must lead with Restart), then Restart;
 *                the HD switch tapped off and on in that level
 *   large-text   the simulator's largest accessibility text: the map, then levels 8, 17 and 29: rules card, a hint
 *                measured against what it names (the sums of e2e/tests/hint-names-in-view.spec.ts), level 8 won
 *   fresh        Reset progress by taps in About, a cold start, level 1's first-play guide and the first tap on
 *                the wolf; then again with an early loss (Undo leads), Undo, and the guide after it
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { placeNames } from '../../apps/web/src/placeNames';
import { LEVELS, type LevelCase } from '../levels';
import { PLAYERS } from '../taps/players';
import { TapFault, type Taps } from '../taps/harness';
import { sleep, type Backend, type FakePage } from './fake-page';
import type { SpeechWatch } from './speech-watch';
import { lossPath, levelRules } from '../loss-paths';

interface Ctx {
  page: FakePage;
  backend: Backend;
  run: { reload(): Promise<void>; relaunch(): Promise<void>; launchWith?(argv: string[]): Promise<void> };
  device: string;
  out: string;
  shot(name: string): Promise<string>;
  look(name: string): Promise<string>;
  log(s: string): void;
  waitMap(timeout?: number): Promise<void>;
  makeTaps(level: LevelCase): Taps;
  waitIdle(page: FakePage, timeout?: number): Promise<void>;
  waitCameraStill(page: FakePage, quietMs?: number, timeout?: number): Promise<void>;
  /** The simulator's id, when the backend is Appium on a Mac. */
  udid?: string;
  only?: string[];
  /** The levels looked at in the largest text (default 8, 17, 29). */
  largeLevels?: number[];
  /** TEST ONLY (task 5DM4Z): the speech watch, told which step is on. */
  speech?: SpeechWatch;
}

const PROGRESS_KEY = 'riddle-games:progress:v1';

export async function ipadExtras(c: Ctx) {
  const { page, backend, log } = c;
  const found: Record<string, unknown> = {};
  const save = () => writeFileSync(join(c.out, 'ipad-extras.json'), JSON.stringify(found, null, 1));
  const size = backend.size();

  const faults = async () =>
    page.evaluate(() => {
      const a = (window as any).__appFaults;
      const copy = { pageErrors: [...a.pageErrors], consoleErrors: [...a.consoleErrors], outsideRequests: [...a.outsideRequests] };
      a.pageErrors.length = 0;
      a.consoleErrors.length = 0;
      a.outsideRequests.length = 0;
      return copy;
    });

  const step = async (name: string, fn: () => Promise<unknown>) => {
    if (c.only && !c.only.includes(name)) return;
    c.speech?.setLevel(`X-${name}`);
    log(`ipad-extras: ${name}`);
    const t0 = Date.now();
    try {
      found[name] = await fn();
    } catch (e) {
      found[name] = { ...(found[name] as object | undefined), error: String(e instanceof Error ? e.message : e).slice(0, 900) };
      log(`ipad-extras: ${name} FAILED: ${e instanceof Error ? e.stack : e}`);
      await c.shot(`X-${name}-error`);
      try {
        await c.run.relaunch();
        await c.waitMap();
      } catch (e2) {
        log(`ipad-extras: relaunch failed: ${e2}`);
      }
    }
    try {
      (found[name] as any).faults = await faults();
      (found[name] as any).seconds = Math.round((Date.now() - t0) / 1000);
    } catch {
      /* the next step will say */
    }
    log(`ipad-extras: ${name} done: ${JSON.stringify(found[name]).slice(0, 3000)}`);
    save();
  };

  /** Back to the level map by the touches a player has: the win card's "All levels", the top bar's house. */
  const toMap = async () => {
    for (let i = 0; i < 4; i++) {
      if (await page.evaluate(() => { const cog = document.querySelector('button[aria-label="About and settings"]'); return !!cog && cog.getBoundingClientRect().width > 0 && !Array.from(document.querySelectorAll('h1, h2')).some((h) => /About & settings/.test(h.textContent ?? '') && h.getBoundingClientRect().width > 0); })) break;
      const all = page.getByRole('button', { name: 'All levels', exact: true });
      const back = page.getByRole('button', { name: 'Back to levels' });
      // A rules card or a loss card lies over the top bar: close it first, as a player would.
      const go = page.getByRole('button', { name: "Let's go!" });
      const lost = page.getByRole('heading', { name: 'Oh no!' });
      if (await go.isVisible()) {
        await go.tap();
        await sleep(2000);
      } else if (await lost.isVisible()) {
        await page.getByRole('button', { name: 'Undo' }).first().tap();
        await sleep(2500);
      }
      if (await all.isVisible()) await all.tap();
      else if (await back.isVisible()) await back.tap();
      await sleep(2500);
    }
    await c.waitMap(60_000);
    await sleep(1200);
  };

  /** All stars, as after the play-through, should a level have been left unwon there (said in the log). */
  const seedAll = async () => {
    const missing = await page.evaluate(
      ([key, ids]) => {
        const now = JSON.parse(localStorage.getItem(key) ?? '{"stars":{}}');
        const miss = ids.filter((id) => !(now.stars?.[id] > 0));
        if (miss.length) {
          now.stars = { ...(now.stars ?? {}) };
          for (const id of miss) now.stars[id] = 3;
          localStorage.setItem(key, JSON.stringify(now));
          localStorage.removeItem('riddle-games:level:v1');
        }
        return miss;
      },
      [PROGRESS_KEY, LEVELS.map((l) => l.id)] as const,
    );
    if (missing.length) {
      log(`ipad-extras: stars seeded by the run for levels left unwon: ${missing.join(', ')}`);
      await c.run.reload();
      await c.waitMap();
    }
    return missing;
  };

  const tapInto = async (what: 'level' | 'endless', n = 0) => {
    const card = what === 'endless' ? page.locator('[data-testid="endless-card"]') : page.getByRole('button', { name: new RegExp(`^Level ${n}: `) });
    await card.waitFor({ state: 'attached', timeout: 30_000 });
    const box = await card.boundingBox();
    const inView = !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height;
    if (!inView) await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
    await sleep(900);
    await card.tap();
    return inView ? 'its card on the map' : 'its card on the map (scrolled into view by the run)';
  };

  /** Waits for a rules card with "Let's go!" over a scene that is drawn, for the level or riddle with this id. */
  const waitRules = async (id: string, timeout = 180_000) => {
    await page.waitForFunction(
      (want) => {
        const go = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0);
        const mark = Array.from(document.querySelectorAll('[role=status][aria-label="Loading level"]')).find((e) => e.getBoundingClientRect().width > 0);
        return !!go && !mark && !!(window as any).__taps?.ready() && (window as any).__riddle?.getState().level.id === want;
      },
      id,
      { timeout },
    );
    await sleep(1500);
  };

  /** "Let's go!" by a touch; says how many touches it took. Then the scene at rest. */
  const letsGo = async () => {
    const go = page.getByRole('button', { name: "Let's go!" });
    const gb = await go.boundingBox();
    const inView = !!gb && gb.x >= 0 && gb.y >= 0 && gb.x + gb.width <= size.width && gb.y + gb.height <= size.height;
    let touches = 0;
    for (let n = 1; n <= 3; n++) {
      touches = n;
      await go.tap();
      try {
        await go.waitFor({ state: 'hidden', timeout: 30_000 });
        break;
      } catch {
        log(`ipad-extras: rules card still up 30 s after touch ${n} on "Let's go!"`);
        if (n === 3) throw new Error(`"Let's go!" did not close the rules card after three touches`);
      }
    }
    const at = Date.now();
    await page.waitForFunction(() => (window as any).__taps.ready(), undefined, { timeout: 60_000 });
    return { touches, inView, at, box: gb && [Math.round(gb.x), Math.round(gb.y), Math.round(gb.width), Math.round(gb.height)] };
  };
  const settle = async () => {
    await c.waitCameraStill(page);
    await c.waitIdle(page);
  };

  /** Plays moves by taps with the level's own real-tap player. Returns how many the game took, and a fault if one came. */
  const playByTaps = async (level: LevelCase, playerId: string, moves: unknown[], taps: Taps, opts: { untilEnd?: boolean; from?: number } = {}) => {
    const player = PLAYERS[playerId];
    let made = 0;
    try {
      if (!opts.from) await player.setup?.(taps);
      made = opts.from ?? 0;
      for (const [i, move] of moves.entries()) {
        if (i < (opts.from ?? 0)) continue;
        taps.step = i + 1;
        const before = await taps.snapshot();
        if (before.moves.length !== i) throw new TapFault('wrong-move', i + 1, `${before.moves.length} moves made before step ${i + 1}`);
        await player.move(taps, move, before.state, i);
        try {
          await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 30_000 });
        } catch {
          throw new TapFault('no-move', i + 1, `no move followed the touches for ${JSON.stringify(move)}. Last touch: ${taps.lastTouch()}`);
        }
        const after = await page.evaluate(
          ([prev, want]) => {
            const s = (window as any).__riddle.getState();
            const ru = s.level.rules;
            return { count: s.moves.length, played: s.moves[s.moves.length - 1], same: ru.key(s.history[s.history.length - 1]) === ru.key(ru.apply(prev, want)) };
          },
          [before.state, move] as const,
        );
        if (after.count !== i + 1 || !after.same) throw new TapFault('wrong-move', i + 1, `aimed at ${JSON.stringify(move)}, the game played ${JSON.stringify(after.played)}. Last touch: ${taps.lastTouch()}`);
        made = i + 1;
        if (i < moves.length - 1 || !opts.untilEnd) await c.waitIdle(page);
      }
      return { made, of: moves.length, touches: taps.log.length, fault: null as null | string };
    } catch (e) {
      if (!(e instanceof TapFault)) throw e;
      const events = await page.evaluate(() => (window as any).__appEvents?.slice(-40) ?? null).catch((x: unknown) => String(x));
      log(`ipad-extras: tap fault in ${level.id} at step ${e.step} (${e.kind}): ${e.detail}; page events before it: ${JSON.stringify(events)}`);
      await c.shot(`X-${level.id}-tap-fault-step-${e.step}`);
      return { made, of: moves.length, touches: taps.log.length, fault: `${e.kind} at step ${e.step}: ${e.detail}` };
    }
  };

  /** The card that is up (win, loss, rules): its words and its buttons in the order they are laid out. */
  const cardNow = () =>
    page.evaluate(() => {
      const shown = (e: Element) => {
        const r = e.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== 'hidden';
      };
      const d = Array.from(document.querySelectorAll('[role=dialog], [role=alertdialog]')).filter(shown).pop() as HTMLElement | undefined;
      if (!d) return null;
      const r = d.getBoundingClientRect();
      const buttons = Array.from(d.querySelectorAll('button'))
        .filter(shown)
        .map((b) => {
          const q = b.getBoundingClientRect();
          return { name: (b.getAttribute('aria-label') ?? b.textContent ?? '').trim(), gold: /amber|gold|yellow/.test(b.className), box: [Math.round(q.x), Math.round(q.y), Math.round(q.width), Math.round(q.height)], inScreen: q.left >= 0 && q.top >= 0 && q.right <= innerWidth && q.bottom <= innerHeight };
        });
      return { label: d.getAttribute('aria-label'), text: d.innerText.replace(/\s+/g, ' ').trim().slice(0, 700), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], screen: [innerWidth, innerHeight], buttons };
    });

  const sessionNow = () =>
    page.evaluate(() => {
      const s = (window as any).__riddle?.getState();
      return s ? { id: s.level.id, number: s.level.number, kind: s.status.kind, moves: s.moves.length, hints: s.hintsUsed, busy: !!s.busy } : null;
    });
  const guideNow = () =>
    page.evaluate(() => {
      const g = document.querySelector('[data-testid="first-play-guide"]') as HTMLElement | null;
      if (!g) return null;
      const say = g.querySelector('[data-testid="first-play-guide-say"]') as HTMLElement | null;
      const r = (say ?? g).getBoundingClientRect();
      return { say: say?.textContent ?? g.innerText, box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] };
    });
  const mapNow = () =>
    page.evaluate((key) => {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{"stars":{}}');
      const header = Array.from(document.querySelectorAll('header span, span')).map((s) => s.textContent?.trim() ?? '').find((t) => /^\d+ \/ \d+$/.test(t)) ?? null;
      const e = document.querySelector('[data-testid="endless-card"]');
      const r = e?.getBoundingClientRect();
      return { header, starsSaved: Object.values(saved.stars ?? {}).reduce((a: number, b: any) => a + Number(b), 0), solved: Object.keys(saved.stars ?? {}).length, endlessCard: r ? { inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, name: e!.getAttribute('aria-label') } : null };
    }, PROGRESS_KEY);

  // ---- 1. The ending, and Endless Jugs ----
  await step('ending', async () => {
    const o: any = {};
    found.ending = o;
    await toMap();
    o.seeded = await seedAll();
    const level = LEVELS.find((l) => l.number === 35)!;
    o.openedBy = await tapInto('level', 35);
    await waitRules(level.id);
    o.letsGo = await letsGo();
    await settle();
    const taps = c.makeTaps(level);
    o.level35 = await playByTaps(level, level.id, level.moves, taps, { untilEnd: true });
    await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
    await sleep(2500);
    o.level35.shot = await c.look('X-ending-1-level-35-win-card');
    o.level35.card = await cardNow();
    const toEndless = page.getByRole('button', { name: /Endless Jugs/ });
    o.endlessButton = await toEndless.isVisible();
    if (!o.endlessButton) throw new Error(`level 35's win card has no button to Endless Jugs: ${JSON.stringify(o.level35.card)}`);
    await toEndless.tap();
    o.riddles = [];
    for (let n = 1; n <= 2; n++) {
      await waitRules('endless-jugs');
      const r: any = { n };
      o.riddles.push(r);
      r.rules = await cardNow();
      r.rulesShot = await c.look(`X-ending-${n * 2}-endless-riddle-${n}-rules-card`);
      r.letsGo = await letsGo();
      await settle();
      r.startShot = await c.look(`X-ending-${n * 2}-endless-riddle-${n}-start`);
      // The shortest way to win, found from the riddle's own rules as the page holds them (read only).
      const sol = await page.evaluate(() => {
        const s = (window as any).__riddle.getState();
        const ru = s.level.rules;
        const seen = new Set([ru.key(ru.initialState)]);
        let layer: { state: any; path: any[] }[] = [{ state: ru.initialState, path: [] }];
        while (layer.length) {
          const next: typeof layer = [];
          for (const { state, path } of layer)
            for (const m of ru.legalMoves(state)) {
              const after = ru.apply(state, m);
              if (ru.status(after).kind === 'won') return { moves: [...path, m], best: s.level.bestMoves, number: s.level.number, words: s.level.instructions };
              if (seen.has(ru.key(after))) continue;
              seen.add(ru.key(after));
              next.push({ state: after, path: [...path, m] });
            }
          layer = next;
        }
        return null;
      });
      if (!sol) throw new Error('no way to win the Endless riddle was found');
      r.riddle = { words: sol.words, best: sol.best, number: sol.number, moves: sol.moves.length };
      const fake: LevelCase = { number: n, id: 'endless-jugs', title: 'Endless Jugs', dir: '03-two-jugs', moves: sol.moves };
      r.play = await playByTaps(fake, 'two-jugs', sol.moves, c.makeTaps(fake), { untilEnd: true });
      if (r.play.fault) throw new Error(`Endless riddle ${n} not won by taps: ${r.play.fault}`);
      await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
      await sleep(2500);
      r.winShot = await c.look(`X-ending-${n * 2 + 1}-endless-riddle-${n}-win-card`);
      r.card = await cardNow();
      r.session = await sessionNow();
      r.wonByTaps = r.session?.kind === 'won' && r.play.made === sol.moves.length;
      if (n === 1) await page.getByRole('button', { name: 'Next riddle' }).tap();
    }
    await toMap();
    o.mapAfter = await mapNow();
    o.mapShot = await c.look('X-ending-6-map-after-endless');
    // Endless from the map's own card.
    o.fromMap = { openedBy: await tapInto('endless') };
    await waitRules('endless-jugs');
    o.fromMap.rules = await cardNow();
    o.fromMap.shot = await c.look('X-ending-7-endless-from-the-map');
    o.fromMap.letsGo = await letsGo();
    await settle();
    await toMap();
    return o;
  });

  // ---- 2. A loss one Undo can't save, and the HD switch ----
  await step('loss', async () => {
    const o: any = {};
    found.loss = o;
    await toMap();
    await seedAll();
    const level = LEVELS.find((l) => l.number === 31)!;
    await tapInto('level', 31);
    await waitRules(level.id);
    await letsGo();
    await settle();
    const taps = c.makeTaps(level);
    // Takes three acorns of row 1, then four of row 2: lost, and no win was left before the second move.
    o.play = await playByTaps(level, level.id, [{ row: 0, take: 3 }, { row: 1, take: 4 }], taps, { untilEnd: true });
    await page.getByRole('heading', { name: 'Oh no!' }).waitFor({ state: 'visible', timeout: 90_000 });
    await sleep(2500);
    o.card = await cardNow();
    o.leadsWith = o.card?.buttons?.[0]?.name ?? null;
    o.shot = await c.look('X-loss-1-level-31-card');
    await page.getByRole('button', { name: 'Restart' }).first().tap();
    await page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.status.kind === 'playing' && s.moves.length === 0; }, undefined, { timeout: 30_000 });
    await sleep(1500);
    o.afterRestart = await sessionNow();
    o.afterRestartShot = await c.look('X-loss-2-level-31-after-restart');
    // The HD switch: off, then on again (or the other way round), each by one touch.
    const sw = page.locator('[role=switch][aria-label="HD graphics"]');
    const read = () => sw.evaluate((el) => { const r = el.getBoundingClientRect(); return { checked: el.getAttribute('aria-checked'), words: (el.textContent ?? '').trim(), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }; });
    o.hd = [await read()];
    for (let i = 1; i <= 2; i++) {
      const was = o.hd[o.hd.length - 1].checked;
      await sw.tap();
      await page.waitForFunction((w) => document.querySelector('[role=switch][aria-label="HD graphics"]')?.getAttribute('aria-checked') !== w, was, { timeout: 20_000 });
      await sleep(3500);
      const now: any = await read();
      now.shot = await c.look(`X-loss-${2 + i}-hd-switch-${now.checked === 'true' ? 'on' : 'off'}`);
      now.saved = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('riddle-games:settings:v1') ?? '{}').quality ?? null; } catch { return null; } });
      now.scene = await page.evaluate(() => { const cv = document.querySelector('canvas'); return cv ? { w: cv.width, h: cv.height, css: [Math.round(cv.getBoundingClientRect().width), Math.round(cv.getBoundingClientRect().height)], ready: !!(window as any).__taps?.ready() } : null; });
      o.hd.push(now);
    }
    await toMap();
    return o;
  });

  // ---- 3. The largest text size: a hint against what it names ----
  const setTextSize = async (big: boolean) => {
    if (c.udid && process.platform === 'darwin') {
      const r = await new Promise<string>((done) => execFile('xcrun', ['simctl', 'ui', c.udid!, 'content_size', big ? 'accessibility-extra-extra-extra-large' : 'large'], { timeout: 300_000 }, (err, so, se) => done(`${err ? `error${(err as any).killed ? ' (no answer in 300 s, stopped)' : ''} ${err.message}` : 'ok'} ${so}${se}`.trim())));
      const now = await new Promise<string>((done) => execFile('xcrun', ['simctl', 'ui', c.udid!, 'content_size'], { timeout: 120_000 }, (_e, so) => done(String(so).trim())));
      return `simctl ui content_size: ${r}; now ${now}`;
    }
    await page.evaluate((px) => {
      document.getElementById('__qa-text-size')?.remove();
      if (!px) return;
      const style = document.createElement('style');
      style.id = '__qa-text-size';
      style.textContent = `[data-text-size-probe]{font-size:${px}px!important}`;
      document.head.append(style);
    }, big ? 53 : 0);
    return `local: the probe's size set by a style (${big ? 53 : 'standard'})`;
  };
  const growNow = () => page.evaluate(() => ({ grow: document.documentElement.dataset.textGrow ?? null, css: getComputedStyle(document.documentElement).getPropertyValue('--text-grow').trim(), probe: (() => { const p = document.querySelector('[data-text-size-probe]'); return p ? getComputedStyle(p).fontSize : null; })() }));

  let launchedBig = false;
  await step('large-text', async () => {
    const o: any = { levels: [] };
    found['large-text'] = o;
    await toMap();
    await seedAll();
    o.before = await growNow();
    o.set = await setTextSize(true);
    log(`ipad-extras: ${o.set}`);
    const grew = (ms: number) => page.waitForFunction(() => Number(document.documentElement.dataset.textGrow) > 1.9, undefined, { timeout: ms }).then(() => true, () => false);
    o.setBy = 'the simulator setting (simctl ui content_size)';
    let big = await grew(20_000);
    if (!big) {
      log('ipad-extras: the page did not take the text size in 20 s; starting the app again');
      await c.run.relaunch();
      await c.waitMap();
      big = await grew(30_000);
      o.neededRelaunch = true;
    }
    if (!big && c.run.launchWith) {
      // The setting did not reach the app (on a loaded Mac simctl may not answer): start the app with the size
      // as a launch argument, the way UI tests set Dynamic Type. The app then reads the same size category.
      log('ipad-extras: still standard; starting the app with the text size as a launch argument');
      await c.run.launchWith(['-UIPreferredContentSizeCategoryName', 'UICTContentSizeCategoryAccessibilityXXXL']);
      await c.waitMap();
      big = await grew(40_000);
      o.setBy = 'a launch argument (UIPreferredContentSizeCategoryName = AccessibilityXXXL)';
      launchedBig = true;
    }
    if (!big) throw new Error(`the page did not take the largest text size: ${JSON.stringify(await growNow())}`);
    await sleep(1500);
    o.grown = await growNow();
    o.mapShot = await c.look('X-large-0-map');
    for (const n of c.largeLevels ?? [8, 17, 29]) {
      const level = LEVELS.find((l) => l.number === n)!;
      const r: any = { level: n };
      o.levels.push(r);
      c.speech?.setLevel(`X-large-L${String(n).padStart(2, '0')}`);
      try {
        await toMap();
        r.openedBy = await tapInto('level', n);
        await waitRules(level.id);
        r.rules = await cardNow();
        r.rulesShot = await c.look(`X-large-L${String(n).padStart(2, '0')}-1-rules-card`);
        r.letsGo = await letsGo();
        await settle();
        await sleep(1500);
        r.startShot = await c.look(`X-large-L${String(n).padStart(2, '0')}-2-start`);
        await watchScene(page);
        await noteMarks(page);
        await armHintWatch(page);
        await page.locator('button[aria-label="Hint"]').tap();
        await page.locator('[data-testid="hint-toast"]').waitFor({ state: 'visible', timeout: 20_000 });
        const text = (await page.locator('[data-testid="hint-toast"]').textContent()) ?? '';
        await sleep(700);
        r.hintShot = await c.shot(`X-large-L${String(n).padStart(2, '0')}-3-hint`);
        const names = namesIn(text);
        r.names = names;
        r.hint = await hintSeen(page, names);
        r.bars = await page.evaluate(() => {
          const box = (sel: string) => { const e = Array.from(document.querySelectorAll(sel)).find((x) => x.getBoundingClientRect().width > 0); if (!e) return null; const q = e.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)]; };
          return { screen: [innerWidth, innerHeight], back: box('button[aria-label="Back to levels"]'), counter: box('[data-hud-panel]'), hd: box('[role=switch][aria-label="HD graphics"]'), sound: box('button[aria-label="Sound"]'), rules: box('button[aria-label="Rules"]'), undo: box('button[aria-label="Undo"]'), redo: box('button[aria-label="Redo"]'), restart: box('button[aria-label="Restart"]'), hint: box('button[aria-label="Hint"]') };
        });
        log(`ipad-extras: large text, level ${n}: hint "${text}": ${JSON.stringify(r.hint).slice(0, 1200)}`);
        if ([5, 9, 14].includes(n)) {
          // TEST ONLY (task 5DM4Z): at this size, the level's shortest loss by taps, so its speech comes up (the
          // dark's lines in 5, the shouts in 9, the yawn in 14), then the loss card's Restart.
          await sleep(4000);
          const path = lossPath(await levelRules(level.dir))!;
          r.loss = await playByTaps(level, level.id, path, c.makeTaps(level), { untilEnd: true });
          if (!r.loss.fault) {
            await sleep(600);
            r.lossSpeechShot = await c.shot(`X-large-L${String(n).padStart(2, '0')}-4-loss-speech`);
            await page.getByRole('heading', { name: 'Oh no!' }).waitFor({ state: 'visible', timeout: 90_000 });
            await sleep(2500);
            r.lossCard = await cardNow();
            r.lossShot = await c.look(`X-large-L${String(n).padStart(2, '0')}-5-loss-card`);
            await page.getByRole('button', { name: 'Restart' }).first().tap();
            await page.waitForFunction(() => (window as any).__riddle.getState().moves.length === 0, undefined, { timeout: 30_000 });
            await sleep(1500);
          }
        }
        if (n === 7) {
          // TEST ONLY (task 5DM4Z): level 7 won at this size by taps: its hearts come up at the win.
          await sleep(4000);
          r.play = await playByTaps(level, level.id, level.moves, c.makeTaps(level), { untilEnd: true });
          if (!r.play.fault) {
            await sleep(700);
            r.winSpeechShot = await c.shot('X-large-L07-4-win-speech');
            await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
            await sleep(2500);
            r.winCard = await cardNow();
            r.winShot = await c.look('X-large-L07-5-win-card');
          }
        }
        if (n === 8) {
          // Level 8 won at this size by taps, for its win card.
          r.play = await playByTaps(level, level.id, level.moves, c.makeTaps(level), { untilEnd: true });
          if (!r.play.fault) {
            await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
            await sleep(2500);
            r.winCard = await cardNow();
            r.winShot = await c.look('X-large-L08-4-win-card');
          }
        }
      } catch (e) {
        r.error = String(e instanceof Error ? e.message : e).slice(0, 600);
        log(`ipad-extras: large text, level ${n} FAILED: ${r.error}`);
        await c.shot(`X-large-L${String(n).padStart(2, '0')}-error`);
      }
      save();
    }
    await toMap();
    o.reset = await setTextSize(false);
    if (launchedBig) {
      await c.run.relaunch();
      await c.waitMap();
      launchedBig = false;
    }
    await page.waitForFunction(() => !(Number(document.documentElement.dataset.textGrow) > 1.01), undefined, { timeout: 30_000 }).catch(() => log('ipad-extras: the text size did not come back to standard in 30 s'));
    o.after = await growNow();
    return o;
  }).finally(async () => {
    if (!c.only || c.only.includes('large-text')) await setTextSize(false).catch(() => undefined);
  });

  // ---- 4. A new player's level 1, twice: the guide and the first tap on the wolf; then an early loss ----
  const resetByTaps = async () => {
    await toMap();
    await page.locator('button[aria-label="About and settings"]').tap();
    const reset = page.getByRole('button', { name: 'Reset progress' });
    await reset.waitFor({ state: 'visible', timeout: 30_000 });
    await sleep(800);
    if (await reset.evaluate((el) => (el as HTMLButtonElement).disabled)) {
      // No stars to erase: the button is off. Back to the map as it is.
      await page.getByRole('button', { name: 'Back to levels' }).tap();
      await c.waitMap(60_000);
      return { note: 'Reset progress is off: there are no stars to erase', saved: await page.evaluate((key) => localStorage.getItem(key), PROGRESS_KEY) };
    }
    await reset.tap();
    const erase = page.getByRole('button', { name: 'Erase stars' });
    await erase.waitFor({ state: 'visible', timeout: 20_000 });
    await sleep(600);
    const shot = await c.look('X-fresh-0-erase-question');
    await erase.tap();
    await page.waitForFunction((key) => Object.keys(JSON.parse(localStorage.getItem(key) ?? '{"stars":{}}').stars ?? {}).length === 0, PROGRESS_KEY, { timeout: 20_000 });
    await sleep(800);
    await page.getByRole('button', { name: 'Back to levels' }).tap();
    await c.waitMap(60_000);
    return { shot, saved: await page.evaluate((key) => localStorage.getItem(key), PROGRESS_KEY) };
  };
  const WOLF: [number, number, number] = [-4.1, 0, -0.3];
  const rowReads = async () => ((await page.getByRole('button', { name: /Row across|Row back/ }).textContent().catch(() => null)) ?? '').replace(/\s+/g, ' ').trim();
  /** One touch on the wolf where the scene draws it now; says whether it stepped into the boat, and what the page got. */
  const tapWolf = async (taps: Taps, label: string) => {
    const r: any = {};
    const wolf = await taps.targetNear(WOLF, { handler: 'onClick', within: 1.2 });
    if (!wolf) return { error: 'no figure that listens stands at the wolf\'s place' };
    const before = await page.evaluate(() => ((window as any).__appEvents ?? []).length);
    const t0 = Date.now();
    r.record = await taps.tapTarget(wolf, 'the wolf').catch((e) => ({ fault: String(e.message) }));
    r.tapMs = Date.now() - t0;
    try {
      await page.waitForFunction(() => /with wolf/.test(Array.from(document.querySelectorAll('button')).map((b) => b.textContent ?? '').join('|')), undefined, { timeout: 10_000 });
      r.boarded = true;
      r.boardedAfterMs = Date.now() - t0;
    } catch {
      r.boarded = false;
    }
    r.row = await rowReads();
    r.events = await page.evaluate((n) => ((window as any).__appEvents ?? []).slice(n).slice(-30), before);
    r.guide = await guideNow();
    r.shot = await c.look(label);
    return r;
  };

  await step('fresh-1', async () => {
    const o: any = {};
    found['fresh-1'] = o;
    o.reset = await resetByTaps();
    // A cold start, as a newcomer's first minute.
    await c.run.relaunch();
    await c.waitMap();
    await sleep(1500);
    o.map = await mapNow();
    o.mapShot = await c.look('X-fresh-1a-map-after-reset');
    const level = LEVELS.find((l) => l.number === 1)!;
    await tapInto('level', 1);
    await waitRules(level.id);
    o.letsGo = await letsGo();
    const taps = c.makeTaps(level);
    // The guide comes once the camera has landed; the wolf is touched as soon as the guide is up (or after 15 s without one).
    await page.waitForFunction(() => !!document.querySelector('[data-testid="first-play-guide"]'), undefined, { timeout: 15_000 }).catch(() => undefined);
    o.guideAfterMs = Date.now() - o.letsGo.at;
    o.guide = await guideNow();
    o.guideShot = await c.look('X-fresh-1b-level-1-guide');
    o.wolf1 = await tapWolf(taps, 'X-fresh-1c-after-first-wolf-tap');
    o.wolfTapAfterLetsGoMs = Date.now() - o.letsGo.at;
    if (o.wolf1.boarded === false) {
      log(`ipad-extras: fresh-1: THE FIRST WOLF TAP DID NOTHING: ${JSON.stringify(o.wolf1).slice(0, 2500)}`);
      await sleep(1500);
      o.wolf2 = await tapWolf(taps, 'X-fresh-1c2-after-second-wolf-tap');
    }
    // Then the boat itself, as the guide says.
    const boat = await taps.targetNear([-1.55, 0.25, 0], { handler: 'onClick', within: 1.6 });
    o.boat = boat ? { world: boat.world } : null;
    if (boat) {
      const at = await taps.clearMiddleOf(boat).catch(() => taps.middleOf(boat));
      o.boatTap = await taps.tapAt(at, 'the boat').catch((e) => ({ fault: String(e.message) }));
      o.rowed = await page.waitForFunction(() => (window as any).__riddle.getState().moves.length >= 1, undefined, { timeout: 20_000 }).then(() => true, () => false);
      await c.waitIdle(page);
      await sleep(1200);
      o.afterRow = { session: await sessionNow(), guide: await guideNow(), shot: await c.look('X-fresh-1d-after-boat-tap') };
    }
    // On to the win by taps, if the first crossing was the solution's own (the wolf across).
    const now = await sessionNow();
    if (now?.kind === 'playing' && now.moves === 1 && JSON.stringify((await taps.snapshot()).moves[0]) === JSON.stringify(level.moves[0])) {
      o.rest = await playByTaps(level, level.id, level.moves, taps, { untilEnd: true, from: 1 });
      if (!o.rest.fault) {
        await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
        await sleep(2000);
        o.won = await sessionNow();
        o.winShot = await c.look('X-fresh-1e-level-1-win-card');
      }
    }
    await toMap();
    return o;
  });

  await step('fresh-2', async () => {
    const o: any = {};
    found['fresh-2'] = o;
    o.reset = await resetByTaps();
    await toMap();
    const level = LEVELS.find((l) => l.number === 1)!;
    await tapInto('level', 1);
    await waitRules(level.id);
    o.letsGo = await letsGo();
    const taps = c.makeTaps(level);
    await page.waitForFunction(() => !!document.querySelector('[data-testid="first-play-guide"]'), undefined, { timeout: 15_000 }).catch(() => undefined);
    o.guide = await guideNow();
    o.guideShot = await c.look('X-fresh-2a-level-1-guide');
    // An early loss: a sheep is rowed across, and the wolf is left with the other one.
    o.play = await playByTaps(level, level.id, [{ passenger: 'sheepA' }], taps, { untilEnd: true });
    await page.getByRole('heading', { name: 'Oh no!' }).waitFor({ state: 'visible', timeout: 90_000 });
    await sleep(2500);
    o.card = await cardNow();
    o.leadsWith = o.card?.buttons?.[0]?.name ?? null;
    o.lossShot = await c.look('X-fresh-2b-level-1-loss-card');
    await page.getByRole('button', { name: 'Undo' }).first().tap();
    await page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.status.kind === 'playing' && s.moves.length === 0 && !s.busy; }, undefined, { timeout: 30_000 });
    await page.waitForFunction(() => !!document.querySelector('[data-testid="first-play-guide"]'), undefined, { timeout: 15_000 }).catch(() => undefined);
    await sleep(1500);
    o.afterUndo = { session: await sessionNow(), guide: await guideNow(), shot: await c.look('X-fresh-2c-after-undo') };
    o.wolf1 = await tapWolf(taps, 'X-fresh-2d-after-wolf-tap');
    if (o.wolf1.boarded === false) {
      log(`ipad-extras: fresh-2: the wolf tap after Undo did nothing: ${JSON.stringify(o.wolf1).slice(0, 2500)}`);
      await sleep(1500);
      o.wolf2 = await tapWolf(taps, 'X-fresh-2d2-after-second-wolf-tap');
    }
    await toMap();
    return o;
  });

  save();
}

// ---- The hint against what it names: the sums of e2e/tests/hint-names-in-view.spec.ts, read from the scene as drawn ----

function namesIn(text: string): { word: string; name: string }[] {
  const out = placeNames(text).map((p) => ({ word: String(p.word), name: p.name }));
  for (const p of [...out]) {
    const on = text.match(new RegExp(String.raw`\b[${p.word[0]}${p.word[0].toUpperCase()}]${p.word.slice(1)}s?\s+${p.name}((?:\s+(?:over|into)\s+(?:\d+|[A-Z])\b)+)`));
    for (const name of on?.[1].match(/\d+|\b[A-Z]\b/g) ?? []) out.push({ word: p.word, name });
  }
  return out;
}

const SWELL = 0.08;

async function watchScene(page: FakePage) {
  await page.evaluate(() => {
    const w = window as any;
    const gl = w.__stage.gl;
    if (gl.__hintWatched) return true;
    gl.__hintWatched = true;
    const render = gl.render;
    w.__hintScenes = new Set();
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__hintScenes.add(scene);
      return render.call(this, scene, camera);
    };
    return true;
  });
  await page.waitForFunction(() => (window as any).__hintScenes.size > 0, undefined, { timeout: 30_000 });
}

async function noteMarks(page: FakePage) {
  await page.evaluate(() => {
    const w = window as any;
    const count = (sc: any) => {
      let n = 0;
      sc.traverse(() => n++);
      return n;
    };
    const scene = ([...w.__hintScenes] as any[]).reduce((a, b) => (count(b) > count(a) ? b : a));
    const before = new Set<string>();
    scene.traverse((o: any) => {
      if (o.isMesh && o.name === 'hint-mark') before.add(o.uuid);
    });
    w.__marksBefore = before;
    return true;
  });
}

/**
 * Runs in the page. The toast as it is now against Hint's marks, every painted label of the board, and the page's
 * buttons. Null when no toast is up. The labels the words name are picked out afterwards, by the run.
 */
const MEASURE = (swell: number) => {
  const w = window as any;
  const pill = document.querySelector('[data-testid="hint-toast"]') as HTMLElement | null;
  if (!pill) return null;
  const holder = pill.parentElement!;
  const p = pill.getBoundingClientRect();
  const toast = { left: p.left, top: p.top, right: p.right, bottom: p.bottom };
  const style = getComputedStyle(holder);
  const rest = Number(style.opacity) > 0.99 && (style.transform === 'none' || style.transform === 'matrix(1, 0, 0, 1, 0, 0)');
  const { camera } = w.__camera;
  camera.updateMatrixWorld();
  const canvas = document.querySelector('canvas')!;
  const cr = canvas.getBoundingClientRect();
  const count = (sc: any) => {
    let n = 0;
    sc.traverse(() => n++);
    return n;
  };
  const scene = ([...w.__hintScenes] as any[]).reduce((a, b) => (count(b) > count(a) ? b : a));
  scene.updateMatrixWorld();
  const V = camera.position.constructor;
  const toPage = (o: any, x: number, y: number, z: number) => {
    const v = new V(x, y, z).applyMatrix4(o.matrixWorld).project(camera);
    return [cr.left + ((v.x + 1) / 2) * cr.width, cr.top + ((1 - v.y) / 2) * cr.height] as [number, number];
  };
  type B = { left: number; top: number; right: number; bottom: number };
  const boxOf = (pts: [number, number][]): B => ({ left: Math.min(...pts.map((q) => q[0])), right: Math.max(...pts.map((q) => q[0])), top: Math.min(...pts.map((q) => q[1])), bottom: Math.max(...pts.map((q) => q[1])) });
  const over = (a: B, b: B) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const round = (b: B) => ({ left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) });
  const where = (b: B) => `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})`;
  const shown = (o: any) => {
    for (let n = o; n; n = n.parent) if (!n.visible) return false;
    return true;
  };
  const faults: string[] = [];
  const marks: { box: B; covered: boolean }[] = [];
  const raw: { text: string; box: B; x: number; z: number }[] = [];
  scene.traverse((o: any) => {
    if (!o.isMesh || !shown(o)) return;
    if (o.name === 'hint-mark' && !w.__marksBefore.has(o.uuid)) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      const k = Math.abs(o.scale.x - 1) > 1e-6 ? (1 + swell) / o.scale.x : 1;
      const pts: [number, number][] = [];
      for (const x of [bb.min.x, (bb.min.x + bb.max.x) / 2, bb.max.x]) for (const y of [bb.min.y, (bb.min.y + bb.max.y) / 2, bb.max.y]) pts.push(toPage(o, x * k, y * k, 0));
      const box = boxOf(pts);
      marks.push({ box: round(box), covered: over(toast, box) });
    }
    if (o.name === 'place-label') {
      const pts = Array.from({ length: 24 }, (_, i) => toPage(o, Math.cos((i / 24) * Math.PI * 2) * 0.47, Math.sin((i / 24) * Math.PI * 2) * 0.47, 0));
      const at = new V().setFromMatrixPosition(o.matrixWorld);
      raw.push({ text: String(o.userData.text), box: boxOf(pts), x: at.x, z: at.z });
    }
  });
  // A number that stands in a line across the board with others is a column's; in a line from back to front, a row's.
  const labels = raw.map((l) => ({ text: l.text, box: round(l.box), covered: over(toast, l.box), across: raw.filter((m) => m !== l && Math.abs(m.z - l.z) < 0.05).length, back: raw.filter((m) => m !== l && Math.abs(m.x - l.x) < 0.05).length }));
  if (!marks.length) faults.push("none of Hint's marks is in the scene");
  for (const b of document.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) continue;
    let hidden = false;
    for (let e: Element | null = b; e; e = e.parentElement) {
      const c = getComputedStyle(e);
      if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) hidden = true;
    }
    if (!hidden && over(toast, r)) faults.push(`over the button "${b.getAttribute('aria-label') ?? (b.textContent ?? '').trim().slice(0, 24)}" at ${where(r)}`);
  }
  const bar = document.querySelector('button[aria-label="Rules"]')!.getBoundingClientRect();
  if (toast.left < 0 || toast.right > innerWidth || toast.bottom > innerHeight) faults.push('not whole on the screen');
  if (toast.top < bar.bottom) faults.push(`under the top bar, which ends at ${Math.round(bar.bottom)}`);
  const d = holder.dataset;
  const placed = [d.hintLane && `lane ${d.hintLane}`, Number(d.hintLift) && `lift ${d.hintLift}`, Number(d.hintShift) && `shift ${d.hintShift}`, d.hintFit && `words ${d.hintFit}`].filter(Boolean).join(', ');
  const cs = getComputedStyle(pill);
  return { text: pill.textContent ?? '', toast: round(toast), key: JSON.stringify(toast), px: parseFloat(cs.fontSize), lines: Math.round((p.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.lineHeight)), rest, faults, marks, labels, placed, topBarEnds: Math.round(bar.bottom), screen: [innerWidth, innerHeight], t: Date.now() };
};

/**
 * Starts a watcher in the page, before Hint is tapped: ten times a second it measures the toast, and keeps the first
 * look where the toast had sprung in and held its place for three looks. It runs in the page so that a slow link to
 * the simulator can't miss the five seconds a hint is up.
 */
async function armHintWatch(page: FakePage) {
  await page.backend.exec(
    `(swell) => { const w = window; clearInterval(w.__hintWatch?.timer); const measure = ${MEASURE.toString()}; const rec = { n: 0, first: null, rest: null, last: null, errors: [], same: 0, timer: 0 }; w.__hintWatch = rec; rec.timer = setInterval(() => { try { const m = measure(swell); if (!m) return; rec.n++; rec.first = rec.first || m; rec.same = rec.last && m.rest && m.key === rec.last.key ? rec.same + 1 : 0; rec.last = m; if (rec.same >= 3 && !rec.rest) rec.rest = m; } catch (e) { if (rec.errors.length < 3) rec.errors.push(String(e && e.stack || e).slice(0, 400)); } }, 100); return true; }`,
    SWELL,
  );
}

/** What the watcher saw, once the toast came to rest or went away (at most 9 s), with the labels its words name picked out. */
async function hintSeen(page: FakePage, names: { word: string; name: string }[]) {
  const end = Date.now() + 9000;
  let rec: any = null;
  while (Date.now() < end) {
    rec = await page.evaluate(() => {
      const r = (window as any).__hintWatch;
      return { n: r.n, rest: r.rest, last: r.last, first: r.first, errors: r.errors, up: !!document.querySelector('[data-testid="hint-toast"]') };
    });
    if (rec.rest || (rec.n > 0 && !rec.up)) break;
    await sleep(250);
  }
  await page.evaluate(() => { clearInterval((window as any).__hintWatch?.timer); return true; });
  const look = rec?.rest ?? rec?.last ?? null;
  if (!look) return { atRest: false, looks: rec?.n ?? 0, errors: rec?.errors ?? [], note: 'the watcher never saw the toast' };
  const covers: string[] = look.marks.filter((m: any) => m.covered).map((m: any) => `Hint's mark at ${JSON.stringify(m.box)}`);
  const faults: string[] = [...look.faults];
  const named: string[] = [];
  for (const n of names) {
    const all = look.labels.filter((l: any) => l.text === n.name);
    let these = all;
    if (these.length > 1 && (n.word === 'row' || n.word === 'column')) these = these.filter((l: any) => (n.word === 'column' ? l.across > l.back : l.back > l.across));
    if (all.length && !these.length) faults.push(`the board paints "${n.name}" ${all.length} times and none could be told as the ${n.word}'s`);
    for (const l of these) {
      named.push(`${n.word} ${n.name} at ${JSON.stringify(l.box)}`);
      if (l.covered) covers.push(`${n.word} ${n.name}'s label at ${JSON.stringify(l.box)}`);
    }
  }
  const { labels: _labels, key: _key, ...rest } = look;
  return { atRest: !!rec.rest, looks: rec.n, errors: rec.errors, ...rest, faults, covers, named, marksSeen: look.marks.length, labelsOnBoard: look.labels.length };
}
