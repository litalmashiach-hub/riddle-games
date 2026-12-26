/** TEST ONLY (8Rhki). The built website on this machine, unframed as on the web, and a plain tall page; both hand their page its next question of the test. */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export interface Born { type: string; id: string; href: string; how: string; w: number; h: number; ua: string; at: number }
export class PageGone extends Error {}
export class Site {
  borns: Born[] = [];
  private n = 0;
  private waiting: { id: string; res: any } | null = null;
  private work: any[] = [];
  private done = new Map<number, any>();
  private hook: string;
  readonly at: string;
  private server: any;
  constructor(readonly dir: string, port: number, more: string) {
    this.at = `http://127.0.0.1:${port}`;
    this.hook = `<script>${readFileSync(new URL('./page.js', import.meta.url), 'utf8').replace('__WHERE__', 'frame')};${more}</script>`;
    this.server = createServer((q, s) => this.answer(q, s)).listen(port);
    this.server.keepAliveTimeout = 900_000;
  }
  page() { return this.borns.at(-1); }
  private hand() {
    const w = this.waiting;
    if (!w || !this.work.length) return;
    this.waiting = null;
    w.res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(this.work.shift()));
  }
  private answer(req: any, res: any) {
    const p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (p.startsWith('/qa/')) {
      let body = '';
      req.on('data', (d: any) => (body += d));
      req.on('end', () => {
        if (p === '/qa/next') {
          const id = body.split(' ')[1];
          if (id !== this.page()?.id) return void setTimeout(() => res.writeHead(200).end('{}'), 1500);
          this.waiting?.res.end('{}');
          const mine = { id, res };
          this.waiting = mine;
          setTimeout(() => { if (this.waiting === mine) { this.waiting = null; res.writeHead(200).end('{}'); } }, 9000);
          res.on('close', () => { if (this.waiting === mine) this.waiting = null; });
          return this.hand();
        }
        const o = JSON.parse(body);
        if (o.type === 'did') this.done.set(o.n, o);
        else { this.borns.push({ ...o, at: Date.now() }); this.work = []; }
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end('{}');
      });
      return;
    }
    if (p === '/tall') return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(`<!doctype html><html><head>${this.hook}<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Tall page</title></head><body style="margin:0;font:20px sans-serif">${Array.from({ length: 120 }, (_, i) => `<p style="margin:20px 80px">Line ${i + 1}</p>`).join('')}</body></html>`);
    const rel = p.slice(1) || 'index.html';
    const file = join(this.dir, rel);
    if (!file.startsWith(this.dir) || !existsSync(file) || statSync(file).isDirectory()) return void res.writeHead(404).end();
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(rel === 'index.html' ? body.toString('utf8').replace('<head>', `<head>${this.hook}`) : body);
  }
  async run<T>(src: string, arg: unknown = null, ms = 300_000): Promise<T> {
    const n = ++this.n;
    const page = this.page()?.id;
    this.work.push({ n, src, arg: arg ?? null });
    this.hand();
    for (const end = Date.now() + ms; ; ) {
      const r = this.done.get(n);
      if (r) { this.done.delete(n); if (!r.ok) throw new Error(`in the page: ${r.e}`); return r.v as T; }
      if (this.page()?.id !== page) throw new PageGone(`page ${page} was gone, ${this.page()?.id} came (${this.page()?.how})`);
      if (Date.now() > end) { this.work = this.work.filter((w) => w.n !== n); throw new Error(`no answer from the page in ${ms / 1000} s: ${src.slice(0, 80)}`); }
      await sleep(15);
      this.hand();
    }
  }
  async came(count: number, ms: number): Promise<Born | null> {
    for (const end = Date.now() + ms; ; await sleep(100)) {
      const b = this.borns[count];
      if (b || Date.now() > end) return b ?? null;
    }
  }
  close() { this.server.closeAllConnections(); this.server.close(); }
}
