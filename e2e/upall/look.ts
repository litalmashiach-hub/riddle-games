/**
 * TEST ONLY, never for merging (task XirwB). Opens every level of one built website in Safari on a simulated iPhone with an old iOS, and
 * takes a picture of each. No finger here: the page is opened by its address, and the rules card is closed by the test script's own click.
 * The wins by touch are run.ts's.
 *
 *   tsx e2e/upall/look.ts --browser safari|chromium --sites DIR --site launch --out DIR --levels 1,2,... [--prefix launch] [--port 8765]
 *                         [--key F --cert F --caps JSON] [--size 375x549] [--minutes N] [--without roundRect] [--first yes] [--compare yes]
 */
import { appendFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS } from '../levels';
import { READ_SCENE } from '../taps/harness';
import { PageGone, Site } from './server';
import { ChromiumPhone, SafariPhone, type Phone } from './phone';
import { BUTTONS as ALL_BUTTONS, TITLE } from './watch';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out), shots = join(out, 'shots'), PRE = args.prefix ?? args.site;
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari', T0 = Date.now(), LIMIT = Number(args.minutes ?? 90) * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => { const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`; console.log(line.slice(0, 1500)); appendFileSync(join(out, `${PRE}-look-log.txt`), line + '\n'); };
const short = (e: unknown, n = 500) => String(e instanceof Error ? e.message : e).slice(0, n);
const result: any = { site: args.site, without: args.without ?? null, looks: [] };
const save = () => writeFileSync(join(out, `${PRE}-look.json`), JSON.stringify(result, null, 1));
const GONE = args.without ? `delete CanvasRenderingContext2D.prototype.${args.without}; window.Path2D && delete Path2D.prototype.${args.without};` : '';
const EARLY = `${GONE}${readFileSync(new URL('./page.js', import.meta.url), 'utf8').replaceAll('__FPS__', args.fps ?? '6')};(${READ_SCENE.toString()})();`;
const TLS = args.key ? { key: args.key, cert: args.cert } : null;
const HOST = TLS && SAFARI ? 'play.all-levels.test' : '127.0.0.1';
const [W, H] = (args.size ?? '375x549').split('x').map(Number);
const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, `profile-${PRE}`), log, { width: W, height: H });
let port = Number(args.port ?? 8765), opened = false, site: Site;
const js = <T>(src: string, arg?: unknown, ms = 60_000) => site.run<T>(src, arg, ms);
const shot = (name: string) => phone.shot(join(shots, `${PRE}-${name}`)).catch((e) => log(`picture ${name} failed: ${short(e, 200)}`));

async function open(path: string) {
  const last = site;
  site = new Site(resolve(args.sites, args.site), HOST, port++, TLS, EARLY);
  const url = `${site.url}${path}`;
  // The same tab goes on, so that no row of tabs takes height away.
  if (opened) await last.run('(u) => { setTimeout(() => { location.href = u; }, 60); return true; }', url, 60_000).catch((e) => log(`   ${short(e, 200)}`));
  else await phone.open(url);
  let b = await site.came(0, opened ? 60_000 : 240_000);
  if (!b) { log('   the page did not come; opened once more by the system'); await phone.open(url); b = await site.came(0, 240_000); }
  if (!b) throw new Error('Safari never showed the page');
  opened = true;
  return b;
}
const WORDS = `() => document.body.innerText.replace(/\\s+/g, ' ').trim().slice(0, 300)`;
/** The buttons that show, with the fill that the browser gives them. */
const BUTTONS = `() => Array.from(document.querySelectorAll('button')).filter(window.__qa.shown).slice(0, 14).map((b) => { const c = getComputedStyle(b); return { name: (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 40), image: c.backgroundImage.slice(0, 160), color: c.backgroundColor, ink: c.color, gradient: /gradient/.test(b.className) }; })`;
const STATE = `() => {
  const card = document.querySelector('[role=alertdialog]'), go = window.__qa.find({ role: 'button', name: "Let's go" });
  return { failed: !!card && /can.t be shown/.test(card.textContent) ? card.textContent.replace(/\\s+/g, ' ').trim() : null, go: !!go, ready: !!(window.__taps && window.__taps.ready()), loading: !!document.querySelector('[role=status][aria-label="Loading level"]') };
}`;

