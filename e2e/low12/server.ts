/** TEST ONLY. One built website on an address of its own, whose page asks here for the test's next question. */
import { createServer as plain } from 'node:http';
import { createServer as secure } from 'node:https';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export interface Born { id: string; href: string; how: string; w: number; h: number; ua: string; at: number }
export class PageGone extends Error {}

export class Site {
  borns: Born[] = [];
  asked: string[] = [];
  private n = 0;
  private waiting: { res: any } | null = null;
  private work: any[] = [];
  private done = new Map<number, any>();
  private server: any;
  readonly url: string;
  constructor(readonly dir: string, host: string, port: number, tls: { key: string; cert: string } | null, readonly early: string) {
    this.url = `${tls ? 'https' : 'http'}://${host}:${port}`;
    const f = (req: any, res: any) => this.answer(req, res);
    this.server = tls ? secure({ key: readFileSync(tls.key), cert: readFileSync(tls.cert) }, f) : plain(f);
    this.server.keepAliveTimeout = 900_000;
    this.server.listen(port);
  }
  get page() { return this.borns.at(-1); }
  private hand() {
    const w = this.waiting;
    if (!w || !this.work.length) return;
    this.waiting = null;
    w.res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(this.work.shift()));
  }
  private answer(req: any, res: any) {
    const u = new URL(req.url ?? '/', 'http://x');
    const p = decodeURIComponent(u.pathname);
    if (p.startsWith('/qa/')) {
      let body = '';
      req.on('data', (d: any) => (body += d));
      req.on('end', () => {
        if (p === '/qa/next') {
          if (body !== this.page?.id) return void setTimeout(() => res.writeHead(200).end('{}'), 1500);
          this.waiting?.res.end('{}');
          const mine = { res };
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
    const html = (s: string) => void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(s);
    if (p === '/blank') return html('<!doctype html><title>blank</title>');
    // Only for the plays at a height that is not Safari's own: the game in a frame of that height at the top of the page.
    if (p === '/frame') return html(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Frame</title><style>*{margin:0}html,body{height:100%;overflow:hidden;background:#345}iframe{position:absolute;inset:0 0 auto 0;width:100%;height:${Number(u.searchParams.get('h'))}px;border:0}</style><iframe src="/?all&debug#/level/twelve-coins"></iframe></html>`);
    const rel = p.slice(1) || 'index.html';
    const file = join(this.dir, rel);
    // No offline worker: it would hand out the page without this test's script.
    if (rel === 'sw.js' || !file.startsWith(this.dir) || !existsSync(file) || statSync(file).isDirectory()) { this.asked.push(`404 ${p}`); return void res.writeHead(404).end(); }
    this.asked.push(`200 ${p}`);
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(rel === 'index.html' ? body.toString('utf8').replace('<head>', `<head><script>${this.early}</script>`) : body);
  }
  async run<T>(src: string, arg: unknown = null, ms = 300_000): Promise<T> {
    const n = ++this.n;
    const page = this.page?.id;
    this.work.push({ n, src, arg: arg ?? null });
    this.hand();
    const end = Date.now() + ms;
    for (;;) {
      const r = this.done.get(n);
      if (r) { this.done.delete(n); if (!r.ok) throw new Error(`in the page: ${r.e}`); return r.v as T; }
      if (this.page?.id !== page) throw new PageGone(`page ${page} was gone, ${this.page?.id} came (${this.page?.how})`);
      if (Date.now() > end) { this.work = this.work.filter((w) => w.n !== n); throw new Error(`no answer from the page in ${ms / 1000} s: ${src.slice(0, 80)}`); }
      await sleep(15);
      this.hand();
    }
  }
  async came(count: number, ms: number): Promise<Born | null> {
    for (const end = Date.now() + ms; ; await sleep(100)) { const b = this.borns[count]; if (b || Date.now() > end) return b ?? null; }
  }
}
