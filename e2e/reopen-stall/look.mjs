// TEST ONLY (task 4SCYD, never for merging). Looks into the running iPad app through Appium, without relaunching it.
//   node look.mjs seed            stars for three levels in both stores, then the Music switch turned by a real touch
//   node look.mjs look [--tap]    a NEW inspector link to the page as it is now; with --tap, a real touch opens a level
//   node look.mjs attached        with the inspector attached, the page process is ended (KILL_CMD); does the link recover?
//   node look.mjs outside         the page goes to an outside address: does Capacitor's navigation handler still get it,
//                                 keep the game's page and hand the address to the system (Safari comes to the front)?
// Env: OUT (results folder), UDID, BUNDLE, TAG (name of this look), KILL_CMD (for "attached").
import { appendFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { remote } from 'webdriverio';

const [cmd, ...flags] = process.argv.slice(2);
const OUT = process.env.OUT;
const TAG = process.env.TAG || cmd;
const T0 = Date.now();
const result = { tag: TAG, cmd, steps: [] };
function log(s) {
  const line = `${new Date().toISOString().slice(11, 19)} [${TAG}] ${s}`;
  console.log(line);
  appendFileSync(`${OUT}/run-log.txt`, line + '\n');
  result.steps.push({ ms: Date.now() - T0, s });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wrap = (src) => `try { var v = (${src})(arguments[0]); return { ok: true, v: v === undefined ? null : v }; } catch (e) { return { ok: false, e: String(e && e.message ? e.message : e) }; }`;

const caps = {
  platformName: 'iOS',
  'appium:automationName': 'XCUITest',
  'appium:udid': process.env.UDID,
  'appium:bundleId': process.env.BUNDLE,
  'appium:noReset': true,
  'appium:forceAppLaunch': false,
  'appium:shouldTerminateApp': false,
  'appium:useNewWDA': false,
  'appium:newCommandTimeout': 3600,
  'appium:wdaLaunchTimeout': 1800000,
  'appium:wdaConnectionTimeout': 1800000,
  'appium:webviewConnectTimeout': 120000,
  'appium:includeSafariInWebviews': false,
  'appium:autoWebview': false,
  'appium:nativeWebScreenshot': true,
  'appium:showXcodeLog': false,
  'appium:waitForIdleTimeout': 0,
  'appium:skipLogCapture': true,
  'appium:webviewConnectRetries': 20,
  'appium:additionalWebviewBundleIds': ['*'],
};

let driver;
async function start() {
  const t = Date.now();
  driver = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: 30 * 60_000, connectionRetryCount: 1, capabilities: caps });
  await driver.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0, snapshotMaxDepth: 30 }).catch(() => undefined);
  log(`Appium session in ${Math.round((Date.now() - t) / 1000)} s`);
}

async function exec(src, arg) {
  const r = await driver.execute(wrap(src), arg === undefined ? null : arg);
  if (!r || typeof r !== 'object' || !('ok' in r)) return r;
  if (!r.ok) throw new Error(`in the page: ${r.e}`);
  return r.v;
}

/** Finds the app's web view with the game's page in it. */
async function toWebview(timeout = 240_000) {
  const end = Date.now() + timeout;
  let names = [];
  for (;;) {
    const contexts = await driver.getContexts().catch((e) => { log(`getContexts: ${String(e).slice(0, 160)}`); return []; });
    names = contexts.map((c) => (typeof c === 'string' ? c : c.id));
    for (const web of names.filter((n) => n.startsWith('WEBVIEW')).reverse()) {
      try {
        await driver.switchContext(web);
        const v = await exec("() => ({ ok: location.protocol === 'capacitor:' && !!document.querySelector('#root > *'), href: location.href })");
        if (v?.ok) { log(`page in ${web}: ${v.href}`); return { web, href: v.href }; }
        log(`${web}: not the game page (${JSON.stringify(v).slice(0, 160)})`);
        result.lastHref = v?.href;
      } catch (e) {
        log(`${web} not ready: ${String(e).slice(0, 160)}`);
      }
    }
    if (Date.now() > end) throw new Error(`no game page in ${timeout / 1000} s; contexts: ${names.join(', ')}`);
    await sleep(3000);
  }
}

const READ = `() => {
  const cards = [...document.querySelectorAll('[aria-label^="Level "]')].map((e) => { const r = e.getBoundingClientRect(); return { name: e.getAttribute('aria-label'), x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top, bottom: r.bottom }; });
  return {
    href: location.href,
    map: !!document.querySelector('[aria-label="About and settings"]'),
    stars: localStorage.getItem('riddle-games:progress:v1'),
    settings: localStorage.getItem('riddle-games:settings:v1'),
    level: localStorage.getItem('riddle-games:level:v1'),
    starCards: cards.filter((c) => / of 3 stars$/.test(c.name)).map((c) => c.name),
    total: document.querySelector('[role="img"][aria-label*="star"]')?.getAttribute('aria-label') ?? null,
    w: innerWidth, h: innerHeight, cards,
  };
}`;