async function first() {
  const b = await open('/');
  result.browser = b.ua;
  result.has = await js(`() => ({ roundRect: typeof CanvasRenderingContext2D.prototype.roundRect, arcTo: typeof CanvasRenderingContext2D.prototype.arcTo, hasOwn: typeof Object.hasOwn, layers: typeof CSSLayerBlockRule, oklab: CSS.supports('background-image', 'linear-gradient(in oklab, red, blue)'), page: innerWidth + 'x' + innerHeight, screen: screen.width + 'x' + screen.height })`);
  log(`${b.ua}; ${JSON.stringify(result.has)}`);
  let words = '';
  for (let i = 0; i < 60; i++) { words = await js<string>(WORDS); if (words.length > 20 && (await js<number>(`() => Array.from(document.querySelectorAll('button')).filter(window.__qa.shown).length`)) > 0) break; await sleep(1000); }
  await sleep(6000);
  result.first = { title: await js(TITLE), all: await js(ALL_BUTTONS), words: await js<string>(WORDS), buttons: await js(BUTTONS), errors: await js('() => window.__qa.errors') };
  await shot('00-first-visit');
  log(`FIRST VISIT: ${JSON.stringify(result.first)}`);
  save();
}

async function look(n: number) {
  const level = LEVELS.find((l) => l.number === n)!, from = Date.now(), L = `L${String(n).padStart(2, '0')}`;
  const r: any = { level: n, id: level.id, title: level.title, result: '' };
  result.looks.push(r);
  try {
    await open(`/?all&debug#/level/${level.id}`);
    const came = async () => {
      for (const end = Date.now() + 150_000; Date.now() < end; await sleep(400)) {
        const s = await js<any>(STATE).catch((e) => { if (e instanceof PageGone) throw e; return null; });
        if (s?.failed) { await sleep(1500); const t = await js<any>(STATE); if (t.failed) return t; } // the card must stand for a moment
        else if (s?.ready && s.go && !s.loading) return s;
      }
      return { ...(await js<any>(STATE)), late: true };
    };
    let s = await came();
    if (!s.failed && !s.late) { await sleep(3000); s = await js<any>(STATE); } // The scene is made just after its first words show; the card, if any, comes then.
    r.seconds = Math.round((Date.now() - from) / 100) / 10;
    const cannot = async (when: string, card: string) => {
      r.card = card;
      await shot(`${L}-cannot-be-shown`);
      await js(`() => { window.__qa.find({ role: 'button', name: 'Try again' }).click(); return true; }`);
      await sleep(5000);
      let a = await js<any>(STATE);
      if (!a.failed && a.go) { await js(`() => { window.__qa.find({ role: 'button', name: "Let's go" }).click(); return true; }`); await sleep(4000); a = await js<any>(STATE); }
      r.afterTryAgain = a.failed ? 'the same card' : 'no card';
      r.result = `CANNOT BE SHOWN ${when}`;
      await shot(`${L}-after-try-again`);
    };
    if (s.failed) await cannot('at once', s.failed);
    else if (s.late) { r.result = `NOT OPEN in 150 s: ${JSON.stringify(s)}; ${await js<string>(WORDS)}`; await shot(`${L}-not-open`); }
    else {
      if (n === 1) { await sleep(1500); r.buttons = await js(BUTTONS); }
      if (n === 1 || n === 19) await shot(`${L}-rules-card`);
      await js(`() => { window.__qa.find({ role: 'button', name: "Let's go" }).click(); return true; }`);
      await sleep(5000);
      const t = await js<any>(STATE);
      if (t.failed) await cannot('once its rules card is closed', t.failed);
      else {
        r.result = t.go ? 'opened; its rules card stayed' : 'opened';
        r.pieces = await js<number>('() => window.__taps.targets().length').catch((e) => short(e, 100));
        if (n === 1 || n === 12) { r.buttonsInPlay = await js(ALL_BUTTONS); log(`   L${n} in play: ${JSON.stringify(r.buttonsInPlay)}`); }
        await shot(L);
      }
    }
    r.errors = await js('() => window.__qa.errors');
  } catch (e) { r.result = `TEST BROKE OFF: ${short(e)}`; await shot(`${L}-broke-off`); }
  log(`${L} ${level.title}: ${r.result}; ${r.seconds} s; pieces ${r.pieces}; ${r.afterTryAgain ? `Try again: ${r.afterTryAgain}; ` : ''}errors ${JSON.stringify(r.errors)}`);
  save();
}

