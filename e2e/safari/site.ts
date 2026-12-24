/**
 * TEST ONLY. The website's stand-in: one address, /riddle-games/ as on GitHub Pages, under which the built files of
 * today's website or of the launch version are served. `version` is the publish: switching it is the merge going live.
 * The files are served as built. With `hooks` on, index.html alone gets one script more, first in its head: the scene
 * reader of the real-tap tests and a list of page errors. Nothing else of the page is changed, and it presses nothing.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { READ_SCENE } from '../taps/harness';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const EARLY = `<script>window.__earlyErrors=[];addEventListener('error',function(e){window.__earlyErrors.push(String((e.error&&e.error.stack)||e.message||('failed to load '+(e.target&&(e.target.src||e.target.href)))).slice(0,500))},true);addEventListener('unhandledrejection',function(e){window.__earlyErrors.push('unhandled: '+String((e.reason&&e.reason.stack)||e.reason).slice(0,500))});var __name=function(f){return f};(${READ_SCENE.toString()})();</script>`;

/**
 * More for the iOS 27 run (EQM4J), also ahead of the page's own code. It counts the messages the page sends itself and those that
 * arrive, holds one channel of its own to ask whether channels still work (__ask / __answered), numbers each load of the page, and
 * writes down every touch, pointer, click, scroll and address event. It presses nothing and prevents nothing.
 */
const WATCH = () => {
  const w = window as any;
  w.__born = Math.random().toString(36).slice(2, 8);
  try {
    const l = JSON.parse(sessionStorage.getItem('qa:loads') || '[]');
    l.push({ born: w.__born, at: new Date().toISOString(), href: location.href, how: (performance.getEntriesByType('navigation')[0] as any)?.type });
    sessionStorage.setItem('qa:loads', JSON.stringify(l.slice(-60)));
    w.__loads = l;
  } catch (e) { w.__loads = [String(e)]; }
  const N = (w.__chan = { made: 0, sent: 0, arrived: 0 });
  const MC = window.MessageChannel;
  const ports: MessagePort[] = [];
  w.MessageChannel = function () {
    const c = new MC();
    N.made++;
    ports.push(c.port1, c.port2);
    const send = c.port2.postMessage.bind(c.port2);
    const d = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage')!;
    (c.port2 as any).postMessage = (...a: any[]) => { N.sent++; (send as any)(...a); };
    Object.defineProperty(c.port1, 'onmessage', { configurable: true, set(f) { d.set!.call(c.port1, (e: any) => { N.arrived++; f(e); }); }, get() { return d.get!.call(c.port1); } });
    return c;
  };
  const own = new MC();
  ports.push(own.port1, own.port2);
  w.__answered = 0;
  own.port1.onmessage = (e) => { w.__answered = e.data; };
  w.__ask = (n: number) => { own.port2.postMessage(n); return true; };
  w.__freshChannel = () => { w.__fresh = null; const c = new MC(); c.port1.onmessage = () => { w.__fresh = true; }; c.port2.postMessage(0); return true; };
  /** Local try in Chromium only, whose channels outlive its network process: closes them by hand. */
  w.__shutPorts = () => { ports.forEach((p) => p.close()); return ports.length; };
  const ev: any[] = (w.__ev = []);
  const label = (el: any) => { const b = el?.closest?.('button,[role=button],a'); return b ? 'button ' + String(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 40) : el?.tagName ? el.tagName : el === document ? 'document' : 'window'; };
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'click', 'contextmenu', 'scroll', 'selectstart', 'resize', 'blur', 'focus', 'hashchange', 'visibilitychange', 'pagehide', 'pageshow'])
    window.addEventListener(type, (e: any) => {
      const p = e.changedTouches?.[0] ?? e;
      ev.push({ type, t: Date.now(), ts: Math.round(performance.timeOrigin + e.timeStamp), on: label(e.target), x: Math.round(p.clientX ?? -1), y: Math.round(p.clientY ?? -1), id: e.pointerId, trusted: e.isTrusted });
      if (type === 'hashchange') ev[ev.length - 1].hash = location.hash;
      if (type === 'visibilitychange') ev[ev.length - 1].now = document.visibilityState;
      if (ev.length > 900) ev.splice(0, 300);
    }, true);
  w.__seen = () => {
    const out: string[] = [];
    for (const e of Array.from(document.querySelectorAll('button,h1,h2'))) {
      if (e.closest('[inert]') || getComputedStyle(e).visibility === 'hidden') continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.right < 0 || r.left > innerWidth) continue;
      let o = 1;
      for (let x: Element | null = e; x; x = x.parentElement) o *= +getComputedStyle(x).opacity;
      if (o > 0.5) out.push((e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 26));
    }
    return { controls: out.slice(0, 8), words: (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160), href: location.hash };
  };
};
const HEAD = EARLY.replace('</script>', `(${WATCH.toString()})();</script>`);

export type Version = 'old' | 'new';
export async function site(dist: Record<Version, string>, port: number, watch = false) {
  const s = { version: 'old' as Version, maxAge: 2, hooks: false, down: false, log: [] as string[], url: `http://127.0.0.1:${port}/riddle-games/`, blank: `http://127.0.0.1:${port}/blank.html`, close: () => {} };
  const etagOf = (f: string) => { const st = statSync(f); return `"${s.version}-${st.size}${s.hooks && f.endsWith('index.html') ? '-h' : ''}"`; };
  const server = createServer((req, res) => {
    if (s.down) return void req.socket.destroy();
    const p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (p === '/blank.html') s.log.push('200 blank page');
    if (p === '/blank.html') return void res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end('<!doctype html><title>blank</title><body>');
    if (p === '/riddle-games') return void res.writeHead(301, { location: '/riddle-games/' }).end();
    if (!p.startsWith('/riddle-games/')) {
      s.log.push(`404 outside the site: ${p}`);
      return void res.writeHead(404).end();
    }
    const rel = p.slice('/riddle-games/'.length) || 'index.html';
    const file = join(dist[s.version], rel);
    if (!file.startsWith(dist[s.version]) || !existsSync(file) || statSync(file).isDirectory()) {
      s.log.push(`404 ${rel}`);
      return void res.writeHead(404, { 'content-type': 'text/html' }).end('<h1>404</h1>');
    }
    const etag = etagOf(file);
    const head = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', etag, 'cache-control': `max-age=${s.maxAge}` };
    if (req.headers['if-none-match'] === etag) {
      s.log.push(`304 ${rel}`);
      return void res.writeHead(304, head).end();
    }
    let body: Buffer | string = readFileSync(file);
    if (rel === 'index.html' && s.hooks) body = body.toString('utf8').replace('<head>', `<head>${watch ? HEAD : EARLY}`);
    s.log.push(`200 ${rel}${rel === 'index.html' && s.hooks ? ' (with the scene reader)' : ''}`);
    res.writeHead(200, head).end(body);
  });
  if (watch) server.keepAliveTimeout = 900_000; // so that the process that fetched the page can be told by its connection
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  s.close = () => { server.closeAllConnections(); server.close(); };
  return s;
}
export type Site = Awaited<ReturnType<typeof site>>;
