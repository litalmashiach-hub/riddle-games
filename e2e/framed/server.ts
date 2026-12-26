/**
 * TEST ONLY. Two addresses of two different websites on this machine: an outer page with a bar and one frame below it, and the
 * address that the frame shows, which holds the built game. The frame's sandbox, its content rules and its pass (a cookie that is
 * kept apart for each outer website) are of the kind that a hosting page puts around other people's pages. Both hand their page
 * its next question of the test.
 */
import { createServer as plain } from 'node:http';
import { createServer as secure } from 'node:https';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export type Where = 'top' | 'frame';
export interface Born { where: Where; type: string; id: string; href: string; how: string; w: number; h: number; ua: string; secure: boolean; at: number }
export class PageGone extends Error {}

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-pointer-lock';
const FRAME_RULES = `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; form-action 'self'; frame-src 'self' blob: data:; object-src 'none'; base-uri 'self'; sandbox ${SANDBOX} allow-popups`;
const FRAME_POWERS = 'camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), hid=(), serial=(), bluetooth=(), midi=(), payment=(), idle-detection=(), autoplay=()';

export class Framed {
  borns: Born[] = [];
  /** What the frame's address answered, and requests for the game's files that came without the pass. */
  asked: string[] = [];
  withoutPass: string[] = [];
  refused: string[] = [];
  private n = 0;
  private waiting: Record<Where, { id: string; res: any } | null> = { top: null, frame: null };
  private work: Record<Where, any[]> = { top: [], frame: [] };
  private done = new Map<number, any>();
  private servers: any[] = [];
  private hooks: Record<Where, string>;
  readonly top: string;
  readonly frame: string;
  constructor(readonly dir: string, topHost: string, frameHost: string, port: number, tls: { key: string; cert: string } | null, more: string) {
    const s = tls ? 'https' : 'http';
    this.top = `${s}://${topHost}:${port}`;
    this.frame = `${s}://${frameHost}:${port + 1}`;
    const js = readFileSync(new URL('./page.js', import.meta.url), 'utf8');
    this.hooks = { top: `<script>${js.replace('__WHERE__', 'top')}</script>`, frame: `<script>${js.replace('__WHERE__', 'frame')};${more}</script>` };
    for (const [p, where] of [[port, 'top'], [port + 1, 'frame']] as const) {
      const f = (req: any, res: any) => this.answer(where, req, res);
      const server = tls ? secure({ key: readFileSync(tls.key), cert: readFileSync(tls.cert) }, f) : plain(f);
      server.keepAliveTimeout = 900_000;
      this.servers.push(server.listen(p));
    }
  }
  page(where: Where) { return this.borns.filter((b) => b.where === where).at(-1); }
  private hand(where: Where) {
    const w = this.waiting[where];
    if (!w || !this.work[where].length) return;
    this.waiting[where] = null;
    w.res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(this.work[where].shift()));
  }
  private answer(where: Where, req: any, res: any) {
    const u = new URL(req.url ?? '/', 'http://x');
    const p = decodeURIComponent(u.pathname);
    if (p.startsWith('/qa/')) {
      let body = '';
      req.on('data', (d: any) => (body += d));
      req.on('end', () => {
        if (p === '/qa/next') {
          const id = body.split(' ')[1];
          // Only the newest page of its kind is asked: an older one, kept for the Back button, gets nothing.
          if (id !== this.page(where)?.id) return void setTimeout(() => res.writeHead(200).end('{}'), 1500);
          this.waiting[where]?.res.end('{}');
          const mine = { id, res };
          this.waiting[where] = mine;
          setTimeout(() => { if (this.waiting[where] === mine) { this.waiting[where] = null; res.writeHead(200).end('{}'); } }, 9000);
          res.on('close', () => { if (this.waiting[where] === mine) this.waiting[where] = null; });
          return this.hand(where);
        }
        const o = JSON.parse(body);
        if (o.type === 'did') this.done.set(o.n, o);
        else { this.borns.push({ ...o, at: Date.now() }); this.work[where] = []; }
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end('{}');
      });
      return;
    }
    if (where === 'top') {
      if (p === '/blank') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>blank</title>');
      if (p !== '/page') return void res.writeHead(404).end();
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'cross-origin-opener-policy': 'same-origin-allow-popups', 'cross-origin-resource-policy': 'same-origin', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-content-type-options': 'nosniff',
        'content-security-policy': `frame-ancestors 'self'; frame-src ${this.frame}; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self' ${this.frame}; base-uri 'none'; object-src 'none'; form-action 'none'`,
      }).end(`<!doctype html><html lang="en"><head><meta charset="utf-8">${this.hooks.top}<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Frame test</title>
<style>*{box-sizing:border-box;margin:0;padding:0}html,body{height:100%;overflow:hidden;overscroll-behavior:none;background:#1f1f1f;color:#fff;font:13px/1.4 sans-serif}header{position:absolute;inset:0 0 auto 0;height:48px;padding:14px;border-bottom:1px solid #333}main{position:absolute;inset:48px 0 0 0}iframe{position:absolute;inset:0;width:100%;height:100%;border:0;overflow:clip}</style></head>
<body><header>Frame test</header><main><iframe sandbox="${SANDBOX}" allow="fullscreen; clipboard-write; gamepad; screen-wake-lock; autoplay" allowfullscreen referrerpolicy="no-referrer" src="${this.frame}/start${u.search}"></iframe></main></body></html>`);
      return;
    }
    if (p === '/start') {
      const pass = this.frame.startsWith('https') ? '__Host-pass=yes; Path=/; Max-Age=3600; Secure; HttpOnly; SameSite=None; Partitioned' : 'pass=yes; Path=/; Max-Age=3600; HttpOnly';
      return void res.writeHead(302, { location: `/game/v1/${u.search}`, 'set-cookie': pass, 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' }).end();
    }
    const rel = p.startsWith('/game/v1/') ? p.slice('/game/v1/'.length) || 'index.html' : '';
    const file = join(this.dir, rel);
    const note = (code: number) => this.asked.push(`${code} ${p}`);
    if (!rel || !file.startsWith(this.dir) || !existsSync(file) || statSync(file).isDirectory()) { note(404); return void res.writeHead(404).end(); }
    // Noted and served all the same, so that one run answers both questions.
    if (!/pass=yes/.test(req.headers.cookie ?? '')) this.withoutPass.push(p);
    note(200);
    const body: Buffer | string = readFileSync(file);
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'private, no-cache, no-transform', 'content-security-policy': `${FRAME_RULES}; frame-ancestors 'self' ${this.top}`, 'permissions-policy': FRAME_POWERS,
      'cross-origin-resource-policy': 'same-origin', 'origin-agent-cluster': '?1', 'referrer-policy': 'no-referrer', 'service-worker-allowed': '/__no_sw__/', 'x-content-type-options': 'nosniff',
    }).end(rel === 'index.html' ? body.toString('utf8').replace('<head>', `<head>${this.hooks.frame}`) : body);
  }
  /** Runs a reading function in the newest page of its kind. */
  async run<T>(where: Where, src: string, arg: unknown = null, ms = 420_000): Promise<T> {
    const n = ++this.n;
    const page = this.page(where)?.id;
    this.work[where].push({ n, src, arg: arg ?? null });
    this.hand(where);
    const end = Date.now() + ms;
    for (;;) {
      const r = this.done.get(n);
      if (r) { this.done.delete(n); if (!r.ok) throw new Error(`in the page: ${r.e}`); return r.v as T; }
      if (this.page(where)?.id !== page) throw new PageGone(`the ${where} page ${page} was gone, ${this.page(where)?.id} came (${this.page(where)?.how})`);
      if (Date.now() > end) { this.work[where] = this.work[where].filter((w) => w.n !== n); throw new Error(`no answer from the ${where} page in ${ms / 1000} s: ${src.slice(0, 80)}`); }
      await sleep(15);
      this.hand(where);
    }
  }
  /** The next page of a kind after `count` pages in all. */
  async came(where: Where, count: number, ms: number): Promise<Born | null> {
    for (const end = Date.now() + ms; ; await sleep(100)) {
      const b = this.borns.slice(count).find((x) => x.where === where);
      if (b || Date.now() > end) return b ?? null;
    }
  }
  close() { for (const s of this.servers) { s.closeAllConnections(); s.close(); } }
}
