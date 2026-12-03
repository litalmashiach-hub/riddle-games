/**
 * TEST ONLY (branch test/level-start-loss-run). After `VITE_APP_TEST_HOOKS=1 pnpm build:app`, puts this test's
 * scripts into the app's content (apps/web/dist-app), ahead of the game's own code: a config file that run.sh
 * rewrites before each run, every level's winning moves (from the game's own solver), and the director.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../levels';

const here = dirname(fileURLToPath(import.meta.url));
const dist = process.argv[2] ?? join(here, '..', '..', 'apps', 'web', 'dist-app');
const director = readFileSync(join(here, 'director.js'), 'utf8');
const moves = { order: LEVELS.map((l) => ({ number: l.number, id: l.id })), moves: Object.fromEntries(LEVELS.map((l) => [l.id, l.moves])) };
writeFileSync(join(dist, 'levelstart-config.js'), `window.__levelstartConfig = ${JSON.stringify({ name: 'unset', levels: [] })};\n`);
writeFileSync(join(dist, 'levelstart.js'), `/* TEST ONLY: e2e/levelstart */\nwindow.__levelstartMoves = ${JSON.stringify(moves)};\n${director}\n`);
const indexFile = join(dist, 'index.html');
let html = readFileSync(indexFile, 'utf8');
if (!html.includes('levelstart.js')) {
  html = html.replace(/<head>/i, '<head>\n    <script src="./levelstart-config.js"></script>\n    <script src="./levelstart.js"></script>');
  writeFileSync(indexFile, html);
}
console.log(`level-start test scripts put into ${indexFile}: ${LEVELS.length} levels`);
