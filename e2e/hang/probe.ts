/**
 * TEST ONLY (branch test/ipad-largest-text-LNst4, never for merging).
 *
 * Tells an app freeze from a simulator stall when the text size goes to the largest accessibility size.
 * It changes nothing in the game: it only reads the page through the web inspector, opens screens by their
 * address (#/level/<id>), and watches the host Mac's processes.
 *
 *   probe.ts --mode switch|before --udid <id> --bundle <id> --out <dir>
 *
 * switch: the text size is changed by `simctl ui content_size` four ways: with the app not running, with the
 *         app on the map, with the app in a level (back to standard, then to the largest), and then the app is
 *         started cold with the largest size already set.
 * before: the largest size is written into the simulator's settings before the app's first start (no
 *         `simctl ui` call at all), the app is played through several screens, and only then is the size
 *         switched by `simctl ui` both ways.
 *
 * All the while, every 10 s: is the app's process alive, its state and processor use, and does the page answer
 * a script call (its clock, frames drawn, the longest gap between frames and between timer ticks, the text size
 * it sees). While a `simctl ui` call hangs: `sample` of simctl, CoreSimulatorService, the app, its web content,
 * SpringBoard and backboardd, and once a spindump of the whole Mac.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const arg = (k: string, d = '') => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const MODE = arg('mode', 'switch');
const UDID = arg('udid');
const BUNDLE = arg('bundle');
const OUT = arg('out', 'out');
mkdirSync(join(OUT, 'samples'), { recursive: true });
mkdirSync(join(OUT, 'shots'), { recursive: true });
const T0 = Date.now();
const LARGEST = 'accessibility-extra-extra-extra-large';
const STANDARD = 'large';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stamp = () => `${((Date.now() - T0) / 1000).toFixed(1).padStart(7)}s ${new Date().toISOString().slice(11, 19)}Z`;
function log(s: string) {
  const line = `${stamp()} ${s}`;
  console.log(line);
  appendFileSync(join(OUT, 'probe-log.txt'), line + '\n');
}
const results: Record<string, unknown>[] = [];
function result(r: Record<string, unknown>) {
  results.push({ at: Math.round((Date.now() - T0) / 1000), ...r });
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
}

// ---------- host commands ----------
type Ran = { ms: number; code: number | null; out: string; timedOut: boolean; pid?: number };
function run(cmd: string, args: string[], timeoutMs: number, onStart?: (pid: number) => void): Promise<Ran> {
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
    if (ch.pid && onStart) onStart(ch.pid);
    ch.on('close', (code) => {
      clearTimeout(timer);
      done({ ms: Date.now() - t, code, out: out.trim(), timedOut, pid: ch.pid });
    });
    ch.on('error', (e) => {
      clearTimeout(timer);
      done({ ms: Date.now() - t, code: -1, out: String(e), timedOut, pid: ch.pid });
    });
  });
}
const simctl = (args: string[], timeoutMs = 120_000) => run('xcrun', ['simctl', ...args], timeoutMs);

/** The processes that matter, from the host's process list (simulator processes are host processes). */
const WATCHED: [string, RegExp][] = [
  ['app', new RegExp(`Devices/${UDID}/.*App\\.app/App(\\s|$)`)],
  ['webcontent', /com\.apple\.WebKit\.WebContent(\s|$)/],
  ['webgpu', /com\.apple\.WebKit\.GPU(\s|$)/],
  ['springboard', /RuntimeRoot.*\/SpringBoard(\s|$)/],
  ['backboardd', /RuntimeRoot.*\/backboardd(\s|$)/],
  ['coresim', /CoreSimulatorService(\s|$)/],
  ['simctl-ui', /simctl ui /],
  ['wda', /WebDriverAgentRunner/],
];
async function procs(): Promise<Record<string, { pid: number; stat: string; cpu: number; time: string; rss: number }[]>> {
  const r = await run('ps', ['-axww', '-o', 'pid=,stat=,%cpu=,time=,rss=,command='], 30_000);
  const found: Record<string, { pid: number; stat: string; cpu: number; time: string; rss: number }[]> = {};
  for (const line of r.out.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+(\S+)\s+(\d+)\s+(.*)$/);
    if (!m) continue;
    for (const [k, re] of WATCHED) {
      if (re.test(m[6]) && !/\bps -axww\b/.test(m[6])) (found[k] ??= []).push({ pid: +m[1], stat: m[2], cpu: +m[3], time: m[4], rss: Math.round(+m[5] / 1024) });
    }
  }
  return found;
}
async function samples(tag: string, keys: string[]) {
  const p = await procs();
  const jobs: Promise<void>[] = [];
  for (const k of keys) {
    for (const x of (p[k] ?? []).slice(0, 2)) {
      const file = join(OUT, 'samples', `${tag}-${k}-${x.pid}.txt`);
      jobs.push(run('sample', [String(x.pid), '3', '-file', file], 90_000).then((r) => log(`sample ${tag} ${k} ${x.pid}: ${r.timedOut ? 'timed out' : `done in ${r.ms} ms`}`)));
    }
  }
  await Promise.all(jobs);
}
async function shot(tag: string) {
  const file = join(OUT, 'shots', `${tag}.jpg`);
  const r = await simctl(['io', UDID, 'screenshot', '--type=jpeg', file], 90_000);
  log(`screenshot ${tag}: ${r.timedOut ? 'no answer in 90 s' : r.code === 0 ? `${r.ms} ms` : r.out.slice(0, 200)}`);
}
async function loadavg() {
  return (await run('sysctl', ['-n', 'vm.loadavg'], 20_000)).out;
}

