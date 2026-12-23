/**
 * TEST ONLY (NLfbo, never for merging). Plays one build of the app and measures its sound (sound-hooks.ts).
 *   tsx e2e/app/sound-run.ts --backend appium|chromium --build new|old --out <dir> [--caps <json>] [--bundle-id <id>] [--dist <dir>]
 * Every touch is a real one, except the first five moves of level 19, which go through the debug hook.
 * Leaves run-log.txt, marks.jsonl (what happened when), info.json, blocks-<part>.json (ten readings a second) and pcm-*.raw.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS } from '../levels';
import { PLAYERS } from '../taps/players';
import { Taps } from '../taps/harness';
import { AppiumBackend, ChromiumBackend, serve } from './backends';
import { FakePage, sleep, type Backend } from './fake-page';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] ?? 'true']] : acc), []));
const out = resolve(args.out);
mkdirSync(join(out, 'shots'), { recursive: true });
(globalThis as any).__outDir = out;
const t0 = Date.now();
const log = (s: string) => {
  const line = `${((Date.now() - t0) / 1000).toFixed(1).padStart(7)}s ${s}`;
  console.log(line);
  appendFileSync(join(out, 'run-log.txt'), line + '\n');
};

let backend: Backend & { exec: any; background?(s: number): Promise<void> };
let reload: () => Promise<void>;
let relaunch: () => Promise<void>;
let away: (s: number) => Promise<void>;
let end: () => Promise<void>;

async function open() {
  if (args.backend === 'chromium') {
    const srv = await serve(resolve(args.dist));
    const b = new ChromiumBackend(srv.url, { width: 852, height: 393 });
    await b.start();
    backend = b as any;
    reload = relaunch = async () => { await b.page.goto('about:blank'); await b.page.goto(srv.url); };
    away = async (s) => {
      const hide = (h: boolean) => b.page.evaluate((x: boolean) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (x ? 'hidden' : 'visible') }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, h);
      await hide(true); await sleep(s * 1000); await hide(false);
    };
    end = async () => { await b.end(); srv.close(); };
    return;
  }
  const b = new AppiumBackend(JSON.parse(args.caps), log);
  await b.start();
  log(`web view ${b.webview}, ${b.size().width} by ${b.size().height}`);
  backend = b as any;
  const bundle = args['bundle-id'];
  reload = async () => { await b.exec('() => { setTimeout(() => location.reload(), 50); return true; }'); await sleep(4000); await b.toWebview(); };
  relaunch = async () => { await b.terminate(bundle).catch((e) => log(`terminate: ${e}`)); await sleep(2000); await b.activate(bundle); await sleep(5000); await b.toWebview(); };
  away = async (s) => { await b.background(s); await sleep(500); await b.toWebview(); };
  end = () => b.end();
  log(`calibration: ${await b.calibrate()}`);
}

async function main() {
  await open();
  const page = new FakePage(backend);
  const mark = async (name: string, more: object = {}) => {
    const row = { name, wall: Date.now(), ...more };
    appendFileSync(join(out, 'marks.jsonl'), JSON.stringify(row) + '\n');
    log(`mark ${name}`);
    return row.wall;
  };
  const infos: Record<string, unknown> = {};
  const info = async (name: string) => {
    const i: any = await backend.exec('() => ({ ...window.__snd.info(), page: window.__appFaults })').catch((e: unknown) => ({ failed: String(e).slice(0, 300) }));
    infos[name] = i;
    writeFileSync(join(out, 'info.json'), JSON.stringify(infos, null, 1));
    const e = i.engines?.[0];
    log(`info ${name}: engines ${i.engines?.length}; ${e ? `${e.state}, clock ${e.clock?.toFixed(2)}, ${e.rate} Hz, plays into ${e.destination}; limiters ${JSON.stringify(e.limiters)}; into it ${JSON.stringify(e.intoLimiter)}; meter ${e.meter}, ${e.blocks} readings, ${e.lost} frames missed` : ''}; calls ${JSON.stringify(i.calls)}; audio session ${i.session}; errors ${JSON.stringify(i.errors)}; page errors ${JSON.stringify(i.page?.pageErrors)}, console ${JSON.stringify(i.page?.consoleErrors)}`);
    return i;
  };
  let from = Date.now();
  /** Everything measured since the last part ended. Read before each relaunch, which empties the page. */
  const save = async (part: string) => {
    const b = await backend.exec(`(f) => window.__snd.blocks(f)`, from - 60_000).catch((e: unknown) => { log(`readings of ${part}: ${String(e).slice(0, 200)}`); return []; });
    writeFileSync(join(out, `blocks-${part}.json`), JSON.stringify(b));
    log(`part ${part}: ${b.length} readings kept`);
    from = Date.now();
  };
  const shot = (name: string) => backend.screenshot(join(out, 'shots', `${name}.png`)).catch((e) => log(`shot ${name}: ${String(e).slice(0, 100)}`));
  const waitMap = () => page.getByRole('button', { name: 'About and settings' }).waitFor({ timeout: 120_000 });
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const sw = (name: string) => page.getByRole('switch', { name, exact: true });
  const setSwitch = async (name: string, on: boolean) => {
    const now = await sw(name).evaluate((el) => el.getAttribute('aria-checked') === 'true');
    if (now !== on) await sw(name).tap();
    await mark(`${name.toLowerCase()} ${on ? 'on' : 'off'}`, { was: now });
    await sleep(1000);
  };
  const key = async (k: string, v: string) => backend.exec(`(a) => { localStorage.setItem(a[0], a[1]); return true; }`, [k, v]);
  const settings = async () => { await button('About and settings').tap(); await sw('Music').waitFor(); await sleep(800); };
  const toMap = async () => { await button(/^(Levels, back to the map|Back to levels)$/).tap(); await waitMap(); await sleep(1200); };
  /** Opens and closes the settings: each touch makes the game's own click, the same sound every time. */
  const clicks = async (name: string, times = 3) => {
    await sleep(1500);
    await mark(`${name} from`);
    for (let i = 0; i < times; i++) { await sw('Music').waitFor(); await toMap(); await button('About and settings').tap(); await sleep(1500); }
    await mark(`${name} to`);
  };
  const music = async (name: string, s = 24) => { await mark(`${name} from`); await sleep(s * 1000); await mark(`${name} to`); };
  const state = () => page.evaluate(() => { const s = (window as any).__riddle.getState(); return { moves: s.moves.length, kind: s.status.kind, busy: !!s.busy, id: s.level.id }; });
  const idle = () => page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.status.kind !== 'playing' || !s.busy; }, undefined, { timeout: 90_000 });
  const openLevel = async (n: number) => {
    const level = LEVELS.find((l) => l.number === n)!;
    const card = button(new RegExp(`^Level ${n}: `));
    await card.waitFor({ state: 'attached' });
    await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
    await sleep(800);
    await card.tap();
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id && (window as any).__taps.ready(), level.id, { timeout: 180_000 });
    const go = button("Let's go!");
    await go.waitFor({ timeout: 60_000 });
    await sleep(1500);
    for (let i = 0; i < 3 && (await go.isVisible()); i++) { await go.tap(); await go.waitFor({ state: 'hidden', timeout: 30_000 }).catch(() => undefined); }
    await idle();
    await sleep(3000);
    return level;
  };
  const playLevel1 = async (name: string) => {
    const level = await openLevel(1);
    const taps = new Taps(page as any, level, page.viewportSize());
    await mark(`${name} from`);
    const player = PLAYERS[level.id];
    let byTaps = 0;
    for (const [i, move] of level.moves.entries()) {
      taps.step = i + 1;
      const last = i === level.moves.length - 1;
      if (last) log(`recording: ${await backend.exec('() => window.__snd.rec(true)').catch((e: unknown) => String(e))}`);
      try {
        await player.move(taps, move, (await taps.snapshot()).state, i);
        await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 30_000 });
        byTaps++;
      } catch (e) {
        log(`move ${i + 1} not by touch: ${String(e).slice(0, 300)}`);
        if ((await state()).moves === i) await page.evaluate((m) => { (window as any).__riddle.getState().play(m); return true; }, move);
      }
      await mark(`${name} move ${i + 1}`);
      await idle();
    }
    await page.getByRole('heading', { name: 'Solved!' }).waitFor({ timeout: 90_000 });
    await sleep(6000);
    await mark(`${name} to`, { byTaps, of: level.moves.length, ...(await state()) });
    await backend.exec('() => window.__snd.rec(false)').catch(() => undefined);
    const bufs: Buffer[] = [];
    for (let s = 0; s < 60; s++) {
      const b64: string | null = await backend.exec('(s) => window.__snd.pcm(s)', s).catch(() => null);
      if (!b64) break;
      bufs.push(Buffer.from(b64, 'base64'));
    }
    if (bufs.length) writeFileSync(join(out, `pcm-${name.replace(/\W+/g, '-')}.raw`), Buffer.concat(bufs));
    log(`${name}: ${byTaps} of ${level.moves.length} moves by touch; ${bufs.length} s recorded in the page`);
    await shot(name.replace(/\W+/g, '-'));
  };
  const part = async (name: string, f: () => Promise<void>) => {
    if (args.parts && !args.parts.split(',').includes(name[0])) return;
    log(`== ${name}`);
    try { await f(); } catch (e) { log(`PART FAILED ${name}: ${String(e instanceof Error ? e.stack : e).slice(0, 900)}`); await shot(`failed-${name}`); process.exitCode = 1; }
    await info(`end of ${name}`);
    await save(name);
  };

  // Every level before 20 open, SD graphics, and few frames, since a hosted Mac has no graphics chip.
  await waitMap();
  await key('riddle-games:progress:v1', JSON.stringify({ stars: Object.fromEntries(LEVELS.filter((l) => l.number < 20).map((l) => [l.id, 3])) }));
  if (args.backend !== 'chromium') await key('app-test:fps', '6');
  await key('app-test:meter', args.meter ?? 'on');
  await reload();
  await waitMap();

  const firstTouch = async (name: string) => {
    await relaunch();
    await waitMap();
    await sleep(5000);
    await info(`${name}: before the first touch`);
    await mark(`${name}: first touch`);
    await button('About and settings').tap();
    await sleep(700);
    await info(`${name}: just after the first touch`);
    await sleep(3000);
    await info(`${name}: 3 s later`);
  };

  await part('1-map', async () => {
    await firstTouch('launch');
    await sleep(2000);
    await music('map music');
    await setSwitch('Music', false);
    await sleep(3000);
    await clicks('clicks');
    await shot('settings');
    await toMap();
    await playLevel1('level 1 without music');
  });
  await part('2-level-19', async () => {
    await relaunch();
    await waitMap();
    const level = await openLevel(19);
    for (const [i, m] of level.moves.slice(0, 5).entries()) {
      await page.evaluate((x) => { (window as any).__riddle.getState().play(x); return true; }, m);
      await page.waitForFunction((n) => { const s = (window as any).__riddle.getState(); return s.moves.length === n && !s.busy; }, i + 1, { timeout: 60_000 });
    }
    await sleep(2000);
    await mark('tiles from');
    await button('Restart').tap();
    await sleep(6000);
    await mark('tiles to', await state());
  });
  await part('3-level-music', async () => {
    await relaunch();
    await waitMap();
    await settings();
    await setSwitch('Music', true);
    await toMap();
    await playLevel1('level 1 with music');
  });
  await part('4-away', async () => {
    await firstTouch('away');
    await sleep(2000);
    await music('before leaving');
    await mark('away from');
    await away(12);
    await mark('away to');
    await info('just back');
    await sleep(4000);
    await info('back 4 s');
    await music('after leaving');
    await setSwitch('Music', false);
    await sleep(3000);
    await clicks('clicks after leaving');
  });
  await part('5-switch', async () => {
    await setSwitch('Music', true);
    await sleep(5000);
    await music('before the switch');
    await setSwitch('Sound', false);
    await sleep(2000);
    await music('sound off', 8);
    await setSwitch('Sound', true);
    await sleep(5000);
    await info('sound on again');
    await music('after the switch');
    await setSwitch('Music', false);
    await sleep(3000);
    await clicks('clicks after the switch');
  });
  // Without the meter: only a recording of the Mac's own sound output, where there is one, hears this part.
  await part('6-no-meter', async () => {
    await key('app-test:meter', 'off');
    await relaunch();
    await waitMap();
    await settings();
    await setSwitch('Music', true);
    await firstTouch('no meter');
    await sleep(2000);
    await music('no meter: map music');
    await setSwitch('Music', false);
    await sleep(3000);
    await clicks('no meter: clicks');
    await mark('no meter: away from');
    await away(8);
    await mark('no meter: away to');
    await sleep(3000);
    await clicks('no meter: clicks after leaving');
    await toMap();
    await playLevel1('no meter: level 1 without music');
    await key('app-test:meter', 'on');
  });
  log('done');
  await end();
}

main().then(() => process.exit(process.exitCode ?? 0), async (e) => { log(`run stopped: ${e?.stack ?? e}`); await Promise.race([end?.(), sleep(20_000)]).catch(() => undefined); process.exit(1); });
