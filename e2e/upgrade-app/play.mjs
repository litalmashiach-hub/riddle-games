// TEST ONLY (branch test/upgrade-app-U1YUm). One step of the upgrade run, inside the app in the simulator, by Appium:
//   play.mjs old    plays on the installed launch app: settings, three levels won, one level left unfinished
//   play.mjs new    reads, on the first start of the installed update, what survived
//   play.mjs again  reads it again on a later start of the update
// Moves go through the play session's debug hook (test builds only); buttons are pressed by a script click in the
// page. What survived is read from the screen's own words (aria labels), the play session, the web view's storage
// and the app's own copy (Capacitor Preferences, read through the plugin). Writes out/<step>.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { remote } from 'webdriverio';

const STEP = process.argv[2];
const OUT = process.env.OUT ?? 'out';
mkdirSync(OUT, { recursive: true });
const SOL = JSON.parse(readFileSync(new URL('./solutions.json', import.meta.url), 'utf8'));
const KEYS = ['riddle-games:progress:v1', 'riddle-games:settings:v1', 'riddle-games:level:v1'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const result = { step: STEP, at: new Date().toISOString(), notes: [] };
const note = (k, v) => {
  result.notes.push({ k, v });
  console.log(`${STEP}: ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
};

const b = await remote({
  hostname: '127.0.0.1',
  port: 4723,
  path: '/',
  logLevel: 'warn',
  connectionRetryTimeout: 1_800_000,
  capabilities: JSON.parse(process.env.CAPS),
});
// An async script (the read of the app's copy) may take a while; the default limit is close to nothing.
await b.setTimeout({ script: 60_000 });

async function toWebview() {
  for (let i = 0; i < 90; i++) {
    const ctxs = await b.getContexts();
    const web = ctxs.map((c) => (typeof c === 'string' ? c : c.id)).find((c) => c.startsWith('WEBVIEW'));
    if (web) {
      await b.switchContext(web);
      return web;
    }
    await sleep(2000);
  }
  throw new Error('no web view');
}
const run = (fn, ...args) => b.execute(fn, ...args);
async function until(fn, arg, ms = 120_000, what = 'condition') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      if (await run(fn, arg)) return Date.now() - t0;
    } catch {
      /* page reloading */
    }
    await sleep(400);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const stores = () =>
  b.executeAsync(
    (keys, done) => {
      const out = {};
      for (const k of keys) out['web ' + k.split(':')[1]] = localStorage.getItem(k);
      const P = window.Capacitor?.Plugins?.Preferences;
      if (!P) return done({ ...out, copy: 'no Preferences plugin' });
      Promise.all(keys.map((k) => P.get({ key: k }).then((r) => [k, r.value])))
        .then((all) => {
          for (const [k, v] of all) out['copy ' + k.split(':')[1]] = v;
          done(out);
        })
        .catch((e) => done({ ...out, copy: 'read failed: ' + e }));
    },
    KEYS,
  );
const hook = () =>
  run(() => {
    const s = window.__riddle?.getState();
    return s ? { level: s.level.id, moves: s.moves.length, redo: s.future.length, hints: s.hintsUsed, status: s.status.kind } : null;
  });
const clickButton = (name) =>
  run((name) => {
    const all = [...document.querySelectorAll('button,[role=button],[role=switch]')];
    const el = all.find((e) => (e.getAttribute('aria-label') ?? e.textContent.trim()) === name || e.textContent.trim() === name);
    if (!el) return false;
    el.click();
    return true;
  }, name);
const visibleButton = (name) =>
  run((name) => {
    const el = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') ?? e.textContent.trim()) === name || e.textContent.trim() === name);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }, name);
const setHash = (h) => run((h) => { location.hash = h; }, h);
const switches = () =>
  run(() => {
    const out = {};
    for (const el of document.querySelectorAll('[role=switch]')) out[el.getAttribute('aria-label') ?? el.textContent.trim().split('\n')[0]] = el.getAttribute('aria-checked');
    return out;
  });
async function openSettings() {
  await setHash('#/about');
  await sleep(1500);
  let sw = await switches();
  if (Object.keys(sw).length === 0) {
    await run(() => {
      const el = [...document.querySelectorAll('button,[role=tab],a')].find((e) => /^Settings/.test(e.textContent.trim()));
      el?.click();
    });
    await sleep(1000);
    sw = await switches();
  }
  return sw;
}
async function setSwitch(label, want) {
  const now = (await switches())[label];
  if (now === undefined) return 'absent';
  if (now !== String(want)) await clickButton(label);
  await sleep(500);
  return (await switches())[label];
}
const mapReadout = () =>
  run(() => {
    const total = [...document.querySelectorAll('[role=img]')].map((e) => e.getAttribute('aria-label')).find((l) => /stars?$/.test(l ?? ''));
    const cards = [...document.querySelectorAll('button')].map((e) => e.getAttribute('aria-label')).filter((l) => /^Level [1-6]:/.test(l ?? ''));
    const sound = document.querySelector('button[aria-label="Sound"]')?.getAttribute('aria-pressed');
    return { total, cards, sound };
  });
async function openLevel(id) {
  await setHash(`#/level/${id}`);
  await until((id) => window.__riddle?.getState().level.id === id, id, 120_000, `level ${id}`);
  await until(() => [...document.querySelectorAll('button')].some((e) => e.textContent.trim() === "Let's go!"), null, 60_000, 'rules card');
  await sleep(800);
  await clickButton("Let's go!");
  await sleep(1500);
}
async function move(m) {
  await until(() => !window.__riddle.getState().busy, null, 30_000, 'not busy');
  const ok = await run((m) => {
    const s = window.__riddle;
    const n = s.getState().moves.length;
    s.getState().play(m);
    return s.getState().moves.length === n + 1;
  }, m);
  if (!ok) throw new Error('move refused ' + JSON.stringify(m));
  await until(() => { const s = window.__riddle.getState(); return s.status.kind !== 'playing' || !s.busy; }, null, 30_000, 'move over');
}

try {
  note('web view', await toWebview());
  const firstMs = await until(() => !!document.querySelector('button[aria-label="Sound"]') || !!window.__riddle || [...document.querySelectorAll('button')].some((e) => e.textContent.trim() === "Let's go!"), null, 300_000, 'first screen');
  await sleep(2000);
  note('first screen after (ms, from the web view)', firstMs);
  note('first screen heading', await run(() => document.querySelector('h1,h2')?.textContent ?? null));
  note('hash', await run(() => location.hash));
  note('session', await hook());
  note('stored', await stores());

  if (STEP === 'old') {
    note('map', await mapReadout());
    await clickButton('Sound');
    await sleep(500);
    note('settings before', await openSettings());
    note('HD graphics set', await setSwitch('HD graphics', true));
    note('Music set', await setSwitch('Music', false));
    await setHash('#/');
    await sleep(1500);
    for (const [id, hint] of [['wolf-two-sheep', false], ['wolf-goat-cabbage', false], ['two-jugs', true]]) {
      await openLevel(id);
      if (await visibleButton('Skip the guide')) {
        note(`guide shown on ${id}`, true);
        await clickButton('Skip the guide');
        await sleep(500);
      }
      if (hint) await run(() => window.__riddle.getState().askHint());
      for (const m of SOL[id]) await move(m);
      await until((id) => (JSON.parse(localStorage.getItem('riddle-games:progress:v1') ?? '{"stars":{}}').stars ?? {})[id] > 0, id, 30_000, `stars of ${id}`);
      note(`won ${id}`, await hook());
      await sleep(1000);
      await setHash('#/');
      await sleep(1500);
    }
    note('map after wins', await mapReadout());
    // An unfinished level: three moves, one undone, one hint. Left open, as a player who leaves the app on it.
    await openLevel('tower-of-hanoi');
    for (const m of SOL['tower-of-hanoi'].slice(0, 3)) await move(m);
    await run(() => window.__riddle.getState().undo());
    await sleep(1200);
    await run(() => window.__riddle.getState().askHint());
    await sleep(800);
    note('unfinished level as left', await hook());
    await sleep(3000);
    note('stored as left', await stores());
  } else {
    // The update's first (or a later) start: what the player meets, then the map and the settings.
    if (await visibleButton("Let's go!")) {
      await clickButton("Let's go!");
      await sleep(1500);
    }
    note('session after the rules card', await hook());
    note('top bar counter', await run(() => {
      const hits = [...document.querySelectorAll('body *')].filter((e) => /^\d+\s*moves?\s*\W*\s*best \d+$/i.test(e.textContent.replace(/\s+/g, ' ').trim()));
      return hits.length ? hits[hits.length - 1].textContent.replace(/\s+/g, ' ').trim() : null;
    }));
    note('Redo enabled', await run(() => {
      const el = [...document.querySelectorAll('button')].find((e) => /^Redo/.test(e.getAttribute('aria-label') ?? e.textContent.trim()));
      return el ? !el.disabled : 'no Redo button';
    }));
    if (STEP === 'new') {
      // The rest reads the map, which leaves the level: done on the first start only after the level was read.
      await clickButton('Back to levels');
      await sleep(2000);
      if (!(await run(() => !!document.querySelector('button[aria-label="Sound"]')))) { await setHash('#/'); await sleep(2000); }
      note('map', await mapReadout());
      note('settings', await openSettings());
      await setHash('#/');
      await sleep(1500);
      await setHash('#/level/wolf-two-sheep');
      await until(() => window.__riddle?.getState().level.id === 'wolf-two-sheep', null, 120_000, 'level 1');
      await sleep(800);
      await clickButton("Let's go!");
      await sleep(2500);
      note('level 1 guide shown again', await run(() => !!document.querySelector('[data-testid="first-play-guide"]')));
      await setHash('#/');
      await sleep(1500);
    } else {
      await setHash('#/');
      await sleep(2000);
      note('map', await mapReadout());
      note('settings', await openSettings());
      await setHash('#/');
      await sleep(1500);
    }
    note('stored at the end', await stores());
  }
  result.ok = true;
} catch (e) {
  note('FAILED', String(e?.stack ?? e));
  result.ok = false;
}
try {
  await b.switchContext('NATIVE_APP');
  writeFileSync(`${OUT}/${STEP}.png`, Buffer.from(await b.takeScreenshot(), 'base64'));
  // Home, as a player leaves the app; the web view's storage then has time to reach the disk before the app is ended.
  await b.execute('mobile: pressButton', { name: 'home' });
} catch (e) {
  note('home or screenshot failed', String(e));
}
await sleep(10_000);
writeFileSync(`${OUT}/${STEP}.json`, JSON.stringify(result, null, 1));
await b.deleteSession().catch(() => {});
process.exit(result.ok ? 0 : 1);
