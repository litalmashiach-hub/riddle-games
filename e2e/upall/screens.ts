/**
 * TEST ONLY, never for merging (task GuCYk). Opens the screens of one built website that have gold or red buttons or a painted title, in Safari
 * on a simulated iPhone, takes a picture of each, and writes down which fills the browser really gives (audit.js). The test script opens the
 * screens and presses the buttons itself; no finger here.
 *   tsx e2e/upall/screens.ts --browser safari|chromium --sites DIR --site base --out DIR --prefix N --port 8765 [--key --cert --caps] [--do map,about,...] [--levels 1,2] [--size 375x549]
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { Site } from './server';
import { ChromiumPhone, SafariPhone, type Phone } from './phone';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out), shots = join(out, 'shots'), PRE = args.prefix ?? args.site;
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari', T0 = Date.now();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => { const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`; console.log(line.slice(0, 1500)); appendFileSync(join(out, `${PRE}-log.txt`), line + '\n'); };
const short = (e: unknown, n = 400) => String(e instanceof Error ? e.message : e).slice(0, n);
const result: any = { site: args.site, screens: {} };
const save = () => writeFileSync(join(out, `${PRE}.json`), JSON.stringify(result));
const stars = Object.fromEntries(LEVELS.slice(0, 6).map((l) => [l.id, 3]));
const SEED = `try{localStorage.setItem('riddle-games:progress:v1', JSON.stringify({stars:${JSON.stringify(stars)}, guidesSeen:${JSON.stringify(LEVELS.map((l) => l.id))}}));localStorage.setItem('riddle-games:settings:v1', JSON.stringify({quality:'low',sound:true,music:true}));}catch(e){}`;
const EARLY = `${SEED}${readFileSync(new URL('./page.js', import.meta.url), 'utf8').replaceAll('__FPS__', '6')}`;
const AUDIT = readFileSync(new URL('./audit.js', import.meta.url), 'utf8').replace(/^\/\*.*?\*\/\s*/s, '');
const TLS = args.key ? { key: args.key, cert: args.cert } : null;
const HOST = TLS && SAFARI ? 'play.all-levels.test' : '127.0.0.1';
const [W, H] = (args.size ?? '375x549').split('x').map(Number);
const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, `profile-${PRE}`), log, { width: W, height: H });
let port = Number(args.port ?? 8765), opened = false, site: Site;
const js = <T>(src: string, arg?: unknown, ms = 60_000) => site.run<T>(src, arg, ms);