/** The app's own copy (Capacitor Preferences), read the way the game reads it. */
async function readCopy(key) {
  await exec(`(k) => { const w = window; w.__copy = w.__copy || {}; const C = w.Capacitor; const p = C?.Plugins?.Preferences ? C.Plugins.Preferences.get({ key: k }) : C.nativePromise('Preferences', 'get', { key: k }); p.then((r) => { w.__copy[k] = { v: r?.value ?? null }; }, (e) => { w.__copy[k] = { e: String(e) }; }); return true; }`, key);
  for (let i = 0; i < 20; i++) {
    const v = await exec('(k) => window.__copy?.[k] ?? null', key);
    if (v) return v;
    await sleep(250);
  }
  return { e: 'no answer' };
}

async function state(label) {
  const s = await exec(READ);
  const copy = {};
  for (const k of ['riddle-games:progress:v1', 'riddle-games:settings:v1']) copy[k] = await readCopy(k);
  const short = { href: s.href, map: s.map, total: s.total, starCards: s.starCards, stars: s.stars, settings: s.settings, level: s.level, copyStars: copy['riddle-games:progress:v1'], copySettings: copy['riddle-games:settings:v1'], size: [s.w, s.h] };
  log(`${label}: ${JSON.stringify(short)}`);
  result[label] = short;
  return s;
}

async function tapAt(x, y, what) {
  await driver.execute('mobile: tap', { x: Math.round(x), y: Math.round(y) });
  log(`touch on ${what} at (${Math.round(x)}, ${Math.round(y)})`);
}

async function waitFor(src, what, timeout = 30_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await exec(src).catch(() => null);
    if (v) { log(`${what}: yes`); return v; }
    if (Date.now() > end) { log(`${what}: NO after ${timeout / 1000} s`); return null; }
    await sleep(500);
  }
}

async function boxOf(selector) {
  return exec(`(s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, on: e.getAttribute('aria-checked') }; }`, selector);
}

async function seed() {
  await start();
  await driver.switchContext('NATIVE_APP');
  await driver.setOrientation('LANDSCAPE').catch((e) => log(`orientation: ${String(e).slice(0, 120)}`));
  await toWebview(900_000);
  await state('before seed');
  const stars = JSON.stringify({ stars: { 'wolf-two-sheep': 3, 'wolf-goat-cabbage': 2, 'two-jugs': 1 } });
  await exec(`(t) => { localStorage.setItem('riddle-games:progress:v1', t); const C = window.Capacitor; const p = C?.Plugins?.Preferences ? C.Plugins.Preferences.set({ key: 'riddle-games:progress:v1', value: t }) : C.nativePromise('Preferences', 'set', { key: 'riddle-games:progress:v1', value: t }); p.then(() => { window.__seeded = true; }); return true; }`, stars);
  await waitFor('() => window.__seeded === true', 'stars written to the copy');
  await exec('() => { location.reload(); return true; }').catch(() => undefined);
  await sleep(8000);
  await toWebview();
  await waitFor('() => !!document.querySelector(\'[aria-label="About and settings"]\')', 'the map after the reload', 60_000);
  await state('seeded');
  // A real change by touch: About and settings, then the Music switch, then back to the map.
  const about = await boxOf('[aria-label="About and settings"]');
  await tapAt(about.x, about.y, 'About and settings');
  await waitFor('() => !!document.querySelector(\'[role="switch"][aria-label="Music"]\')', 'the settings screen', 30_000);
  await sleep(1500);
  const music = await boxOf('[role="switch"][aria-label="Music"]');
  log(`Music switch before: ${music?.on}`);
  await tapAt(music.x, music.y, 'the Music switch');
  await sleep(2000);
  const after = await boxOf('[role="switch"][aria-label="Music"]');
  log(`Music switch after one touch: ${after?.on}`);
  result.music = { before: music?.on, after: after?.on };
  const back = await boxOf('[aria-label="Back to levels"]');
  if (back) await tapAt(back.x, back.y, 'Back to levels');
  await waitFor('() => !!document.querySelector(\'[aria-label="About and settings"]\')', 'back on the map', 30_000);
  await sleep(1500);
  await state('after seed');
}

