/**
 * TEST ONLY, never for merging (task PBzn1). What a visitor in Safari sees when the connection dies without a word: while a level is on its way
 * ("level"), at the first loading dots ("dots"), and when the game's first script fails once ("fails"). No finger here: the script clicks.
 *
 * The website comes by HTTP/2, as from its real host, through a small relay. When the line "dies", the relay swallows every byte of the
 * connections that there are, both ways, and closes nothing. New connections are swallowed too until the line is "back".
 * The test's own questions to the page go to an address of their own (the next port).
 *
 *   tsx e2e/upall/line.ts --browser safari|chromium --sites DIR --site new --out DIR --levels dots,fails,level --key F --cert F [--caps JSON] [--prefix line] [--port 8765]
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createSecureServer } from 'node:http2';
import { connect, createServer, type Socket } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { PageGone, Site } from './server';
import { ChromiumPhone, SafariPhone, type Phone } from './phone';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out), shots = join(out, 'shots'), PRE = args.prefix ?? 'line', T0 = Date.now();
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari', HOST = SAFARI ? 'play.all-levels.test' : '127.0.0.1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => { const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`; console.log(line.slice(0, 1500)); appendFileSync(join(out, `${PRE}-line-log.txt`), line + '\n'); };
const short = (e: unknown, n = 400) => String(e instanceof Error ? e.message : e).slice(0, n);
const TLS = { key: args.key, cert: args.cert };
const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, `profile-${PRE}`), log);
const shot = (n: string) => phone.shot(join(shots, `${PRE}-${n}`)).catch((e) => log(`picture ${n} failed: ${short(e)}`));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

let port = Number(args.port ?? 8765);
/** The website behind the relay. `first`: what becomes of the first request for the game's first script. */
class Line {
  readonly qa: Site;
  readonly url: string;
  events: string[] = [];
  private socks: { dead: boolean; n: number }[] = [];
  private newIs: 'well' | 'dead' = 'well';
  private from = Date.now();
  constructor(readonly dir: string, private first: 'comes' | 'dies' | 'fails') {
    const p = port; port += 3;
    this.url = `https://${HOST}:${p}`;
    const early = readFileSync(new URL('./page.js', import.meta.url), 'utf8').replaceAll('__FPS__', '6').replaceAll("'/qa/", `'https://${HOST}:${p + 1}/qa/`);
    this.qa = new Site(dir, HOST, p + 1, TLS, '');
    (this.qa as any).server.prependListener('request', (_: any, res: any) => res.setHeader('access-control-allow-origin', '*'));
    const web = createSecureServer({ key: readFileSync(TLS.key), cert: readFileSync(TLS.cert), allowHTTP1: true });
    web.on('request', (req: any, res: any) => {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), rel = path.slice(1) || 'index.html', file = join(this.dir, rel);
      if (req.method !== 'GET' || rel === 'index.html' || /\/assets\/index-/.test(path)) this.say(`${req.method} ${path} by HTTP/${req.httpVersion}`);
      if (req.method === 'POST') return void res.writeHead(405).end(); // as a static host
      if (rel === 'sw.js' || !file.startsWith(this.dir) || !existsSync(file) || statSync(file).isDirectory()) return void res.writeHead(404).end();
      if (/\/assets\/index-[\w-]+\.js$/.test(path) && this.first !== 'comes') {
        const how = this.first; this.first = 'comes';
        if (how === 'fails') { this.say('the first script is answered with an error'); return void res.writeHead(503).end(); }
        this.die('well'); return;
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': rel === 'index.html' ? 'no-store' : 'max-age=600' });
      if (req.method === 'HEAD') return void res.end();
      const body = readFileSync(file);
      res.end(rel === 'index.html' ? body.toString('utf8').replace('<head>', `<head><script>${early}</script>`) : body);
    });
    web.listen(p + 2);
    createServer((c) => {
      const s = { dead: this.newIs === 'dead', n: this.socks.length + 1 };
      this.socks.push(s);
      this.say(`connection ${s.n} comes${s.dead ? ', and is dead' : ''}`);
      const up: Socket = connect(p + 2, '127.0.0.1');
      c.on('data', (d) => { if (!s.dead) up.write(d); });
      up.on('data', (d) => { if (!s.dead) c.write(d); });
      c.on('close', () => { this.say(`connection ${s.n} closed by the browser${s.dead ? ' (it was dead)' : ''}`); up.destroy(); });
      up.on('close', () => { if (!s.dead) c.destroy(); });
      c.on('error', () => {}); up.on('error', () => {});
    }).listen(p);
  }
  say(s: string) { this.events.push(`${((Date.now() - this.from) / 1000).toFixed(1)} ${s}`); }
  die(fresh: 'well' | 'dead') { this.socks.forEach((s) => (s.dead = true)); this.newIs = fresh; this.say(`THE LINE DIES (${this.socks.length} connections; new ones are ${fresh})`); }
  back() { this.newIs = 'well'; this.say('THE LINE IS BACK for new connections'); }
}
/** What the visitor sees. */
const SEES = `() => {
  const card = document.querySelector('[role=alertdialog]'), on = (e) => !!e && e.getBoundingClientRect().width > 0;
  if (on(card)) return 'card: ' + card.textContent.replace(/\\s+/g, ' ').trim().slice(0, 160);
  if (document.getElementById('boot')) return 'the first dots';
  if (on(document.querySelector('[role=status][aria-label="Loading level"]'))) return 'Opening level';
  if (/#\\/level/.test(location.hash)) return [...document.querySelectorAll('button')].some((b) => /Let's go/.test(b.textContent)) ? 'THE LEVEL, rules card up' : 'the level page: ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 80);
  return [...document.querySelectorAll('button')].some((b) => /^Level \\d+:/.test(b.getAttribute('aria-label') || '')) ? 'THE MAP' : 'something else: ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 80);
}`;
const click = (src: string) => `() => { const b = ${src}; if (!b) return false; b.click(); return true; }`;
let opened = false, last: Line | null = null;

