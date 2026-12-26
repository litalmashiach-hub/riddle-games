// TEST ONLY (XdnYH). node server.mjs <dist> <out> <ids,comma>
import http from 'node:http'; import { appendFileSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'; import { join, extname, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const [dist, out, idList] = process.argv.slice(2), ids = idList.split(','), here = dirname(fileURLToPath(import.meta.url)), tries = {};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
mkdirSync(out, { recursive: true });
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), q = u.searchParams, body = await new Promise((r) => { const b = []; req.on('data', (d) => b.push(d)); req.on('end', () => r(Buffer.concat(b))); });
  const send = (x, t = 'text/plain') => { res.writeHead(200, { 'content-type': t, 'cache-control': 'no-store' }); res.end(x); }, clean = (k) => (q.get(k) || '').replace(/[^\w.-]/g, '');
  if (u.pathname === '/log') { appendFileSync(join(out, 'log.jsonl'), JSON.stringify({ at: new Date().toISOString().slice(11, 19), ...JSON.parse(body) }) + '\n'); return send('ok'); }
  if (u.pathname === '/shot') { const d = join(out, clean('tag'), clean('mode')); mkdirSync(d, { recursive: true }); writeFileSync(join(d, `${clean('i').padStart(2, '0')}-${clean('name')}.jpg`), body); return send('ok'); }
  if (u.pathname === '/next') {
    const t = (tries[q.get('tag')] ??= {});
    const levels = q.get('levels') ? q.get('levels').split(',').map(Number) : ids.map((_, k) => k + 1);
    for (const mode of (q.get('modes') || 'plain').split(',')) for (const i of levels) { const k = mode + i; if (!t[k]) { t[k] = 1; return send(JSON.stringify({ i, id: ids[i - 1], mode }), 'application/json'); } }
    return send('{}', 'application/json');
  }
  if (u.pathname === '/run') return send(readFileSync(join(here, 'run.html')), 'text/html');
  if (u.pathname === '/shim.js') return send(readFileSync(join(here, 'shim.js')), 'text/javascript');
  if (/^\/game(-basic)?\//.test(u.pathname)) {
    const [, one, rest] = u.pathname.split(/^\/(game|game-basic)\//), root = one === 'game' ? dist : dist + '-basic', f = join(root, decodeURIComponent(rest));
    try { if (!f.startsWith(root) || f.endsWith('sw.js') || !statSync(f).isFile()) throw 0; let b = readFileSync(f); if (f.endsWith('index.html')) b = b.toString().replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" /><script src="/shim.js"></script>'); return send(b, TYPES[extname(f)] || 'application/octet-stream'); } catch {}
  }
  res.writeHead(404); res.end();
}).listen(8765, '127.0.0.1');