async function look(tap) {
  await start();
  const t = Date.now();
  try {
    await toWebview(Number(process.env.LOOK_TIMEOUT || 240_000));
  } catch (e) {
    log(`NO GAME PAGE: ${String(e).slice(0, 200)}; last address seen ${result.lastHref ?? '-'}`);
    result.noPage = true;
    return;
  }
  log(`found the page in ${Math.round((Date.now() - t) / 1000)} s`);
  const s = await state('now');
  if (!tap) return;
  const card = s.cards.find((c) => !/locked|coming soon/.test(c.name) && c.top > 70 && c.bottom < s.h - 10);
  if (!card) { log('no unlocked level card fully on screen to touch'); result.tapped = false; return; }
  await tapAt(card.x, card.y, `the card "${card.name}"`);
  const opened = await waitFor('() => location.hash.startsWith("#/level/") ? location.hash : null', 'a touch on the map opened the level', 45_000);
  result.tapped = { card: card.name, opened };
  if (opened) {
    await sleep(4000);
    const back = await boxOf('[aria-label="Back to levels"]');
    if (back) { await tapAt(back.x, back.y, 'Back to levels'); await waitFor('() => !location.hash.startsWith("#/level/")', 'back on the map', 30_000); }
  }
}

async function attached() {
  await start();
  await toWebview();
  await state('attached, before the page process ends');
  log(`ending the page process: ${process.env.KILL_CMD}`);
  log(execSync(process.env.KILL_CMD, { encoding: 'utf8' }).trim());
  await sleep(1000);
  const t = Date.now();
  try {
    const v = await exec('() => location.href');
    log(`the same inspector link answered after ${Date.now() - t} ms: ${v}`);
    result.sameLink = { answered: true, ms: Date.now() - t, v };
  } catch (e) {
    log(`the same inspector link did not answer (${Math.round((Date.now() - t) / 1000)} s): ${String(e).slice(0, 220)}`);
    result.sameLink = { answered: false, ms: Date.now() - t, e: String(e).slice(0, 300) };
  }
  // Away to the native side and back: does Appium set up a new link to the reloaded page?
  try {
    await driver.switchContext('NATIVE_APP');
    const again = await toWebview(150_000);
    await state('after switching away and back');
    result.reattach = { ok: true, ...again };
  } catch (e) {
    log(`switching away and back did not reach the page: ${String(e).slice(0, 220)}`);
    result.reattach = { ok: false, e: String(e).slice(0, 300) };
  }
}

/** An outside address must reach Capacitor's navigation handler: it cancels it in the game's web view and hands it to
 * the system. If the wrapper's watch stopped forwarding that callback, WebKit would go there inside the game. The host
 * ends in .invalid, which never resolves: nothing leaves the Mac. */
async function outside() {
  await start();
  await toWebview();
  await state('before the outside address');
  const q = (id) => driver.execute('mobile: queryAppState', { bundleId: id }).catch((e) => `error ${String(e).slice(0, 80)}`);
  result.safariBefore = await q('com.apple.mobilesafari');
  log(`Safari's state before: ${result.safariBefore} (1 = not running, 3 = behind, 4 = in front)`);
  await exec("() => { setTimeout(() => { location.href = 'https://riddle-games-test.invalid/outside'; }, 50); return true; }");
  log('the page was sent to https://riddle-games-test.invalid/outside');
  await sleep(10_000);
  result.safariAfter = await q('com.apple.mobilesafari');
  result.gameAfter = await q(process.env.BUNDLE);
  log(`10 s later: Safari's state ${result.safariAfter}, the game's state ${result.gameAfter}`);
  await driver.execute('mobile: activateApp', { bundleId: process.env.BUNDLE }).catch((e) => log(`activateApp: ${String(e).slice(0, 120)}`));
  await sleep(5000);
  await driver.switchContext('NATIVE_APP');
  await toWebview(120_000);
  const s = await state('the game again');
  result.pageKept = s.href.startsWith('capacitor://localhost');
  log(`the game's page kept: ${result.pageKept ? 'yes' : 'NO'}; outside address handed to the system: ${result.safariAfter === 4 ? 'yes' : 'NO'}`);
}

try {
  if (cmd === 'seed') await seed();
  else if (cmd === 'outside') await outside();
  else if (cmd === 'look') await look(flags.includes('--tap'));
  else if (cmd === 'attached') await attached();
  else throw new Error(`unknown command ${cmd}`);
} catch (e) {
  log(`ERROR ${String(e).slice(0, 400)}`);
  result.error = String(e).slice(0, 600);
  process.exitCode = 1;
} finally {
  writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(result, null, 1));
  if (driver) await driver.deleteSession().catch((e) => log(`ending the session: ${String(e).slice(0, 120)}`));
}
