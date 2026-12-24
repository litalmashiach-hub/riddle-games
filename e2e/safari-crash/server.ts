/** TEST ONLY (8E69T). Serves one built website as GitHub Pages does (/riddle-games/), and hands the page its next step. */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' };
export interface Born { id: string; href: string; left: any; w: number; h: number; how: string; at: number; back?: boolean; ua?: string; tab?: string }
export class PageGone extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Site {
  readonly url: string;
  readonly blank: string;
  borns: Born[] = [];
  lastHeard = 0;
  /** The tab in use: a page that another, older tab brings back is noted, and given no work. */
  tab: string | null = null;
  strays: string[] = [];
  leftPages = new Map<string, any>();
  /** Looked at while waiting: says so if Safari's page has crashed, so that nobody waits for an answer in vain. */
  crashed: () => boolean = () => false;
  private lookAt = 0;
  private look() { if (Date.now() < this.lookAt) return; this.lookAt = Date.now() + 3000; if (this.crashed()) throw new PageGone('a crash report came'); }
  private n = 0;
  private next: any = null;
  private done = new Map<number, any>();
  private server;
  private script: string;
  readonly dir: string;
  readonly port: number;
  constructor(dir: string, port: number, fps: number) {
    this.dir = dir;
    this.port = port;
    this.url = `http://127.0.0.1:${port}/riddle-games/`;
    this.blank = `http://127.0.0.1:${port}/blank.html`;
    this.script = `<script>${readFileSync(new URL('./page.js', import.meta.url), 'utf8').replace('__FPS__', String(fps))}</script>`;
    this.server = createServer((req, res) => this.answer(req, res)).listen(port, '127.0.0.1');
  }
  get page() { return this.borns[this.borns.length - 1]; }
  private answer(req: any, res: any) {
    const p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (p.startsWith('/qa/')) {
      let body = '';
      req.on('data', (d: any) => (body += d));
      req.on('end', () => {
        this.lastHeard = Date.now();
        let out: any = {};
        if (p === '/qa/next') {
          // Only the page of the moment is given work: one kept for the Back button asks for nothing.
          if (this.next && body === this.page?.id) { out = this.next; this.next = null; }
        } else {
          const o = JSON.parse(body);
          if (o.type === 'did') this.done.set(o.n, o);
          else if (this.tab && o.tab !== this.tab) this.strays.push(`${new Date().toISOString().slice(11, 19)} ${o.href}`);
          else { for (const l of o.all ?? []) this.leftPages.set(l.id, l); this.borns.push({ ...o, back: o.type === 'back', at: Date.now() }); }
        }
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(out));
      });
      return;
    }
    if (p === '/blank.html') return void res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(`<!doctype html><title>blank</title><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${this.script}<body style="margin:0;height:100vh;background:#fff">blank`);
    if (p === '/riddle-games') return void res.writeHead(301, { location: '/riddle-games/' }).end();
    const rel = p.startsWith('/riddle-games/') ? p.slice('/riddle-games/'.length) || 'index.html' : '';
    const file = join(this.dir, rel);
    if (!rel || !file.startsWith(this.dir) || !existsSync(file) || statSync(file).isDirectory()) return void res.writeHead(404).end();
    const etag = `"${statSync(file).size}"`;
    const head = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', etag, 'cache-control': 'max-age=600' };
    if (req.headers['if-none-match'] === etag) return void res.writeHead(304, head).end();
    const body: Buffer | string = readFileSync(file);
    res.writeHead(200, head).end(rel === 'index.html' ? body.toString('utf8').replace('<head>', `<head>${this.script}`) : body);
  }
  /** Runs a function in the page of the moment. With `go`, the page leaves for that address right after its answer. */
  async run<T>(src: string, arg: unknown = null, ms = 60_000, go?: string): Promise<T> {
    const n = ++this.n;
    const page = this.page?.id;
    this.next = { n, src, arg, go };
    const end = Date.now() + ms;
    for (;;) {
      this.look();
      const r = this.done.get(n);
      if (r) { this.done.delete(n); if (!r.ok) throw new Error(`in the page: ${r.e}`); return r.v as T; }
      if (this.page?.id !== page) { this.next = null; throw new PageGone(`the page ${page} was gone: ${this.page?.href} came by itself`); }
      if (Date.now() > end) { this.next = null; throw new Error(`no answer from the page in ${ms / 1000} s (last heard ${Math.round((Date.now() - this.lastHeard) / 1000)} s ago): ${src.slice(0, 80)}`); }
      await sleep(40);
    }
  }
  /** The next page after `count` pages, whose address begins with `url`. */
  async came(count: number, url: string, ms = 90_000): Promise<Born> {
    const end = Date.now() + ms;
    for (;;) {
      this.look();
      const b = this.borns.slice(count).find((x) => x.href.startsWith(url));
      if (b) return b;
      if (Date.now() > end) throw new Error(`${url} did not come in ${ms / 1000} s; last page ${this.page?.href}`);
      await sleep(40);
    }
  }
  /** Leaves for another address of this website by the page's own script, after `src` has run. */
  async leave(url: string, src = '() => null', arg: unknown = null, ms = 60_000, by?: (url: string) => void, to: Site = this): Promise<{ v: any; page: Born }> {
    const count = to.borns.length;
    const v = await this.run<any>(src, arg, ms, by ? undefined : url);
    by?.(url);
    return { v, page: await to.came(count, url.split('#')[0]) };
  }
  close() { this.server.closeAllConnections(); this.server.close(); }
}