async function open(path: string) {
  const last = site;
  site = new Site(resolve(args.sites, args.site), HOST, port++, TLS, EARLY);
  const url = `${site.url}${path}`;
  if (opened) await last.run('(u) => { setTimeout(() => { location.href = u; }, 60); return true; }', url, 60_000).catch((e) => log(`   ${short(e, 200)}`));
  else await phone.open(url);
  let b = await site.came(0, opened ? 60_000 : 240_000);
  if (!b) { log('   the page did not come; opened once more by the system'); await phone.open(url); b = await site.came(0, 240_000); }
  if (!b) throw new Error('the browser never showed the page');
  opened = true;
  return b;
}
const click = (name: string) => js<boolean>(`(n) => { const b = window.__qa.find({ role: 'button', name: n }) || Array.from(document.querySelectorAll('[role=switch]')).find((e) => e.getAttribute('aria-label') === n); if (!b) throw new Error('no ' + n); b.click(); return true; }`, name);
const until = async (what: string, src: string, ms = 150_000, arg?: unknown) => { for (const end = Date.now() + ms; ; await sleep(400)) { if (await js<boolean>(src, arg).catch(() => false)) return; if (Date.now() > end) throw new Error(`not in ${ms / 1000} s: ${what}`); } };
const button = (name: string, ms?: number) => until(`button ${name}`, `(n) => !!window.__qa.find({ role: 'button', name: n })`, ms, name);
async function keep(name: string) {
  const audit = await js<any[]>(AUDIT);
  await phone.shot(join(shots, `${PRE}-${name}`)).catch((e) => log(`picture ${name} failed: ${short(e, 200)}`));
  const grads = audit.filter((a) => a.full !== undefined).map((a) => ({ text: a.text || a.cls.slice(0, 60), image: a.full.slice(0, 300), color: a.color, box: a.box }));
  result.screens[name] = { page: await js('() => innerWidth + "x" + innerHeight'), dpr: await js('() => devicePixelRatio'), audit, errors: await js('() => window.__qa.errors') };
  log(`${name}: ${grads.map((g) => `${g.text.slice(0, 24)} [${g.image === 'none' ? 'NO FILL' : 'filled'}]`).join(', ') || 'no such element'}; ${audit.length} elements; errors ${JSON.stringify(result.screens[name].errors)}`);
  save();
}
async function level(n: number) {
  const l = LEVELS.find((x) => x.number === n)!;
  await open(`/?all&debug#/level/${l.id}`);
  await button("Let's go");
  await until('no loading sign', `() => !document.querySelector('[role=status][aria-label="Loading level"]')`);
  await sleep(4000);
}
async function play(moves: unknown[]) {
  for (const m of moves) { await until('not busy', `() => { const s = window.__riddle.getState(); return !s.busy && s.status.kind === 'playing'; }`, 60_000); await js('(m) => { window.__riddle.getState().play(m); return true; }', m); await sleep(300); }
}
const side = () => (H < W || turned ? '-sideways' : '');
let turned = false;
// A simulator often refuses the first tries to turn it.
async function turn(o: 'PORTRAIT' | 'LANDSCAPE') { for (let i = 1; ; i++) try { return await phone.turn(o); } catch (e) { if (i === 8) throw e; log(`   turn ${o}, try ${i}: ${short(e, 90)}`); await sleep(15_000); } }
const DO: Record<string, () => Promise<void>> = {
  async map() { await open('/?all'); await until('the map', `() => document.querySelectorAll('button').length > 5`); await sleep(5000); await keep(`map${side()}`); },
  async about() {
    await open('/?all#/about'); await button('Reset progress'); await sleep(2500);
    await click('HD graphics'); await sleep(1500); await keep(`about${side()}`);
    if (!side()) { await click('Reset progress'); await button('Keep my stars', 20_000); await sleep(1500); await keep('about-reset-question'); }
  },
  async rules() {
    await level(1); await keep(`rules-card${side()}`);
    await click("Let's go"); await button('Hint', 30_000); await sleep(5000); await keep(`in-play${side()}`);
    await click('HD graphics'); await sleep(8000); await keep(`in-play-hd${side()}`);
  },
  async won() { await level(1); await click("Let's go"); await sleep(4000); await play(LEVELS[0].moves); await button('Next level', 90_000); await sleep(4000); await keep('won'); },
  async lost() { const l = LEVELS[0]; await level(1); await click("Let's go"); await sleep(4000); await play(lossPath(await levelRules(l.dir))!); await until('the red card', `() => !!document.querySelector('[role=dialog],[role=alertdialog]') && /Oh no/.test(document.body.textContent)`, 90_000); await sleep(4000); await keep('lost'); },
  async cannot() { await level(19); await click("Let's go"); await sleep(6000); await keep('level-19'); },
  async endless() { await open('/?all&seed=7#/endless'); await sleep(12_000); await keep('endless'); },
  async gallery() { await open('/gallery.html'); await sleep(4000); await keep('gallery'); },
  async sideways() { if (SAFARI) { await phone.start(); opened = false; await one('map'); } await turn('LANDSCAPE'); turned = true; for (const f of ['map', 'about', 'rules']) await one(f); await turn('PORTRAIT').catch((e) => log(short(e, 150))); turned = false; },
  async levels() {
    for (const n of (args.levels ?? '').split(',').filter(Boolean).map(Number)) try {
      await level(n); await click("Let's go"); await sleep(4000); await keep(`L${String(n).padStart(2, '0')}`);
    } catch (e) { log(`L${n} BROKE OFF: ${short(e)}`); }
  },
};
async function one(name: string) { try { await DO[name](); } catch (e) { log(`${name} BROKE OFF: ${short(e)}`); process.exitCode = 1; } }

if (!SAFARI) await phone.start();
let b = false;
for (const name of (args.do ?? 'map,about,rules,won,lost').split(',')) { await one(name); if (!b && opened) { b = true; result.browser = site.page?.ua; result.can = await js(`() => ({ oklab: CSS.supports('background-image', 'linear-gradient(in oklab, red, blue)'), mix: CSS.supports('color', 'color-mix(in lab, red, red)'), oklch: CSS.supports('color', 'oklch(50% 0.1 90)') })`).catch(short); log(`${result.browser}; ${JSON.stringify(result.can)}`); } }
save();
process.exit();
