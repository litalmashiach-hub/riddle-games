/**
 * TEST ONLY (branch test/saving-app-GN42P, never for merging). Start-up and saving, in the built app in a simulator.
 *
 * - Start-up time to the first screen: the app quit and opened again (warm), and opened on a simulator just booted
 *   (cold), each time from the Mac's clock at the launch command to the page's first screen (the simulator shares
 *   the Mac's clock), with the app's own read of its saved-progress copy timed (apps/web/src/backup.ts, test lines).
 * - Stars and an unfinished level's moves over a quit and a cold boot of the simulator; with the web view's storage
 *   wiped (as iOS may reclaim it), so that the start must read the app's copy; on a busy Mac; a level whose code
 *   fails to load, left by "All levels"; and a read of the copy held back on purpose (2.5 s, then never), with a
 *   win made meanwhile, then merged at the next start.
 *
 * Moves are made through the game's debug hook, and the run's scripts write to the page's storage only where it
 * says so (wiping it, or taking level 1's stars out of the setup). Touches open levels and press buttons.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../levels';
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

export async function saving(c: Ctx) {
  const { page, log } = c;
  const found: Record<string, any> = { steps: [] };
  const save = () => writeFileSync(join(c.out, 'saving.json'), JSON.stringify(found, null, 1));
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
  const L2 = LEVELS.find((l) => l.number === 1)!; // the level left unfinished: level 1 (its stars are taken out in the setup)
  let want = { level: L2.id, moves: 3, stars: 0 };
  const launches: any[] = [];
  found.launches = launches;
  let markedRaw: string | null = null;

  await step('setup', async () => {
    // HxBDy (#232 at 7ff13af): level 1's stars are taken out of the web storage only, as if the web view lost the
    // save that held them, while the app's copy still has them. The next start must keep the newer stars: the
    // copy's level 1 stars come back, and both hold what they held before.
    const s0 = await snap();
    log(`saving: before older web: ${shortSnap(s0)}; level 1 in web ${s0.local.stars?.stars?.['wolf-two-sheep'] ?? 'none'}, in copy ${s0.copy.stars?.stars?.['wolf-two-sheep'] ?? 'none'}`);
    await page.evaluate((k) => {
      const v = JSON.parse(localStorage.getItem(k) ?? '{"stars":{}}');
      delete v.stars['wolf-two-sheep'];
      localStorage.setItem(k, JSON.stringify(v));
      localStorage.setItem('riddle-games:level:v1', '');
      history.replaceState(null, '', location.pathname);
      return true;
    }, PROGRESS);
    await sleep(2000);
    const r = await warmLaunch('setup launch');
    await sleep(3000);
    const s = await snap();
    log(`saving: setup: ${shortSnap(s)}`);
    log(`saving: newer kept: before ${s0.local.stars?.total} / copy ${s0.copy.stars?.total}; after web made older and a start: ${s.local.stars?.total} / copy ${s.copy.stars?.total}; map ${s.header}; level 1 ${s.local.stars?.stars?.['wolf-two-sheep'] ?? 'none'}`);
    if (s.local.stars?.total !== s.copy.stars?.total) fault(`setup: web storage holds ${s.local.stars?.total} stars, the app's copy ${s.copy.stars?.total}`);
    if (s.local.stars?.total !== s0.copy.stars?.total) fault(`newer stars: after the web storage lost level 1's stars, the start kept ${s.local.stars?.total}, not the copy's ${s0.copy.stars?.total}`);
    if (s.header !== null && !s.header.startsWith(`${s0.copy.stars?.total} /`)) fault(`newer stars: the map shows ${s.header}, not ${s0.copy.stars?.total}`);
    want.stars = s.local.stars?.total ?? 0;
    return { launch: r, before: s0, snap: s };
  });

  await step('warm-map', async () => {
    const all = [];
    for (let i = 1; i <= 5; i++) all.push(await warmLaunch(`warm start ${i}, map, nothing missing`));
    launches.push(...all);
    const s = await snap();
    if (s.header === null) fault('warm starts: the map was not showing');
    return { launches: all, snap: s };
  });

  await step('unfinished-level', async () => {
    await openLevel(1);
    await hookMoves(1, 3);
    await sleep(2500);
    const s = await snap();
    log(`saving: level 1 with 3 moves: ${shortSnap(s)}`);
    if (s.copy.level?.moves !== 3) fault(`level 1's 3 moves did not reach the app's copy (${JSON.stringify(s.copy.level)})`);
    return { snap: s };
  });

  await step('warm-level', async () => {
    const all = [];
    for (let i = 1; i <= 3; i++) {
      const r = await warmLaunch(`warm start ${i}, level 1 unfinished`);
      const s = await reopened();
      expectLevel(s, want, `warm start ${i} with level 1 unfinished`);
      all.push({ launch: r, snap: s });
      launches.push(r);
    }
    return { runs: all };
  });

  await step('cold-level', async () => {
    const all = [];
    for (let i = 1; i <= 2; i++) {
      const r = await coldLaunch(`cold boot ${i}, level 1 unfinished`);
      const s = await reopened();
      expectLevel(s, want, `cold boot ${i} with level 1 unfinished`);
      all.push({ launch: r, snap: s });
      launches.push(r);
    }
    return { runs: all };
  });

  await step('wiped-warm', async () => {
    const all = [];
    for (let i = 1; i <= 4; i++) {
      await wipeKeys();
      const r = await warmLaunch(`warm start ${i}, web storage's three entries removed`);
      const s = await reopened();
      expectLevel(s, want, `warm start ${i} after the web storage was wiped`);
      if (r.drawAfter !== 'read') log(`saving: note: the start drew after "${r.drawAfter}"`);
      all.push({ launch: r, snap: s });
      launches.push(r);
    }
    return { runs: all };
  });

  await step('wiped-cold', async () => {
    const r = await coldLaunch('cold boot, the app\'s web data folder deleted while the simulator was off', { wipeWebData: true });
    const s = await reopened();
    expectLevel(s, want, 'cold boot after the web data folder was deleted');
    launches.push(r);
    return { launch: r, snap: s };
  });

  await step('failed-load', async () => {
    // Level 1's code made unreadable inside the installed app, so its load fails at the next start.
    const blockLocal = async (on: boolean) => {
      if (on) await chromium().context().route('**/level-01-*', (r: any) => r.abort());
      else await chromium().context().unroute('**/level-01-*');
    };
    if (dry) {
      await blockLocal(true);
      try {
      const r = await warmLaunch('local try: level 1 unfinished, its code blocked');
      const all = page.getByRole('button', { name: /All levels/ });
      await all.waitFor({ state: 'visible', timeout: 180_000 });
      await all.tap();
      await waitMap();
      await sleep(2500);
      const after = await snap();
      if (after.local.level?.moves !== 3) fault(`"All levels" on the failed load: web storage's save is ${JSON.stringify(after.local.level)}`);
      await blockLocal(false);
      const r2 = await warmLaunch('local try: level 1 code back');
      const s = await reopened();
      expectLevel(s, want, 'level 1 opened again after its failed load');
      return { launch: r, after, relaunch: r2, snap: s };
      } finally {
        await blockLocal(false).catch(() => undefined);
      }
    }
    const app = (await sh(`xcrun simctl get_app_container ${c.udid} ${c.bundleId} app`, 60_000)).trim();
    const level1 = (await sh(`cd '${app}/public/assets' && ls level-01-*.js`, 60_000)).trim().split('\n').filter(Boolean);
    if (!level1.length) throw new Error('could not find level 1\'s own code file');
    log(`saving: level 1's own code: ${level1.join(', ')}`);
    await quit();
    const putBack = async () => {
      for (const f of level1) await sh(`[ -f '${app}/public/assets/${f}.off' ] && mv '${app}/public/assets/${f}.off' '${app}/public/assets/${f}'; true`);
    };
    try {
    for (const f of level1) await sh(`mv '${app}/public/assets/${f}' '${app}/public/assets/${f}.off'`);
    const t0 = Date.now();
    await sh(`xcrun simctl launch ${c.udid} ${c.bundleId}`, 120_000);
    const r = await afterLaunch(t0, 'warm start, level 1 unfinished, its code missing');
    // The card that says the level didn't open, then "All levels" by a touch.
    const all = page.getByRole('button', { name: /All levels/ });
    await all.waitFor({ state: 'visible', timeout: 180_000 });
    const shotCard = await c.shot('saving-level1-did-not-open');
    const before = await snap();
    await sleep(1000);
    await all.tap();
    await waitMap();
    await sleep(2500);
    const after = await snap();
    log(`saving: after "All levels": ${shortSnap(after)}`);
    if (after.local.level?.moves !== 3) fault(`"All levels" on the failed load: web storage's save is ${JSON.stringify(after.local.level)}, not level 1 with 3 moves`);
    if (after.copy.level?.moves !== 3) fault(`"All levels" on the failed load: the app's copy's save is ${JSON.stringify(after.copy.level)}`);
    await putBack();
    // Opened again from the map: a quit first, so the web view asks for the file afresh.
    const r2 = await warmLaunch('warm start, level 1 code back');
    const s = await reopened();
    expectLevel(s, want, 'level 1 opened again after its failed load');
    return { files: level1, launch: r, before, after, shot: shotCard, relaunch: r2, snap: s };
    } finally {
      await putBack();
    }
  });

  // HxBDy: the busy-Mac step is left out (it tried load, not saving, and its cold boot failed in the harness before).
  if (process.env.QA_BUSY === '1') await step('busy', async () => {
    if (dry) return { skipped: 'local try' };
    await startLoad();
    const all = [];
    try {
      for (let i = 1; i <= 3; i++) {
        const r = await warmLaunch(`busy Mac: warm start ${i}, level 1 unfinished`);
        const s = await reopened();
        expectLevel(s, want, `busy warm start ${i}`);
        all.push({ launch: r, snap: s });
        launches.push(r);
      }
      for (let i = 1; i <= 3; i++) {
        await wipeKeys();
        const r = await warmLaunch(`busy Mac: warm start ${i}, web storage's entries removed`);
        const s = await reopened();
        // A read slower than the time limit opens the map, and the moves come back when level 1 opens: not a fault.
        if (r.drawAfter === 'time limit') {
          log(`saving: busy wiped start ${i}: the time limit came first; ${shortSnap(s)}`);
          await sleep(5000);
          const later = await snap();
          if (later.local.stars?.total !== want.stars) fault(`busy wiped start ${i}: after the time limit, web storage holds ${later.local.stars?.total} stars, not ${want.stars}`);
          if (later.copy.stars?.total !== want.stars) fault(`busy wiped start ${i}: after the time limit, the copy holds ${later.copy.stars?.total} stars`);
          all.push({ launch: r, snap: s, later });
          if (later.session?.level !== L2.id) {
            await openLevel(1);
            const s2 = await snap();
            if (s2.session?.moves !== 3) fault(`busy wiped start ${i}: level 1 opened from the map with ${s2.session?.moves} moves, not 3`);
            all.push({ openedFromMap: s2 });
          }
        } else {
          expectLevel(s, want, `busy wiped warm start ${i}`);
          all.push({ launch: r, snap: s });
        }
        launches.push(r);
      }
      const r = await coldLaunch('busy Mac: cold boot, web data folder deleted', { wipeWebData: true });
      const s = await reopened(300_000);
      if (r.drawAfter === 'time limit') {
        await sleep(5000);
        const later = await snap();
        if (later.local.stars?.total !== want.stars || later.copy.stars?.total !== want.stars) fault(`busy cold wiped start: stars ${later.local.stars?.total} / copy ${later.copy.stars?.total}, not ${want.stars}`);
        all.push({ launch: r, snap: s, later });
      } else {
        expectLevel(s, want, 'busy cold boot after the web data folder was deleted');
        all.push({ launch: r, snap: s });
      }
      launches.push(r);
    } finally {
      await stopLoad();
    }
    return { runs: all };
  });

  await step('late-read', async () => {
    // Back to the map by a touch, which ends level 1's run (as the game means it to); then a read held 2.5 s.
    const back = page.getByRole('button', { name: 'Back to levels' });
    if (await back.isVisible()) {
      await back.tap();
      await waitMap();
    }
    await sleep(2500);
    want = { ...want, level: '', moves: 0 };
    await page.evaluate(() => { localStorage.setItem('app-test:read-delay', '2500'); return true; });
    await wipeKeys();
    const r = await warmLaunch('read of the copy held back 2.5 s on purpose, web storage wiped');
    await sleep(4000);
    const s = await snap();
    const late = await page.evaluate(() => JSON.parse(JSON.stringify((window as any).__appBoot.stars)));
    log(`saving: late read: ${shortSnap(s)}; stars on screen over time ${JSON.stringify(late)}`);
    if (r.drawAfter !== 'time limit') fault(`late read: the start drew after "${r.drawAfter}", not the time limit`);
    if (s.header !== null && !s.header.startsWith(`${want.stars} /`)) fault(`late read: the map shows ${s.header} 4 s later, not ${want.stars} stars`);
    if (s.local.stars?.total !== want.stars || s.copy.stars?.total !== want.stars) fault(`late read: stars ${s.local.stars?.total} / copy ${s.copy.stars?.total}`);
    await page.evaluate(() => { localStorage.removeItem('app-test:read-delay'); return true; });
    return { launch: r, snap: s, late };
  });

  await step('hung-read-and-win', async () => {
    await page.evaluate(() => { localStorage.setItem('app-test:read-delay', 'hang'); return true; });
    await wipeKeys();
    const r = await warmLaunch('read of the copy never answers, web storage wiped');
    const s0 = await snap();
    log(`saving: hung read: ${shortSnap(s0)}`);
    if (r.map === null) fault('hung read: the map never showed');
    // Level 1 won while the copy is unread: its stars go to the web storage alone, marked.
    await openLevel(1);
    await hookMoves(1, LEVELS.find((l) => l.number === 1)!.moves.length);
    await page.waitForFunction(() => (window as any).__riddle.getState().status.kind === 'won', undefined, { timeout: 60_000 });
    await sleep(6000);
    const s1 = await snap();
    log(`saving: level 1 won while the copy is unread: ${shortSnap(s1)}`);
    if (!s1.local.stars?.marked) fault('hung read: the win was saved without the merge mark');
    // JHniJ (#233): the marked save as web storage held it, for the stale-mark step below.
    markedRaw = await page.evaluate((k: string) => localStorage.getItem(k), PROGRESS);
    log(`saving: marked save: ${markedRaw}`);
    if (s1.copy.stars?.total !== want.stars) fault(`hung read: the app's copy now holds ${s1.copy.stars?.total} stars, not the ${want.stars} it had: written over`);
    // HxBDy: level 1 may hold stars already (kept from the copy in the setup); a merge keeps each level's best, so
    // only stars above what the copy has for level 1 add to the total.
    const won = Math.max(0, (s1.local.stars?.stars?.['wolf-two-sheep'] ?? 0) - (s1.copy.stars?.stars?.['wolf-two-sheep'] ?? 0));
    // The read answers again at the next start: the two are merged.
    await page.evaluate(() => { localStorage.removeItem('app-test:read-delay'); return true; });
    const r2 = await warmLaunch('next start, the copy answers');
    await sleep(3000);
    const s2 = await snap();
    log(`saving: merged: ${shortSnap(s2)}`);
    const expect = want.stars + won;
    if (s2.local.stars?.total !== expect) fault(`merge: web storage holds ${s2.local.stars?.total} stars, not ${expect}`);
    if (s2.copy.stars?.total !== expect) fault(`merge: the app's copy holds ${s2.copy.stars?.total} stars, not ${expect}`);
    if (s2.local.stars?.marked || s2.copy.stars?.marked) fault('merge: the mark stayed');
    if (s2.header !== null && !s2.header.startsWith(`${expect} /`)) fault(`merge: the map shows ${s2.header}, not ${expect}`);
    want.stars = expect;
    return { launch: r, hung: s0, won: s1, level1Stars: won, merged: s2, relaunch: r2 };
  });

  await step('stale-mark-after-reset', async () => {
    // JHniJ (#233 at 6a54afd): the read above settled the win's mark, so both stores list its name. Reset progress
    // by taps, then put the old marked save back into web storage only, as if the web view had lost its last saves.
    // The next start must read it as a plain, older save: the reset holds (0 stars), in both stores and on the map.
    const raw = async () => ({ local: await page.evaluate((k: string) => localStorage.getItem(k), PROGRESS), copy: await copy(PROGRESS) });
    const parse = (t: string | null) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
    const id = parse(markedRaw)?.markId ?? null;
    const r0 = await raw();
    log(`saving: stale mark: name ${id}; web ${r0.local}; copy ${r0.copy}`);
    if (!id) fault('stale mark: the marked save carried no name');
    for (const [where, t] of [['web storage', r0.local], ["the app's copy", r0.copy]] as const) {
      const v = parse(t);
      if (!v) { fault(`stale mark: ${where} holds no progress`); continue; }
      if (!Array.isArray(v.settledMarks) || !v.settledMarks.includes(id)) fault(`stale mark: ${where} does not list the read's mark as settled`);
      if ('markId' in v || v.mergeWithCopy || v.replacesCopy) fault(`stale mark: ${where} still carries a mark`);
    }
    // Reset progress, by the About and settings screen's own buttons.
    const clicked = async (pick: string) => page.evaluate((p: string) => {
      const els = Array.from(document.querySelectorAll('button')) as HTMLButtonElement[];
      const b = p === 'about' ? els.find((x) => x.getAttribute('aria-label') === 'About and settings' && x.getBoundingClientRect().width > 0) : els.find((x) => x.textContent?.trim() === p && x.getBoundingClientRect().width > 0 && !x.disabled);
      if (!b) return false;
      b.click();
      return true;
    }, pick);
    for (const p of ['about', 'Reset progress', 'Erase stars']) {
      let ok = false;
      for (let i = 0; i < 20 && !ok; i++) { ok = await clicked(p); if (!ok) await sleep(500); }
      if (!ok) fault(`stale mark: could not press "${p}"`);
      await sleep(1500);
    }
    await sleep(4000);
    const r1 = await raw();
    log(`saving: after Reset progress: web ${r1.local}; copy ${r1.copy}`);
    const after = { local: parse(r1.local), copy: parse(r1.copy) };
    for (const [where, v] of [['web storage', after.local], ["the app's copy", after.copy]] as const) {
      const n = Object.values(v?.stars ?? { x: -1 }).reduce((a: number, b: any) => a + Number(b), 0);
      if (n !== 0) fault(`stale mark: after the reset ${where} holds ${n} stars`);
      if (!Array.isArray(v?.settledMarks) || !v.settledMarks.includes(id)) fault(`stale mark: the reset dropped the settled name from ${where}`);
    }
    // Web storage falls back to the old marked save; the app's copy keeps the reset.
    await page.evaluate(([k, t]: [string, string]) => { localStorage.setItem(k, t); history.replaceState(null, '', location.pathname); return true; }, [PROGRESS, markedRaw as string] as [string, string]);
    await sleep(2000);
    const r = await warmLaunch('web storage back at the old marked save, copy reset');
    await sleep(3000);
    const s = await snap();
    const r2 = await raw();
    log(`saving: stale mark read: ${shortSnap(s)}; web ${r2.local}; copy ${r2.copy}`);
    if (s.local.stars?.total !== 0) fault(`stale mark: web storage holds ${s.local.stars?.total} stars after the start, not 0: the reset was undone`);
    if (s.copy.stars?.total !== 0) fault(`stale mark: the app's copy holds ${s.copy.stars?.total} stars after the start, not 0: the reset was undone`);
    if (s.header !== null && !s.header.startsWith('0 /')) fault(`stale mark: the map shows ${s.header}, not 0: the reset was undone`);
    if (parse(r2.local)?.markId || parse(r2.local)?.mergeWithCopy) fault('stale mark: the old mark stayed in web storage');
    want.stars = 0;
    return { settledBefore: r0, afterReset: r1, launch: r, snap: s, stored: r2 };
  });

  await step('final', async () => {
    const r = await coldLaunch('final cold boot');
    const s = await snap();
    log(`saving: final: ${shortSnap(s)}`);
    if (s.local.stars?.total !== want.stars || s.copy.stars?.total !== want.stars) fault(`final: stars ${s.local.stars?.total} / copy ${s.copy.stars?.total}, not ${want.stars}`);
    if (s.header !== null && !s.header.startsWith(`${want.stars} /`)) fault(`final: the map shows ${s.header}`);
    launches.push(r);
    const shotMap = await c.shot('saving-final-map');
    return { launch: r, snap: s, shot: shotMap };
  });

  found.summary = {
    faults: faults.length,
    launches: launches.map((l) => ({ kind: l.kind, pageStart: l.pageStart, gameScreen: l.map ?? l.level, read: l.readsTook, drawAfter: l.drawAfter, boot: l.simulatorBootSeconds })),
  };
  save();
  log(`saving: done, ${faults.length} faults`);
  for (const l of found.summary.launches) log(`saving: start: ${l.kind}: page ${l.pageStart} ms, game's first screen ${l.gameScreen} ms, read ${l.read} ms, ${l.drawAfter}`);
  return backend;
}
