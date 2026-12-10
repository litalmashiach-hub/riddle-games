/**
 * TEST ONLY (branch test/ipad-topbar-largest-9uKun, never for merging).
 *
 * Measures, in the iPad app on a new simulator held sideways, level 5's torch clock and level 14's "Awake" meter
 * against the top bar, and every other top-bar overlap in those two levels, at the standard text size and then at
 * the largest. It reads the page only through the web inspector; the moves go through the game's read-only test
 * hook (built in only for this test build), "Let's go!" is a real touch.
 *
 * In the page, every 120 ms, the 7 December speech watcher's sampler (e2e/app/speech-watch.ts on the branch
 * test/ipad-words-fix-5f5e89a-5DM4Z, verbatim): every scene label and speech bubble against the top bar's panels
 * and buttons, smallest gap kept (negative = overlap) for pairs within 12 px. Beside it, every 100 ms while the
 * level is played, a direct reading: the pinned panel's top against the lower edge of each top-bar item it lies
 * under, and every pair of top-bar items.
 *
 * The largest size is written into the simulator's settings with the app ended, and the app is started cold with
 * it (switching it live stalls these Macs for minutes).
 *
 *   probe.ts --udid <id> --bundle <id> --out <dir> --plays <plays.json>
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SPEECH_SAMPLER } from './speech-sampler';
import { DIRECT } from './direct';

const argv = process.argv.slice(2);
const arg = (k: string, d = '') => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const UDID = arg('udid');
const BUNDLE = arg('bundle');
const OUT = arg('out', 'out');
const PLAYS = JSON.parse(readFileSync(arg('plays'), 'utf8'));
mkdirSync(join(OUT, 'shots'), { recursive: true });
const T0 = Date.now();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function log(s: string) {
  const line = `${((Date.now() - T0) / 1000).toFixed(1).padStart(7)}s ${new Date().toISOString().slice(11, 19)}Z ${s}`;
  console.log(line);
  appendFileSync(join(OUT, 'probe-log.txt'), line + '\n');
}
const results: Record<string, unknown>[] = [];
function result(r: Record<string, unknown>) {
  results.push(r);
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
}
function run(cmd: string, args: string[], timeoutMs: number): Promise<{ ms: number; code: number | null; out: string; timedOut: boolean }> {
  return new Promise((done) => {
    const t = Date.now();
    const ch = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    ch.stdout.on('data', (d) => (out += d));
    ch.stderr.on('data', (d) => (out += d));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ch.kill('SIGKILL');
    }, timeoutMs);
    ch.on('close', (code) => {
      clearTimeout(timer);
      done({ ms: Date.now() - t, code, out: out.trim(), timedOut });
    });
    ch.on('error', (e) => {
      clearTimeout(timer);
      done({ ms: Date.now() - t, code: -1, out: String(e), timedOut });
    });
  });
}
const simctl = (args: string[], timeoutMs = 120_000) => run('xcrun', ['simctl', ...args], timeoutMs);
async function shot(tag: string) {
  const r = await simctl(['io', UDID, 'screenshot', '--type=png', join(OUT, 'shots', `${tag}.png`)], 90_000);
  log(`picture ${tag}: ${r.timedOut ? 'no answer in 90 s' : r.code === 0 ? `${r.ms} ms` : r.out.slice(0, 200)}`);
}

let driver: any = null;
let webview = '';
const wrap = (src: string) =>
  `var __name = function (f) { return f; }; try { var v = (${src})(arguments[0]); return { ok: true, v: v === undefined ? null : v }; } catch (e) { return { ok: false, e: String(e && e.message ? e.message : e) }; }`;
async function exec<T = any>(src: string, a: unknown = null, timeoutMs = 60_000): Promise<{ ok: boolean; v?: T; e?: string }> {
  const call = driver.execute(wrap(src), a).then(
    (r: any) => ({ ok: !!r?.ok, v: r?.v, e: r?.e }),
    (e: unknown) => ({ ok: false, e: String(e).slice(0, 300) }),
  );
  return Promise.race([call, sleep(timeoutMs).then(() => ({ ok: false, e: `no answer in ${timeoutMs / 1000} s` }))]);
}
async function toWebview(timeoutMs = 900_000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  const t = Date.now();
  while (Date.now() < end) {
    let names: string[] = [];
    try {
      names = ((await driver.getContexts()) as any[]).map((c) => (typeof c === 'string' ? c : c.id));
    } catch (e) {
      log(`contexts: ${String(e).slice(0, 160)}`);
    }
    for (const w of names.filter((n) => n.startsWith('WEBVIEW')).reverse()) {
      try {
        await driver.switchContext(w);
        const r = await exec("() => ({ ok: !!document.body && location.protocol === 'capacitor:' && !!document.querySelector('#root > *'), href: location.href })", null, 30_000);
        if (r.ok && r.v?.ok) {
          webview = w;
          log(`page found in ${w} after ${Math.round((Date.now() - t) / 1000)} s: ${r.v.href}`);
          return true;
        }
      } catch (e) {
        log(`${w}: ${String(e).slice(0, 160)}`);
      }
    }
    await sleep(3000);
  }
  log(`no page in ${timeoutMs / 1000} s`);
  return false;
}
const STATE = `() => {
  const p = document.querySelector('[data-text-size-probe]');
  const s = window.__riddle && window.__riddle.getState ? window.__riddle.getState() : null;
  return { grow: document.documentElement.dataset.textGrow ?? null, probePx: p ? getComputedStyle(p).fontSize : null, hash: location.hash, size: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio,
    level: s && s.level ? s.level.id : null, status: s ? s.status.kind : null, moves: s ? s.moves.length : null, busy: s ? !!s.busy : null,
    fpsCap: window.__appFpsCap || 0, heads: [...document.querySelectorAll('h1, h2, h3')].map((e) => (e.textContent || '').trim().slice(0, 50)).filter(Boolean).slice(0, 4) };
}`;

async function touch(label: string): Promise<string> {
  const t = Date.now();
  let how = '';
  try {
    await driver.switchContext('NATIVE_APP');
    const el = await driver.$(`-ios predicate string:label == "${label}" AND type == "XCUIElementTypeButton"`);
    if (await el.isExisting()) {
      await el.click();
      how = `real touch in ${Date.now() - t} ms`;
    } else how = 'not in the accessibility tree';
  } catch (e) {
    how = `error ${String(e).slice(0, 160)}`;
  }
  await driver.switchContext(webview).catch((e: unknown) => log(`back to the page: ${e}`));
  return how;
}

async function waitFor(src: string, a: unknown, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const r = await exec(src, a, 30_000);
    if (r.ok && r.v) return true;
    await sleep(700);
  }
  return false;
}

async function playLevel(id: string, text: string) {
  const p = PLAYS[id];
  const tag = `level${String(p.number).padStart(2, '0')}-${text}`;
  const pin = id === 'bridge-and-torch' ? { sel: '[data-testid="torch-clock"]', words: '' } : { sel: 'span', words: '^(Awake for|Zzz)' };
  log(`== ${tag}: open`);
  await exec('(h) => { location.hash = h; return location.hash; }', `#/level/${id}`);
  const opened = await waitFor(`(id) => { const s = window.__riddle && window.__riddle.getState(); return !!(s && s.level && s.level.id === id) && [...document.querySelectorAll('button')].some((b) => /Let.s go!/.test(b.textContent || '')); }`, id, 600_000);
  log(`${tag}: rules card ${opened ? 'up' : 'NOT UP in 600 s'}`);
  if (!opened) {
    await shot(`${tag}-not-opened`);
    result({ tag, opened: false });
    return;
  }
  await sleep(3000);
  let how = await touch("Let's go!");
  const gone = await waitFor(`() => ![...document.querySelectorAll('button')].some((b) => /Let.s go!/.test(b.textContent || '') && b.offsetParent)`, null, 60_000);
  if (!gone) {
    await exec(`() => { const b = [...document.querySelectorAll('button')].find((b) => /Let.s go!/.test(b.textContent || '')); b && b.click(); return !!b; }`);
    how += '; then a script click (the card stayed)';
  }
  log(`${tag}: "Let's go!": ${how}`);
  // A fresh record for each level: the page stays the same between levels, so the last level's watchers are stopped first.
  await exec('() => { const w = window; if (w.__sw) { clearInterval(w.__sw.timer); delete w.__sw; } if (w.__tb) { clearInterval(w.__tb.timer); delete w.__tb; } return true; }');
  await exec(SPEECH_SAMPLER);
  await exec(DIRECT, pin);
  await sleep(6000);
  const st = await exec(STATE);
  log(`${tag}: state ${JSON.stringify(st.v ?? st.e)}`);
  await shot(`${tag}-start`);
  const play = async (m: unknown, n: number, settle: number) => {
    const r = await exec(`(m) => { const g = window.__riddle.getState(); const b = g.moves.length; g.play(m); return window.__riddle.getState().moves.length === b + 1; }`, m);
    const ok = await waitFor(`(n) => { const s = window.__riddle.getState(); return s.moves.length === n && (s.status.kind !== 'playing' || !s.busy); }`, n, 180_000);
    if (!(r.ok && r.v) || !ok) log(`${tag}: move ${n} ${JSON.stringify(m)}: taken ${JSON.stringify(r)}, settled ${ok}`);
    await sleep(settle);
  };
  for (const [i, m] of p.moves.entries()) await play(m, i + 1, 2500);
  const won = await exec('() => window.__riddle.getState().status.kind');
  log(`${tag}: after the win's moves: ${won.v ?? won.e}`);
  await exec('() => { window.__riddle.getState().restart(); return true; }');
  await waitFor('() => window.__riddle.getState().moves.length === 0', null, 60_000);
  await sleep(4000);
  for (const [i, m] of p.loss.entries()) await play(m, i + 1, 1800);
  await shot(`${tag}-before-loss`);
  const res = await exec(`() => {
    const sw = window.__sw, tb = window.__tb;
    const meet = Object.values(sw.meet).filter((m) => /topbar/.test(m.kind) || /torch clock|Awake|Zzz/.test(m.a + m.b));
    return { samples: sw.samples, errors: sw.errors, lastError: sw.lastError, meet, direct: tb };
  }`);
  result({ tag, opened: true, letsGo: how, state: st.v ?? st.e, won: won.v ?? won.e, ...(res.ok ? res.v : { error: res.e }) });
  log(`${tag}: ${res.ok ? `${res.v.samples} looks, direct ${res.v.direct?.looks}; pinned: ${JSON.stringify(Object.fromEntries(Object.entries<any>(res.v.direct?.pin ?? {}).filter(([, v]) => v.xOverlap > 0).map(([k, v]) => [k, v.minBelow])))}; near pairs ${res.v.meet.length}` : res.e}`);
  await exec('() => { location.hash = "#/"; return true; }');
  await sleep(5000);
}

async function startAppium() {
  const { remote } = await import('webdriverio');
  const caps = {
    platformName: 'iOS',
    'appium:automationName': 'XCUITest',
    'appium:udid': UDID,
    'appium:bundleId': BUNDLE,
    'appium:noReset': true,
    'appium:newCommandTimeout': 3600,
    'appium:wdaLaunchTimeout': 1_800_000,
    'appium:wdaConnectionTimeout': 1_800_000,
    'appium:webviewConnectTimeout': 120_000,
    'appium:webviewConnectRetries': 20,
    'appium:includeSafariInWebviews': false,
    'appium:additionalWebviewBundleIds': ['*'],
    'appium:waitForIdleTimeout': 0,
    'appium:skipLogCapture': true,
    'appium:forceAppLaunch': true,
  };
  const t = Date.now();
  driver = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: 30 * 60_000, connectionRetryCount: 1, capabilities: caps as any });
  await driver.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0, snapshotMaxDepth: 40 }).catch((e: unknown) => log(`settings: ${e}`));
  log(`Appium session in ${Math.round((Date.now() - t) / 1000)} s`);
  if (!(await toWebview())) throw new Error('no page');
  try {
    await driver.switchContext('NATIVE_APP');
    await driver.setOrientation('LANDSCAPE');
    log('turned sideways');
  } catch (e) {
    log(`orientation: ${String(e).slice(0, 160)}`);
  }
  await driver.switchContext(webview).catch(() => undefined);
}

async function main() {
  log(`device ${UDID}, app ${BUNDLE}`);
  log(`text size at the start: ${(await simctl(['ui', UDID, 'content_size'])).out}`);
  await startAppium();
  // Every level before 14 solved, so both open from their address as for a player who got there.
  const before = PLAYS['firefly-lanterns'].before as string[];
  await exec(`(ids) => { localStorage.setItem('app-test:fps', '6'); localStorage.setItem('riddle-games:progress:v1', JSON.stringify({ stars: Object.fromEntries(ids.map((i) => [i, 3])) })); location.hash = '#/'; location.reload(); return true; }`, before);
  await sleep(8000);
  await toWebview();
  let s = await exec(STATE);
  log(`standard: ${JSON.stringify(s.v ?? s.e)}`);
  result({ tag: 'standard-start', state: s.v ?? s.e });
  await shot('standard-map');
  for (const id of ['firefly-lanterns', 'bridge-and-torch']) await playLevel(id, 'standard');

  log('== the largest text size: the app ended, the setting written, the app started cold with it');
  await simctl(['terminate', UDID, BUNDLE]);
  await sleep(3000);
  const w = await simctl(['spawn', UDID, 'defaults', 'write', '-g', 'UIPreferredContentSizeCategoryName', 'UICTContentSizeCategoryAccessibilityXXXL']);
  const rd = await simctl(['spawn', UDID, 'defaults', 'read', '-g', 'UIPreferredContentSizeCategoryName']);
  log(`setting written (${w.ms} ms, code ${w.code}); reads back ${rd.out}`);
  const l = await simctl(['launch', UDID, BUNDLE, '-UIPreferredContentSizeCategoryName', 'UICTContentSizeCategoryAccessibilityXXXL'], 180_000);
  log(`launch: ${l.ms} ms ${l.out.slice(0, 120)}`);
  await sleep(5000);
  if (!(await toWebview())) throw new Error('no page after the cold start');
  s = await exec(STATE);
  log(`largest: ${JSON.stringify(s.v ?? s.e)}`);
  result({ tag: 'largest-start', state: s.v ?? s.e });
  await shot('largest-map');
  for (const id of ['firefly-lanterns', 'bridge-and-torch']) await playLevel(id, 'largest');
  log('done: probe finished');
  await Promise.race([driver.deleteSession().catch(() => undefined), sleep(60_000)]);
}

main().then(
  () => process.exit(0),
  (e) => {
    log(`probe stopped: ${e?.stack ?? e}`);
    process.exit(1);
  },
);
