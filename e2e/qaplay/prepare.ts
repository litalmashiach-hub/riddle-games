/**
 * TEST ONLY (branch test/qa-whole-branch-*), never for merging. After `VITE_APP_TEST_HOOKS=1 pnpm build:app`, puts
 * the QA director into the app's content (apps/web/dist-app), ahead of the game's own code: a config file that
 * run.sh rewrites inside the installed app before each launch, and every level's winning moves (from the game's
 * own solver, e2e/levels.ts) with the director (director.js).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../levels';

const here = dirname(fileURLToPath(import.meta.url));
const dist = process.argv[2] ?? join(here, '..', '..', 'apps', 'web', 'dist-app');
const director = readFileSync(join(here, 'director.js'), 'utf8');
const moves = { order: LEVELS.map((l) => ({ number: l.number, id: l.id })), moves: Object.fromEntries(LEVELS.map((l) => [l.id, l.moves])) };
writeFileSync(join(dist, 'qaplay-config.js'), `window.__qaConfig = ${JSON.stringify({ name: 'unset', mode: 'idle' })};\n`);
writeFileSync(join(dist, 'qaplay.js'), `/* TEST ONLY: e2e/qaplay */\nwindow.__qaMoves = ${JSON.stringify(moves)};\n${director}\n`);
const indexFile = join(dist, 'index.html');
let html = readFileSync(indexFile, 'utf8');
if (!html.includes('qaplay.js')) {
  html = html.replace(/<head>/i, '<head>\n    <script src="./qaplay-config.js"></script>\n    <script src="./qaplay.js"></script>');
  writeFileSync(indexFile, html);
}
console.log(`QA scripts put into ${indexFile}: ${LEVELS.length} levels (${LEVELS.map((l) => l.number).join(',')}), ${Object.values(moves.moves).reduce((n, m) => n + m.length, 0)} moves`);