// ---------- the page, through Appium's web inspector link ----------
let driver: any = null;
let webview = '';
const wrap = (src: string) =>
  `var __name = function (f) { return f; }; try { var v = (${src})(arguments[0]); return { ok: true, v: v === undefined ? null : v }; } catch (e) { return { ok: false, e: String(e && e.message ? e.message : e) }; }`;
let pending: { since: number; what: string } | null = null;
/** A script call with a time limit. A call that never answers is left behind; the next ones wait for it. */
async function exec<T = any>(src: string, arg: unknown = null, timeoutMs = 30_000, what = 'script'): Promise<{ ok: boolean; v?: T; e?: string; ms: number }> {
  for (let i = 0; i < 40 && pending && Date.now() - pending.since < 20_000; i++) await sleep(500);
  if (pending) return { ok: false, e: `an earlier ${pending.what} call is still unanswered after ${Math.round((Date.now() - pending.since) / 1000)} s`, ms: 0 };
  const t = Date.now();
  pending = { since: t, what };
  const call = driver.execute(wrap(src), arg).then(
    (r: any) => ({ ok: !!r?.ok, v: r?.v, e: r?.e }),
    (e: unknown) => ({ ok: false, e: String(e).slice(0, 300) }),
  );
  call.finally(() => {
    if (pending?.since === t) pending = null;
  });
  const r = await Promise.race([call, sleep(timeoutMs).then(() => ({ ok: false, e: `no answer in ${timeoutMs / 1000} s` }))]);
  return { ...(r as any), ms: Date.now() - t };
}
async function contexts(timeoutMs = 60_000): Promise<string[]> {
  const r = await Promise.race([driver.getContexts().catch((e: unknown) => `error ${String(e).slice(0, 200)}`), sleep(timeoutMs).then(() => 'timeout')]);
  if (typeof r === 'string') {
    log(`contexts: ${r}`);
    return [];
  }
  return (r as any[]).map((c) => (typeof c === 'string' ? c : c.id));
}
async function toWebview(timeoutMs = 600_000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  const t = Date.now();
  while (Date.now() < end) {
    const names = await contexts();
    for (const w of names.filter((n) => n.startsWith('WEBVIEW')).reverse()) {
      try {
        await Promise.race([driver.switchContext(w), sleep(60_000).then(() => { throw new Error('no answer in 60 s on switching'); })]);
        const r = await exec("() => ({ ok: !!document.body && location.protocol === 'capacitor:' && !!document.querySelector('#root > *'), href: location.href })", null, 30_000, 'find');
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

/** Installed once per page: frames drawn, the longest gap between two frames, and how late a 100 ms timer ran. */
const STATE = `() => {
  const w = window;
  if (!w.__hb) {
    w.__hb = { raf: 0, lastFrame: performance.now(), frameGap: 0, lastTick: performance.now(), tickLate: 0, installed: Date.now() };
    const f = (t) => { const h = w.__hb; const g = t - h.lastFrame; if (g > h.frameGap) h.frameGap = g; h.lastFrame = t; h.raf++; requestAnimationFrame(f); };
    requestAnimationFrame(f);
    setInterval(() => { const h = w.__hb; const n = performance.now(); const late = n - h.lastTick - 100; if (late > h.tickLate) h.tickLate = late; h.lastTick = n; }, 100);
  }
  const h = w.__hb;
  const out = { now: Date.now(), raf: h.raf, frameGapMs: Math.round(h.frameGap), timerLateMs: Math.round(h.tickLate), sinceInstall: Math.round((Date.now() - h.installed) / 1000) };
  h.frameGap = 0; h.tickLate = 0;
  const p = document.querySelector('[data-text-size-probe]');
  const heads = [...document.querySelectorAll('h1, h2, [role=dialog] h2, [role=dialog] h3')].map((e) => (e.textContent || '').trim().slice(0, 50)).filter(Boolean).slice(0, 4);
  const buttons = [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 30)).slice(0, 8);
  return Object.assign(out, { grow: document.documentElement.dataset.textGrow ?? null, probePx: p ? getComputedStyle(p).fontSize : null, hash: location.hash, visible: document.visibilityState, size: innerWidth + 'x' + innerHeight, heads, buttons });
}`;

// ---------- the heartbeat ----------
let beating = true;
let phase = 'start';
let lastRaf = -1;
async function heartbeat() {
  while (beating) {
    const t = Date.now();
    const [p, page, load] = await Promise.all([procs(), driver ? exec(STATE, null, 30_000, 'heartbeat') : Promise.resolve(null), loadavg()]);
    const brief = (k: string) => (p[k] ?? []).map((x) => `${x.pid} ${x.stat} ${x.cpu}% ${x.time} ${x.rss}M`).join(' | ') || 'none';
    const row = { t: new Date().toISOString(), phase, load, app: brief('app'), webcontent: brief('webcontent'), webgpu: brief('webgpu'), springboard: brief('springboard'), simctlUi: brief('simctl-ui'), page };
    appendFileSync(join(OUT, 'heartbeat.jsonl'), JSON.stringify(row) + '\n');
    const v = (page as any)?.v;
    const frames = v ? (lastRaf >= 0 && v.raf >= lastRaf ? `+${v.raf - lastRaf} frames` : `${v.raf} frames`) : '';
    if (v) lastRaf = v.raf;
    log(`beat [${phase}] app ${brief('app')}; web ${brief('webcontent')}; page ${page ? (page.ok ? `answered in ${page.ms} ms, ${frames}, longest frame gap ${v.frameGapMs} ms, timer late ${v.timerLateMs} ms, grow ${v.grow}, probe ${v.probePx}, ${v.hash}, ${v.visible}` : `NO ANSWER: ${page.e}`) : 'not linked'}; load ${load}`);
    await sleep(Math.max(0, 10_000 - (Date.now() - t)));
  }
}

// ---------- the text size ----------
async function readSize() {
  const r = await simctl(['ui', UDID, 'content_size'], 120_000);
  return r.timedOut ? 'no answer in 120 s' : r.out;
}
/** Sets the size by simctl, timed, with samples and one spindump while it hangs. Then waits for the page to follow. */
async function setSize(cat: string, tag: string, wantGrow: string | null) {
  phase = `${tag}: simctl ui content_size ${cat}`;
  log(`== ${tag}: simctl ui content_size ${cat} (limit 600 s); load ${await loadavg()}`);
  let done = false;
  const start = Date.now();
  const watch = (async () => {
    for (const [at, deep] of [[45, false], [150, true], [400, false]] as [number, boolean][]) {
      while (!done && Date.now() - start < at * 1000) await sleep(1000);
      if (done) return;
      log(`${tag}: still no answer after ${at} s: taking samples`);
      await samples(`${tag}-${at}s`, ['simctl-ui', 'coresim', 'app', 'webcontent', 'springboard', 'backboardd']);
      await shot(`${tag}-${at}s-waiting`);
      if (deep) {
        const file = join(OUT, 'samples', `${tag}-spindump.txt`);
        const r = await run('sudo', ['-n', 'spindump', '5', '-file', file], 300_000);
        log(`${tag}: spindump ${r.timedOut ? 'timed out' : r.code === 0 ? `done in ${r.ms} ms` : r.out.slice(0, 200)}`);
      }
    }
  })();
  const r = await simctl(['ui', UDID, 'content_size', cat], 600_000);
  done = true;
  await watch.catch(() => undefined);
  const now = await readSize();
  log(`${tag}: ${r.timedOut ? 'NO ANSWER in 600 s (stopped)' : `answered in ${(r.ms / 1000).toFixed(1)} s, code ${r.code}`} ${r.out.slice(0, 200)}; the size now reads: ${now}`);
  let pageGrow: string | null = null;
  let followedIn: number | null = null;
  if (driver && wantGrow) {
    const t = Date.now();
    while (Date.now() - t < 90_000) {
      const s = await exec(STATE, null, 30_000, 'follow');
      pageGrow = s.ok ? s.v.grow : `no answer (${s.e})`;
      if (s.ok && s.v.grow === wantGrow) {
        followedIn = Date.now() - t;
        break;
      }
      await sleep(3000);
    }
    log(`${tag}: the page's text growth: ${pageGrow}${followedIn !== null ? ` (${followedIn} ms after simctl answered)` : ' (not the one wanted in 90 s)'}`);
  }
  result({ step: tag, command: `simctl ui content_size ${cat}`, seconds: +(r.ms / 1000).toFixed(1), answered: !r.timedOut, code: r.code, sizeAfter: now, pageGrow, followedInMs: followedIn, load: await loadavg() });
  await shot(`${tag}-after`);
}

async function openScreen(hash: string, tag: string, holdMs: number) {
  phase = `${tag} (${hash})`;
  const r = await exec(`(h) => { location.hash = h; return location.hash; }`, hash, 30_000, 'open');
  log(`== ${tag}: open ${hash}: ${r.ok ? 'ok' : r.e}`);
  await sleep(holdMs / 2);
  await shot(tag);
  const s = await exec(STATE, null, 30_000, 'look');
  await sleep(holdMs / 2);
  const s2 = await exec(STATE, null, 30_000, 'look');
  result({ step: tag, hash, answered: s.ok && s2.ok, state: s.ok ? s.v : s.e, later: s2.ok ? { raf: s2.v.raf, frameGapMs: s2.v.frameGapMs, timerLateMs: s2.v.timerLateMs, grow: s2.v.grow } : s2.e });
}

/** One real touch through XCTest's accessibility tree on a card's button, to show the app takes touches. */
async function touchButton(label: string, tag: string) {
  phase = `${tag}: touch "${label}"`;
  const before = await exec(STATE, null, 30_000, 'touch');
  const t = Date.now();
  let how = '';
  try {
    await Promise.race([driver.switchContext('NATIVE_APP'), sleep(120_000).then(() => { throw new Error('no answer in 120 s on switching to the native view'); })]);
    const el = await driver.$(`-ios predicate string:label == "${label}" AND type == "XCUIElementTypeButton"`);
    const found = await Promise.race([el.isExisting(), sleep(120_000).then(() => 'timeout')]);
    if (found === true) {
      await Promise.race([el.click(), sleep(120_000).then(() => { throw new Error('no answer in 120 s'); })]);
      how = `touched in ${Date.now() - t} ms`;
    } else how = found === 'timeout' ? 'the accessibility tree gave no answer in 120 s' : 'no such button in the accessibility tree';
  } catch (e) {
    how = `error ${String(e).slice(0, 200)}`;
  }
  await Promise.race([driver.switchContext(webview).catch((e: unknown) => log(`back to the page: ${e}`)), sleep(120_000)]);
  await sleep(4000);
  const after = await exec(STATE, null, 30_000, 'touch');
  const changed = before.ok && after.ok ? JSON.stringify(before.v.buttons) !== JSON.stringify(after.v.buttons) || JSON.stringify(before.v.heads) !== JSON.stringify(after.v.heads) : null;
  log(`${tag}: "${label}": ${how}; the screen changed: ${changed}; buttons now ${after.ok ? JSON.stringify(after.v.buttons) : after.e}`);
  result({ step: tag, touch: label, how, screenChanged: changed, buttonsBefore: before.ok ? before.v.buttons : null, buttonsAfter: after.ok ? after.v.buttons : null });
  await shot(`${tag}-after`);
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
  const ok = await toWebview();
  if (!ok) throw new Error('no page');
  try {
    await driver.switchContext('NATIVE_APP');
    await driver.setOrientation('LANDSCAPE');
    log('turned sideways');
  } catch (e) {
    log(`orientation: ${String(e).slice(0, 160)}`);
  }
  await driver.switchContext(webview).catch(() => undefined);
}

async function relaunchCold(tag: string, extra: string[] = []) {
  phase = `${tag}: cold start`;
  log(`== ${tag}: the app is ended and started again${extra.length ? ` with ${extra.join(' ')}` : ''}; the size reads ${await readSize()}`);
  const term = await simctl(['terminate', UDID, BUNDLE], 120_000);
  log(`${tag}: terminate: ${term.timedOut ? 'no answer' : `${term.ms} ms ${term.out.slice(0, 100)}`}`);
  await sleep(3000);
  lastRaf = -1;
  const t = Date.now();
  const l = await simctl(['launch', UDID, BUNDLE, ...extra], 180_000);
  log(`${tag}: launch: ${l.timedOut ? 'no answer in 180 s' : `${l.ms} ms ${l.out.slice(0, 120)}`}`);
  const ok = await toWebview(600_000);
  const s = ok ? await exec(STATE, null, 30_000, 'cold') : null;
  log(`${tag}: page ${ok ? `ready ${Math.round((Date.now() - t) / 1000)} s after launch; growth ${s?.ok ? s.v.grow : s?.e}` : 'NOT FOUND in 600 s'}`);
  result({ step: tag, launchSeconds: +(l.ms / 1000).toFixed(1), pageFound: ok, pageReadyS: ok ? Math.round((Date.now() - t) / 1000) : null, state: s?.ok ? s.v : s?.e ?? null });
  await shot(`${tag}-started`);
  return ok;
}

async function main() {
  log(`mode ${MODE}, device ${UDID}, app ${BUNDLE}`);
  for (const [c, a] of [['sw_vers', []], ['sysctl', ['-n', 'hw.ncpu', 'hw.memsize', 'machdep.cpu.brand_string']], ['xcrun', ['simctl', 'list', 'devices', 'booted']]] as [string, string[]][]) {
    log(`${c} ${a.join(' ')}: ${(await run(c, a, 60_000)).out.replace(/\n/g, ' / ')}`);
  }
  const beat = heartbeat();
  log(`the size at the start reads: ${await readSize()}`);
  await shot('00-home-screen');

  if (MODE === 'switch') {
    // 1. No app running: is simctl's own command slow or stuck?
    await setSize(LARGEST, '01-no-app-to-largest', null);
    await setSize(STANDARD, '02-no-app-back-to-standard', null);
    // 2. The app on the map.
    phase = 'starting the app';
    await startAppium();
    await openScreen('#/', '03-map-standard', 40_000);
    await samples('03-map-standard-baseline', ['app', 'webcontent']);
    await setSize(LARGEST, '04-app-on-map-to-largest', '2');
    phase = 'after 04';
    await sleep(30_000);
    // 3. Levels at the largest size, then switched both ways inside a level.
    await openScreen('#/level/bridge-and-torch', '05-level5-largest', 50_000);
    await touchButton("Let's go!", '05b-level5-rules-card');
    await openScreen('#/level/bridge-five', '06-level9-largest', 50_000);
    await setSize(STANDARD, '07-app-in-level9-to-standard', '1');
    await setSize(LARGEST, '08-app-in-level9-to-largest', '2');
    await openScreen('#/level/firefly-lanterns', '09-level14-largest', 50_000);
    // 4. The largest size already set when the app starts.
    if (await relaunchCold('10-cold-start-at-largest')) {
      await openScreen('#/level/three-jugs', '11-level8-largest', 50_000);
      await openScreen('#/level/moonbeam-maze', '12-level26-largest', 50_000);
    }
    // 5. simctl again with the app ended, to compare with step 1 on a Mac that has run a while.
    await simctl(['terminate', UDID, BUNDLE], 120_000);
    await sleep(10_000);
    await setSize(STANDARD, '13-no-app-end-to-standard', null);
    await setSize(LARGEST, '14-no-app-end-to-largest', null);
  } else {
    // The largest size written into the simulator's own settings before the app ever starts; no simctl ui call.
    phase = 'writing the setting before the first start';
    const w = await simctl(['spawn', UDID, 'defaults', 'write', '-g', 'UIPreferredContentSizeCategoryName', 'UICTContentSizeCategoryAccessibilityXXXL'], 120_000);
    const rd = await simctl(['spawn', UDID, 'defaults', 'read', '-g', 'UIPreferredContentSizeCategoryName'], 120_000);
    log(`01-setting-written: write ${w.timedOut ? 'no answer' : `${w.ms} ms, code ${w.code}`}; it reads back: ${rd.out}; simctl reads: ${await readSize()}`);
    result({ step: '01-setting-written-before-start', writeMs: w.ms, readsBack: rd.out });
    phase = 'starting the app';
    await startAppium();
    let s = await exec(STATE, null, 30_000, 'first');
    log(`02-first-start: growth ${s.ok ? s.v.grow : s.e}, probe ${s.ok ? s.v.probePx : ''}`);
    result({ step: '02-first-start', state: s.ok ? s.v : s.e });
    if (!(s.ok && s.v.grow === '2')) {
      // The web view did not take it from the global setting: start the app with it as a launch argument too.
      await relaunchCold('02b-start-with-argument', ['-UIPreferredContentSizeCategoryName', 'UICTContentSizeCategoryAccessibilityXXXL']);
      s = await exec(STATE, null, 30_000, 'first');
      log(`02b: growth ${s.ok ? s.v.grow : s.e}`);
    }
    await openScreen('#/', '03-map-largest', 40_000);
    await openScreen('#/level/bridge-and-torch', '04-level5-largest', 50_000);
    await touchButton("Let's go!", '04b-level5-rules-card');
    await openScreen('#/level/bridge-five', '05-level9-largest', 50_000);
    await openScreen('#/level/firefly-lanterns', '06-level14-largest', 50_000);
    await openScreen('#/level/three-jugs', '07-level8-largest', 50_000);
    await openScreen('#/level/moonbeam-maze', '08-level26-largest', 50_000);
    await openScreen('#/about', '09-about-largest', 40_000);
    await openScreen('#/endless', '10-endless-largest', 40_000);
    await openScreen('#/', '11-map-again', 30_000);
    // Only now the simctl switch, both ways, with the app on the map.
    await setSize(STANDARD, '12-app-on-map-to-standard', '1');
    await setSize(LARGEST, '13-app-on-map-to-largest', '2');
    await openScreen('#/level/bridge-five', '14-level9-after-switch', 40_000);
  }
  phase = 'done';
  await sleep(12_000);
  beating = false;
  await beat.catch(() => undefined);
  log('done: probe finished');
  if (driver) await Promise.race([driver.deleteSession().catch(() => undefined), sleep(60_000)]);
}

main().then(
  () => process.exit(0),
  (e) => {
    log(`probe stopped: ${e?.stack ?? e}`);
    beating = false;
    process.exit(1);
  },
);