async function play(what: 'dots' | 'fails' | 'level') {
  const line = new Line(resolve(args.sites, args.site), what === 'dots' ? 'dies' : what === 'fails' ? 'fails' : 'comes');
  const from = Date.now(), r: any = { what, site: args.site, sees: [], result: '' }, at = () => Math.round((Date.now() - from) / 100) / 10;
  log(`===== ${what}, ${args.site}`);
  if (opened) await last!.qa.run('(u) => { setTimeout(() => { location.href = u; }, 60); return true; }', `${line.url}/?all`, 20_000).catch(() => phone.open(`${line.url}/?all`));
  else await phone.open(`${line.url}/?all`).catch((e) => log(short(e)));
  opened = true; last = line;
  if (!(await line.qa.came(0, 240_000))) throw new Error('the page never came');
  let was = '';
  /** Looks until `till` is seen; false when the time is over. */
  const see = async (till: RegExp, ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) {
      const s = await line.qa.run<string>(SEES, null, 15_000).catch((e) => (e instanceof PageGone ? `a fresh page (${line.qa.borns.length})` : `no answer from the page: ${short(e, 80)}`));
      if (s !== was) { was = s; r.sees.push([at(), s]); log(`   ${at()} s: ${s}`); }
      if (till.test(s)) return true;
    }
    return false;
  };
  if (what === 'level') {
    if (!(await see(/THE MAP/, 90_000))) throw new Error('no map');
    await sleep(1500);
    line.die('dead');
    await line.qa.run(click(`document.querySelector('button[aria-label^="Level 7:"]')`));
    setTimeout(() => line.back(), 20_000);
    const a = await see(/THE LEVEL|card:/, 200_000);
    await shot(`${what}-1`);
    if (!a) r.result = `STANDS FOR GOOD: ${was}, after 200 s`;
    else if (/^card/.test(was)) {
      r.cardAt = at();
      await line.qa.run(click(`[...document.querySelectorAll('[role=alertdialog] button')].find((b) => /Try again/.test(b.textContent))`));
      line.say('"Try again" pressed');
      await sleep(400);
      let tries = 1, b = await see(/THE LEVEL|card:/, 100_000);
      while (/^card/.test(was) && tries < 4) { tries++; was = ''; await line.qa.run(click(`[...document.querySelectorAll('[role=alertdialog] button')].find((b) => /Try again/.test(b.textContent))`)); line.say(`"Try again" pressed, ${tries}`); await sleep(400); b = await see(/THE LEVEL|card:/, 100_000); }
      r.result = /THE LEVEL/.test(was) ? `the card after ${r.cardAt} s; "Try again" (${tries}) opened the level at ${at()} s` : `NOT OPEN after ${tries} times "Try again": ${was}`;
      await shot(`${what}-2`);
    } else r.result = `the level opened by itself at ${at()} s`;
  } else {
    const a = await see(/THE MAP/, 230_000);
    r.result = a ? `the map at ${at()} s, ${line.qa.borns.length} pages` : `STANDS FOR GOOD: ${was}, after 230 s`;
    await shot(`${what}-1`);
  }
  r.events = line.events; r.errors = await line.qa.run('() => window.__qa.errors', null, 10_000).catch(() => null);
  log(`RESULT ${args.site} ${what}: ${r.result}; on the line: ${line.events.join(' | ')}; errors ${JSON.stringify(r.errors)}`);
  result.push(r); writeFileSync(join(out, `${PRE}-line.json`), JSON.stringify(result, null, 1));
}
const result: any[] = [];
if (!SAFARI) await phone.start();
for (const w of args.levels.split(',') as ('dots' | 'fails' | 'level')[]) await play(w).catch((e) => { log(`RESULT ${args.site} ${w}: BROKE OFF: ${short(e)}; on the line: ${last?.events.join(' | ')}`); process.exitCode = 1; });
log(`ALL: ${result.map((r) => `${r.what}: ${r.result}`).join(' | ')}`);
process.exit();
