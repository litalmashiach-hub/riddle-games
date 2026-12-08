/**
 * TEST ONLY (branch test/win-save-app-QdPZS, never for merging). A win's stars and a loss kept across iOS closing the
 * app between the last move and its card, in the built app in a simulator (task QdPZS, item H of the first update).
 *
 * - Win: levels 1, 12 and 35 opened by address, every move but the last made through the debug hook, then the
 *   winning move and, at once, `simctl terminate` (the app ended before its "Solved!" card), then a launch: the
 *   stars must be in web storage and in the app's own copy, and the map shown. Level 12 is also tried with a cold
 *   boot of the simulator after the terminate.
 * - Loss: levels 1 and 5, the shortest loss, the app ended before the "Oh no!" card and, once more, on it; then a
 *   launch: the level must reopen with the moves before the loss and the losing move to redo; Redo plays the loss,
 *   and the card's Undo, by a touch, takes it back.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { AppiumBackend } from './backends';
import { sleep, type FakePage } from './fake-page';

const PROGRESS = 'riddle-games:progress:v1';
const SETTINGS = 'riddle-games:settings:v1';
const LEVEL = 'riddle-games:level:v1';
const KEYS = [PROGRESS, SETTINGS, LEVEL];

interface Ctx {
  page: FakePage;
  log(s: string): void;
  shot(name: string): Promise<string>;
  out: string;
  udid: string;
  bundleId: string;
  caps: Record<string, unknown>;
  waitIdle(page: FakePage, timeout?: number): Promise<void>;
  only?: string[];
}

const sh = (cmd: string, timeout = 600_000) =>
  new Promise<string>((done, fail) =>
    execFile('/bin/sh', ['-c', cmd], { timeout, maxBuffer: 16 << 20 }, (err, stdout, stderr) => (err ? fail(new Error(`${cmd}: ${err.message} ${String(stderr).slice(0, 400)}`)) : done(String(stdout)))),
  );

const starsOf = (text: string | null) => {
  if (!text) return null;
  try {
    const v = JSON.parse(text);
    const s = v?.stars ?? {};
    return { total: Object.values(s).reduce((a: number, n: any) => a + (typeof n === 'number' ? n : 0), 0) as number, levels: Object.keys(s).sort(), marked: v?.mergeWithCopy === true, stars: s };
  } catch {
    return { total: -1, levels: [], marked: false, stars: {}, bad: text.slice(0, 200) };
  }
};
const saveOf = (text: string | null) => {
  if (text === null) return null;
  if (text === '') return { cleared: true };
  try {
    const v = JSON.parse(text);
    return { level: v.level, moves: Array.isArray(v.moves) ? v.moves.length : null };
  } catch {
    return { bad: text.slice(0, 200) };
  }
};

export async function winsave(c: Ctx) {
  const { page, log } = c;
  const found: Record<string, any> = { steps: [] };
  const save = () => writeFileSync(join(c.out, 'winsave.json'), JSON.stringify(found, null, 1));
  const faults: string[] = [];
  found.faults = faults;
  const fault = (s: string) => {
    faults.push(s);
    log(`saving: FAULT: ${s}`);
  };
  let backend = page.backend as AppiumBackend;
  // A local try in Chromium (no simulator): a launch is a fresh load of the page, and the app's copy is not there.
  const dry = !(page.backend instanceof AppiumBackend);
  const chromium = () => (page.backend as any).page;
  const setBackend = (b: AppiumBackend) => {
    (page as any).backend = b;
    backend = b;
  };

  // --- reads -------------------------------------------------------------------------------------------------
  /** What the app's own copy holds (UserDefaults, read inside the simulator by `defaults`). */
  const copy = async (key: string): Promise<string | null> => {
    if (dry) return page.evaluate((k) => localStorage.getItem(k), key);
    // Through the app's own native store, as the app reads it (Capacitor's Preferences plugin, from the page). A read
    // of the simulator's preferences from the Mac by `defaults` sees another domain, not the app's container.
    const id = `${key}:${Date.now()}:${Math.random()}`;
    try {
      await page.evaluate(([k, i]: string[]) => {
        const w = window as any;
        w.__copyRead = w.__copyRead ?? {};
        const C = w.Capacitor;
        const p = C?.Plugins?.Preferences ? C.Plugins.Preferences.get({ key: k }) : C.nativePromise('Preferences', 'get', { key: k });
        p.then((r: any) => { w.__copyRead[i] = { v: r?.value ?? null }; }, (e: any) => { w.__copyRead[i] = { e: String(e) }; });
        return true;
      }, [key, id]);
      const end = Date.now() + 30_000;
      for (;;) {
        const r = await page.evaluate((i: string) => (window as any).__copyRead?.[i] ?? null, id);
        if (r) {
          if (r.e) throw new Error(r.e);
          return r.v;
        }
        if (Date.now() > end) return '?? no answer from the app\'s store in 30 s';
        await sleep(300);
      }
    } catch (e) {
      return `?? ${String(e).slice(0, 200)}`;
    }
  };
  const snap = async () => {
    const p = await page.evaluate((keys: string[]) => {
      const w = window as any;
      const s = w.__riddle?.getState?.();
      return {
        hash: location.hash,
        local: Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])),
        header: document.querySelector('[aria-label="About and settings"]') ? (Array.from(document.querySelectorAll('header span')).map((x) => x.textContent?.trim()).find((t) => /^\d+ \/ \d+$/.test(t ?? '')) ?? null) : null,
        session: s ? { level: s.level?.id ?? null, moves: s.moves?.length ?? null, status: s.status?.kind ?? null } : null,
        failedCard: !!Array.from(document.querySelectorAll('button')).find((b) => /All levels/.test(b.textContent ?? '') && b.getBoundingClientRect().width > 0),
      };
    }, KEYS);
    const cp = { progress: await copy(PROGRESS), level: await copy(LEVEL), settings: await copy(SETTINGS) };
    return {
      hash: p.hash,
      header: p.header,
      session: p.session,
      failedCard: p.failedCard,
      local: { stars: starsOf(p.local[PROGRESS]), level: saveOf(p.local[LEVEL]), settings: p.local[SETTINGS] },
      copy: { stars: starsOf(cp.progress), level: saveOf(cp.level), settings: cp.settings },
    };
  };
  const shortSnap = (s: any) =>
    `screen ${s.hash || '(map)'} header ${s.header ?? '-'} session ${s.session ? `${s.session.level} ${s.session.moves} moves` : '-'}; local stars ${s.local.stars?.total ?? 'none'}${s.local.stars?.marked ? ' MARKED' : ''} save ${JSON.stringify(s.local.level)}; copy stars ${s.copy.stars?.total ?? 'none'}${s.copy.stars?.marked ? ' MARKED' : ''} save ${JSON.stringify(s.copy.level)}`;

  // --- launches ----------------------------------------------------------------------------------------------
  const quit = async () => {
    if (dry) return;
    await sh(`xcrun simctl terminate ${c.udid} ${c.bundleId}`, 120_000).catch((e) => log(`terminate: ${e}`));
    await sleep(2000);
  };
  /** Waits for the page's first screen after a launch at `t0`, then reads the start's record. */
  const afterLaunch = async (t0: number, kind: string, waitMs = 240_000) => {
    if (!dry) await backend.toWebview(waitMs);
    await page.waitForFunction(() => { const b = (window as any).__appBoot; return b && b.firstScreen !== undefined && (b.map !== undefined || b.level !== undefined || !!document.querySelector('button')); }, undefined, { timeout: 120_000 });
    await sleep(2500);
    const b = await page.evaluate(() => JSON.parse(JSON.stringify((window as any).__appBoot)));
    const at = (perf: number | undefined) => (perf === undefined ? null : Math.round(b.timeOriginEpoch + perf - t0));
    const reads = Object.fromEntries(Object.entries(b.reads ?? {}).map(([k, r]: [string, any]) => [k.replace('riddle-games:', '').replace(':v1', ''), { ms: Math.round(r.answeredAt - r.askedAt), heldTo: r.givenAt !== undefined ? Math.round(r.givenAt - r.askedAt) : null, sinceLaunch: at(r.answeredAt), had: r.had }]));
    const rec = {
      kind,
      pageStart: Math.round(b.pageStartEpoch - t0),
      firstScreen: at(b.firstScreen),
      map: at(b.map),
      level: at(b.level),
      restoreAsked: at(b.restoreAt),
      pluginsReady: at(b.pluginsReady),
      readsDone: at(b.readsDone),
      readsTook: b.readsDone !== undefined && b.restoreAt !== undefined ? Math.round(b.readsDone - b.restoreAt) : null,
      startWaited: b.missing ?? null,
      missingKeys: b.missingKeys ?? null,
      drawAfter: b.drawAfter ?? (b.missing === false ? 'no wait' : null),
      firstScreenAfterRestoreAsked: b.firstScreen !== undefined && b.restoreAt !== undefined ? Math.round(b.firstScreen - b.restoreAt) : null,
      mapStarsFirst: b.mapStarsFirst ?? null,
      starTimeline: (b.stars ?? []).map((s: any) => `${at(s.t)}ms ${s.text}`),
      failed: b.failed ?? null,
    };
    log(`saving: ${kind}: page started ${rec.pageStart} ms after launch, loading mark ${rec.firstScreen} ms, game's first screen ${rec.map ?? rec.level ?? '?'} ms (${rec.map !== null ? 'map' : rec.level !== null ? 'level' : '?'}), restore asked ${rec.restoreAsked} ms, plugins ${rec.pluginsReady} ms, read of the copy ${rec.readsTook ?? '?'} ms${rec.startWaited ? ` (start waited: ${rec.drawAfter}; missing ${rec.missingKeys?.join(', ')})` : ' (start did not wait)'}; reads ${JSON.stringify(reads)}; stars on map ${JSON.stringify(rec.starTimeline)}`);
    return { ...rec, reads };
  };
  const warmLaunch = async (kind: string) => {
    await quit();
    const t0 = Date.now();
    if (dry) {
      const u = new URL(chromium().url());
      await chromium().goto(u.origin + u.pathname);
    } else await sh(`xcrun simctl launch ${c.udid} ${c.bundleId}`, 120_000);
    return afterLaunch(t0, kind);
  };
  /** Shuts the simulator down, optionally wipes the app's web storage from the Mac, boots it, launches the app at once. */
  const coldLaunch = async (kind: string, opts: { wipeWebData?: boolean } = {}) => {
    if (dry) {
      if (opts.wipeWebData) await page.evaluate(() => { const f = localStorage.getItem('app-test:fps'); localStorage.clear(); if (f) localStorage.setItem('app-test:fps', f); return true; });
      return { ...(await warmLaunch(`${kind} (local try: a fresh load)`)), simulatorBootSeconds: null };
    }
    const data = (await sh(`xcrun simctl get_app_container ${c.udid} ${c.bundleId} data`, 60_000)).trim();
    const old = backend;
    await old.end();
    await sh(`xcrun simctl shutdown ${c.udid}`, 300_000).catch((e) => log(`shutdown: ${e}`));
    if (opts.wipeWebData) {
      const listed = await sh(`find '${data}/Library' -maxdepth 3 -iname '*webkit*' -o -maxdepth 4 -iname 'LocalStorage' | head -20`, 60_000).catch((e) => String(e));
      log(`saving: web data before the wipe: ${listed.replace(/\n/g, ' | ')}`);
      await sh(`rm -rf '${data}/Library/WebKit' '${data}/Library/Caches/WebKit' '${data}/Library/Caches/${c.bundleId}/WebKit'`, 60_000);
    }
    const tb = Date.now();
    await sh(`xcrun simctl boot ${c.udid}`, 600_000).catch((e) => log(`boot: ${e}`));
    await sh(`xcrun simctl bootstatus ${c.udid} -b`, 900_000);
    const bootSeconds = Math.round((Date.now() - tb) / 1000);
    const t0 = Date.now();
    await sh(`xcrun simctl launch ${c.udid} ${c.bundleId}`, 300_000);
    const nb = new AppiumBackend({ ...c.caps, 'appium:forceAppLaunch': false, 'appium:autoLaunch': false }, log);
    nb.transform = old.transform;
    await nb.start();
    setBackend(nb);
    const rec = await afterLaunch(t0, kind, 900_000);
    if (opts.wipeWebData) {
      // The wipe took the run's own frame cap with it: put it back before the 3D scene runs uncapped for long.
      await page.evaluate(() => { localStorage.setItem('app-test:fps', '6'); return true; });
    }
    return { ...rec, simulatorBootSeconds: bootSeconds };
  };

  // --- level helpers -----------------------------------------------------------------------------------------
  const waitMap = (timeout = 120_000) => page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]'), undefined, { timeout });
  const openLevel = async (n: number) => {
    await waitMap();
    const card = page.getByRole('button', { name: new RegExp(`^Level ${n}: `) });
    await card.waitFor({ state: 'attached', timeout: 30_000 });
    const box = await card.boundingBox();
    const size = backend.size();
    if (!(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height)) {
      await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
    }
    await sleep(600);
    await card.tap();
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await sleep(1200);
    for (let i = 0; i < 3 && (await go.isVisible()); i++) {
      await go.tap();
      await sleep(3000);
    }
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, LEVELS.find((l) => l.number === n)!.id, { timeout: 60_000 });
    await c.waitIdle(page);
  };
  const hookMoves = async (n: number, count: number) => {
    const level = LEVELS.find((l) => l.number === n)!;
    for (let i = 0; i < count; i++) {
      await c.waitIdle(page);
      await page.evaluate((m) => (window as any).__riddle.getState().play(m), level.moves[i]);
      await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length >= k, i + 1, { timeout: 30_000 });
    }
    await c.waitIdle(page);
  };
  /** Waits until the reopened level's session is there (the rules card may be up over it), then reads it. */
  const reopened = async (timeout = 120_000) => {
    try {
      // The level's session, or the map (a start that opened the map: the snapshot says so).
      await page.waitForFunction(() => { const s = (window as any).__riddle?.getState(); return (!!s && !!s.level) || !!document.querySelector('[aria-label="About and settings"]'); }, undefined, { timeout });
    } catch {
      /* the snapshot says what is there */
    }
    await sleep(3000);
    return snap();
  };

  const step = async (name: string, fn: () => Promise<any>) => {
    if (c.only && !c.only.some((o) => name.startsWith(o))) return;
    log(`saving: --- ${name}`);
    const t = Date.now();
    try {
      const r = await fn();
      found.steps.push({ name, seconds: Math.round((Date.now() - t) / 1000), ...r });
    } catch (e) {
      const msg = String(e instanceof Error ? e.stack : e).slice(0, 1500);
      fault(`${name} stopped: ${msg.slice(0, 300)}`);
      found.steps.push({ name, error: msg });
      await c.shot(`saving-${name}-error`).catch(() => '');
      // Get back to a page the next step can use.
      await stopLoad();
      try {
        await warmLaunch(`${name}: recovery launch`);
      } catch (e2) {
        log(`saving: recovery launch failed (${String(e2).slice(0, 300)}); a new session`);
        if (!dry) {
          try {
            await sh(`xcrun simctl boot ${c.udid}`, 600_000).catch(() => '');
            await sh(`xcrun simctl bootstatus ${c.udid} -b`, 900_000);
            await sh(`xcrun simctl launch ${c.udid} ${c.bundleId}`, 300_000);
            const nb = new AppiumBackend({ ...c.caps, 'appium:forceAppLaunch': false, 'appium:autoLaunch': false }, log);
            nb.transform = backend.transform;
            await nb.start();
            setBackend(nb);
          } catch (e3) {
            log(`saving: recovery: ${e3}`);
          }
        }
      }
    }
    save();
  };

  /** Checks a reopened level against what was saved. */
  const expectLevel = (s: any, want: { level: string; moves: number; stars: number }, where: string) => {
    if (s.session?.level !== want.level) fault(`${where}: opened ${s.session?.level ?? s.hash ?? 'nothing'} in place of ${want.level} (${shortSnap(s)})`);
    else if (s.session.moves !== want.moves) fault(`${where}: ${want.level} reopened with ${s.session.moves} moves, not ${want.moves}`);
    if (s.local.stars?.total !== want.stars) fault(`${where}: web storage holds ${s.local.stars?.total ?? 'no'} stars, not ${want.stars}`);
    if (s.copy.stars?.total !== want.stars) fault(`${where}: the app's copy holds ${s.copy.stars?.total ?? 'no'} stars, not ${want.stars}`);
    if (s.local.level?.moves !== want.moves || s.local.level?.level !== want.level) fault(`${where}: web storage's save is ${JSON.stringify(s.local.level)}`);
  };
  const wipeKeys = async () => {
    await page.evaluate((keys: string[]) => { keys.forEach((k) => localStorage.removeItem(k)); return keys.map((k) => localStorage.getItem(k)); }, KEYS);
    await sleep(3000);
  };
  const burners: { pids: string[] } = { pids: [] };
  const startLoad = async () => {
    const n = Number((await sh('sysctl -n hw.ncpu')).trim()) || 3;
    // Twice as many busy processes as cores (the first try, three times as many with their output left open, made
    // the Mac so slow that the simulator could not boot at all).
    const count = n * 2;
    const pids = (await sh(`for i in $(seq 1 ${count}); do (yes > /dev/null 2>&1 < /dev/null &) ; done; sleep 1; pgrep -x yes`, 60_000)).trim().split('\n').filter(Boolean);
    // Disk work too: the copy's read and the web view's storage both go to disk.
    const disk = (await sh(`(while :; do dd if=/dev/zero of=$TMPDIR/qa-disk-load bs=1m count=512 2>/dev/null; rm -f $TMPDIR/qa-disk-load; done) > /dev/null 2>&1 < /dev/null & echo $!`, 60_000)).trim();
    burners.pids = [...pids, disk];
    await sleep(20_000);
    log(`saving: load on: ${count} busy processes on ${n} cores, and a disk writer; load average after 20 s ${(await sh('sysctl -n vm.loadavg', 60_000)).trim()}`);
  };
  const stopLoad = async () => {
    await sh(`kill ${burners.pids.join(' ')} 2>/dev/null; pkill -x yes; pkill -f qa-disk-load; rm -f $TMPDIR/qa-disk-load; true`).catch(() => '');
    burners.pids = [];
  };

  // --- the run -----------------------------------------------------------------------------------------------
  const ids = (n: number) => LEVELS.find((l) => l.number === n)!;
  /** Ends the app at once, right after the move that `fire` makes in the page. */
  const terminateNow = async () => {
    const t = Date.now();
    await sh(`xcrun simctl terminate ${c.udid} ${c.bundleId}`, 120_000).catch((e) => log(`terminate: ${e}`));
    return Date.now() - t;
  };
  const launch = async (kind: string) => {
    await sleep(2000);
    const t0 = Date.now();
    await sh(`xcrun simctl launch ${c.udid} ${c.bundleId}`, 120_000);
    return afterLaunch(t0, kind);
  };
  const coldAfterTerminate = async (kind: string) => {
    const old = backend;
    await old.end();
    await sh(`xcrun simctl shutdown ${c.udid}`, 300_000).catch((e) => log(`shutdown: ${e}`));
    await sh(`xcrun simctl boot ${c.udid}`, 600_000).catch((e) => log(`boot: ${e}`));
    await sh(`xcrun simctl bootstatus ${c.udid} -b`, 900_000);
    const t0 = Date.now();
    await sh(`xcrun simctl launch ${c.udid} ${c.bundleId}`, 300_000);
    const nb = new AppiumBackend({ ...c.caps, 'appium:forceAppLaunch': false, 'appium:autoLaunch': false }, log);
    nb.transform = old.transform;
    await nb.start();
    setBackend(nb);
    return afterLaunch(t0, kind, 900_000);
  };
  /** Opens a level by its address, as a reload would, and passes its rules card by a touch. */
  const openByAddress = async (n: number) => {
    const level = ids(n);
    await page.evaluate((id: string) => { location.hash = `#/level/${id}`; return true; }, level.id);
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await sleep(1200);
    for (let i = 0; i < 3 && (await go.isVisible()); i++) {
      await go.tap();
      await sleep(3000);
    }
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, level.id, { timeout: 60_000 });
    await c.waitIdle(page);
  };
  const playHook = async (moves: unknown[]) => {
    for (const [i, m] of moves.entries()) {
      await page.waitForFunction(() => !(window as any).__riddle.getState().busy, undefined, { timeout: 60_000 });
      await page.evaluate((mv) => { (window as any).__riddle.getState().play(mv); return true; }, m);
      await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length >= k, i + 1, { timeout: 30_000 });
    }
    await page.waitForFunction(() => !(window as any).__riddle.getState().busy, undefined, { timeout: 60_000 });
  };
  /** Plays the last move and reads, in that same turn of the page's work, what it left in web storage. */
  const lastMove = (m: unknown) =>
    page.evaluate(([mv, pk, lk]: any[]) => {
      const s = (window as any).__riddle;
      const t = performance.now();
      s.getState().play(mv);
      const now = s.getState();
      return { status: now.status.kind, ended: now.ended, local: localStorage.getItem(pk), save: localStorage.getItem(lk), tookMs: performance.now() - t, at: Date.now() };
    }, [m, PROGRESS, LEVEL]);
  const session = () => page.evaluate(() => { const s = (window as any).__riddle?.getState(); return s ? { level: s.level.id, moves: s.moves.length, redo: s.future.length, status: s.status.kind, ended: s.ended } : null; });

  let base = 0;
  await step('setup', async () => {
    // No stars for levels 1, 12 and 35, and every other level solved (3 stars), so the totals tell a win apart.
    const others = Object.fromEntries(LEVELS.filter((l) => ![1, 12, 35].includes(l.number)).map((l) => [l.id, 3]));
    await page.evaluate(([k, st]: any[]) => { localStorage.setItem(k, JSON.stringify({ stars: st })); localStorage.setItem('riddle-games:level:v1', ''); history.replaceState(null, '', location.pathname); return true; }, [PROGRESS, others]);
    await sleep(2000);
    await sh(`xcrun simctl terminate ${c.udid} ${c.bundleId}`, 120_000).catch(() => '');
    const r = await launch('setup launch');
    await sleep(3000);
    const s = await snap();
    log(`winsave: setup: ${shortSnap(s)}`);
    base = s.local.stars?.total ?? 0;
    if (s.local.stars?.total !== s.copy.stars?.total) fault(`setup: web storage holds ${s.local.stars?.total} stars, the app's copy ${s.copy.stars?.total}`);
    return { launch: r, snap: s };
  });

  let won = 0;
  for (const [n, cold] of [[1, false], [12, false], [35, false], [12, true]] as const) {
    await step(`win-${n}${cold ? '-cold' : ''}`, async () => {
      const level = ids(n);
      if (cold) {
        // Level 12 once more, from no stars for it: taken out of both copies by a reset of that level's stars.
        await page.evaluate(([k, id]: any[]) => { const v = JSON.parse(localStorage.getItem(k)!); delete v.stars[id]; localStorage.setItem(k, JSON.stringify(v)); return true; }, [PROGRESS, level.id]);
        // The copy too, through the app's own store.
        await page.evaluate(([k]: any[]) => { const w = window as any; const C = w.Capacitor; const v = localStorage.getItem(k); (C?.Plugins?.Preferences ? C.Plugins.Preferences.set({ key: k, value: v }) : C.nativePromise('Preferences', 'set', { key: k, value: v })); return true; }, [PROGRESS]);
        await sleep(3000);
        // A fresh start, so that the game's own state holds no stars for it either.
        await sh(`xcrun simctl terminate ${c.udid} ${c.bundleId}`, 120_000).catch(() => '');
        await launch('level 12 stars taken out');
        await sleep(3000);
        const s0 = await snap();
        log(`winsave: level 12 taken out: ${shortSnap(s0)}`);
        won -= 3;
      }
      await openByAddress(n);
      await playHook(level.moves.slice(0, -1));
      const at = await lastMove(level.moves[level.moves.length - 1]);
      const ms = await terminateNow();
      log(`winsave: level ${n}: winning move: status ${at.status}, card up ${at.ended}; stars in web storage at the move: ${JSON.stringify(starsOf(at.local)?.stars?.[level.id] ?? null)}; terminate took ${ms} ms`);
      if (at.status !== 'won') fault(`level ${n}: the last move did not win (${at.status})`);
      if (at.ended) fault(`level ${n}: the card was already up at the move`);
      if ((starsOf(at.local)?.stars?.[level.id] ?? 0) !== 3) fault(`level ${n}: no stars in web storage at the winning move`);
      won += 3;
      const r = cold ? await coldAfterTerminate(`level ${n} won, ended, cold boot`) : await launch(`level ${n} won, ended before the card`);
      await sleep(3000);
      const s = await snap();
      const sess = await session();
      log(`winsave: level ${n} after the launch: ${shortSnap(s)}; session ${JSON.stringify(sess)}`);
      if ((s.local.stars?.stars?.[level.id] ?? 0) !== 3) fault(`level ${n}: web storage lost the win (${JSON.stringify(s.local.stars?.stars?.[level.id] ?? null)})`);
      if ((s.copy.stars?.stars?.[level.id] ?? 0) !== 3) fault(`level ${n}: the app's copy lost the win (${JSON.stringify(s.copy.stars?.stars?.[level.id] ?? null)})`);
      if (s.local.stars?.total !== base + won) fault(`level ${n}: web storage holds ${s.local.stars?.total} stars, not ${base + won}`);
      if (sess) fault(`level ${n}: a level opened after the win (${JSON.stringify(sess)}), not the map`);
      const shotFile = await c.shot(`winsave-L${n}${cold ? '-cold' : ''}-after`);
      return { move: at, terminateMs: ms, launch: r, snap: s, shot: shotFile };
    });
  }

  for (const [n, when] of [[1, 'before'], [5, 'before'], [5, 'on']] as const) {
    await step(`loss-${n}-${when}-card`, async () => {
      const level = ids(n);
      const path = lossPath(await levelRules(level.dir))!;
      await openByAddress(n);
      await playHook(path.slice(0, -1));
      let at: any;
      if (when === 'before') at = await lastMove(path[path.length - 1]);
      else {
        await page.evaluate((mv) => { (window as any).__riddle.getState().play(mv); return true; }, path[path.length - 1]);
        await page.getByRole('dialog', { name: 'Oh no!' }).waitFor({ state: 'visible', timeout: 120_000 });
        await sleep(1500);
        at = await page.evaluate(([lk]: any[]) => ({ status: (window as any).__riddle.getState().status.kind, ended: (window as any).__riddle.getState().ended, save: localStorage.getItem(lk) }), [LEVEL]);
      }
      const ms = await terminateNow();
      log(`winsave: level ${n} lost (${when} the card): ${JSON.stringify({ status: at.status, ended: at.ended, save: at.save })}; terminate took ${ms} ms`);
      const r = await launch(`level ${n} lost, ended ${when} the card`);
      await page.waitForFunction(() => !!(window as any).__riddle?.getState() || !!document.querySelector('[aria-label="About and settings"]'), undefined, { timeout: 120_000 }).catch(() => undefined);
      await sleep(3000);
      const sess = await session();
      const s = await snap();
      log(`winsave: level ${n} after the launch: ${shortSnap(s)}; session ${JSON.stringify(sess)}`);
      if (!sess || sess.level !== level.id) fault(`level ${n}: did not reopen after the loss (${s.hash || 'map'})`);
      else {
        if (sess.moves !== path.length - 1) fault(`level ${n}: reopened with ${sess.moves} moves, not ${path.length - 1}`);
        if (sess.redo !== 1) fault(`level ${n}: reopened with ${sess.redo} moves to redo, not 1`);
        if (sess.status !== 'playing') fault(`level ${n}: reopened ${sess.status}`);
        // The rules card, then Redo by a touch, the loss card, and its Undo by a touch.
        const go = page.getByRole('button', { name: "Let's go!" });
        await go.waitFor({ state: 'visible', timeout: 120_000 });
        await sleep(1200);
        for (let i = 0; i < 3 && (await go.isVisible()); i++) {
          await go.tap();
          await sleep(3000);
        }
        await page.getByRole('button', { name: 'Redo' }).first().tap();
        const lost = page.getByRole('dialog', { name: 'Oh no!' });
        await lost.waitFor({ state: 'visible', timeout: 120_000 });
        await sleep(1500);
        await lost.getByRole('button', { name: 'Undo' }).tap();
        await sleep(3000);
        const after = await session();
        log(`winsave: level ${n}: Redo, then the card's Undo, by touches: ${JSON.stringify(after)}`);
        if (after?.status !== 'playing' || after.moves !== path.length - 1) fault(`level ${n}: Redo and Undo left ${JSON.stringify(after)}`);
      }
      const shotFile = await c.shot(`winsave-L${n}-loss-${when}`);
      // Back to the map, which clears the level, for the next step.
      await page.evaluate(() => { location.hash = '#/'; return true; });
      await sleep(3000);
      return { move: at, terminateMs: ms, launch: r, snap: s, session: sess, shot: shotFile };
    });
  }
  log(`winsave: done, ${faults.length} faults`);
  save();
}