/** The two frames of level 19 drawn by the browser's own call and by arcs, compared in this browser. */
async function compare() {
  result.compare = await js(`() => {
    const old = (g, at, r) => { const s = 128 - 2 * at; g.beginPath(); g.roundRect(at, at, s, s, r); g.stroke(); };
    const now = (g, at, r) => { const e = 128 - at; g.beginPath(); g.moveTo(at + r, at); g.arcTo(e, at, e, e, r); g.arcTo(e, e, at, e, r); g.arcTo(at, e, at, at, r); g.arcTo(at, at, e, at, r); g.closePath(); g.stroke(); };
    const draw = (which, frame) => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
      if (which === 'slide') { g.strokeStyle = '#fff2a8'; g.lineWidth = 7; frame(g, 6, 16); }
      else { g.lineJoin = 'round'; g.strokeStyle = 'rgba(16, 40, 34, 0.85)'; g.lineWidth = 16; frame(g, 10, 16); g.strokeStyle = '#b6f5e3'; g.lineWidth = 8; frame(g, 10, 16); }
      return { data: g.getImageData(0, 0, 128, 128).data, url: c.toDataURL() }; };
    if (!CanvasRenderingContext2D.prototype.roundRect) return 'this browser has no roundRect';
    const o = {}; for (const w of ['slide', 'held']) { const a = draw(w, old), b = draw(w, now); let n = 0, max = 0, ink = 0; for (let i = 0; i < a.data.length; i++) { const d = Math.abs(a.data[i] - b.data[i]); if (d) { n++; max = Math.max(max, d); } if (i % 4 === 3 && a.data[i]) ink++; } o[w] = { valuesThatDiffer: n, most: max, inkedPixels: ink, old: a.url, now: b.url }; }
    return o; }`);
  log(`COMPARE: ${JSON.stringify(result.compare, (k, v) => (k === 'old' || k === 'now' ? undefined : v))}`);
  save();
}

try {
  if (!SAFARI) await phone.start(); // Safari is opened by the system's own "open this address"; no touch is needed here.
  if (args.first !== 'no') await first();
  if (args.compare === 'yes') await compare();
  for (const n of (args.levels || '').split(',').filter(Boolean).map(Number)) {
    if (LIMIT - (Date.now() - T0) < 0) { log(`LEFT OUT for lack of time: level ${n}`); result.looks.push({ level: n, result: 'LEFT OUT for lack of time' }); continue; }
    await look(n);
  }
  log(`ALL: ${result.looks.filter((r: any) => r.result === 'opened').length} of ${result.looks.length} opened; the others: ${result.looks.filter((r: any) => r.result !== 'opened').map((r: any) => `${r.level}: ${r.result}`).join(' | ') || 'none'}`);
} catch (e) { log(`BROKE OFF: ${short(e instanceof Error ? e.stack : e, 1500)}`); process.exitCode = 1; }
save();
process.exit();
