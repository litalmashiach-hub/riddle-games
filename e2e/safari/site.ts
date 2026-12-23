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

export type Version = 'old' | 'new';
export async function site(dist: Record<Version, string>, port: number) {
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
    if (rel === 'index.html' && s.hooks) body = body.toString('utf8').replace('<head>', `<head>${EARLY}`);
    s.log.push(`200 ${rel}${rel === 'index.html' && s.hooks ? ' (with the scene reader)' : ''}`);
    res.writeHead(200, head).end(body);
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  s.close = () => { server.closeAllConnections(); server.close(); };
  return s;
}
export type Site = Awaited<ReturnType<typeof site>>;
