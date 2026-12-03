/**
 * TEST ONLY (branch test/memory-no-inspector). After `VITE_APP_TEST_HOOKS=1 pnpm build:app`, puts the memory
 * test's scripts into the app's content (apps/web/dist-app), ahead of the game's own code: a config file that
 * run.sh rewrites before each run, every level's winning moves (from the game's own solver), the WebGL ledger
 * (e2e/memory/gl-ledger.js, used unless the config says ledger: false) and the director (director.js).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../levels';

const here = dirname(fileURLToPath(import.meta.url));
const dist = process.argv[2] ?? join(here, '..', '..', 'apps', 'web', 'dist-app');
const ledger = readFileSync(join(here, '..', 'memory', 'gl-ledger.js'), 'utf8');
const director = readFileSync(join(here, 'director.js'), 'utf8');
const probe = readFileSync(join(here, 'probe.js'), 'utf8');
const moves = { order: LEVELS.map((l) => ({ number: l.number, id: l.id })), moves: Object.fromEntries(LEVELS.map((l) => [l.id, l.moves])) };
writeFileSync(join(dist, 'memtest-config.js'), `window.__memtestConfig = ${JSON.stringify({ name: 'unset', levels: [] })};\n`);
writeFileSync(
  join(dist, 'memtest.js'),
  `/* TEST ONLY: e2e/memtest */\n${probe}\nwindow.__memtestMoves = ${JSON.stringify(moves)};\nif (!window.__memtestConfig || window.__memtestConfig.ledger !== false) {\n${ledger}\n}\n${director}\n`,
);
const indexFile = join(dist, 'index.html');
let html = readFileSync(indexFile, 'utf8');
if (!html.includes('memtest.js')) {
  html = html.replace(/<head>/i, '<head>\n    <script src="./memtest-config.js"></script>\n    <script src="./memtest.js"></script>');
  writeFileSync(indexFile, html);
}
console.log(`memory test scripts put into ${indexFile}: ${LEVELS.length} levels, ${Object.values(moves.moves).reduce((n, m) => n + m.length, 0)} moves`);
