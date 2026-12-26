// TEST ONLY (task FJMjf). After prepare-app-build.ts: puts lost-tap-hooks.js into the app's page as its second script.
//   node e2e/app/lost-tap-prepare.mjs <as-it-is|mended> [dist folder]
// It stops with 1 unless the built game really is what the name says: only the mended game's message lets touches through at first.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const [build, dist = join(here, '..', '..', 'apps', 'web', 'dist-app')] = process.argv.slice(2);
if (!['as-it-is', 'mended'].includes(build)) throw new Error('say which build: as-it-is or mended');
const guard = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js')).some((f) => { const s = readFileSync(join(dist, 'assets', f), 'utf8'); const i = s.indexOf('scene-message-title'); return i >= 0 && /style:\{pointerEvents:\w+\?void 0:[`"']none[`"']\}/.test(s.slice(Math.max(0, i - 600), i)); });
if (guard !== (build === 'mended')) throw new Error(`asked for "${build}", but the built game ${guard ? 'has' : 'lacks'} the mend`);
writeFileSync(join(dist, 'lost-tap-hooks.js'), `window.__ltBuild = ${JSON.stringify(build)};\n${readFileSync(join(here, 'lost-tap-hooks.js'), 'utf8')}`);
const index = join(dist, 'index.html');
let html = readFileSync(index, 'utf8');
if (!html.includes('app-test-hooks.js')) throw new Error('prepare-app-build.ts must run first');
if (!html.includes('lost-tap-hooks.js')) html = html.replace(/(<script src="\.\/app-test-hooks\.js"><\/script>)/, '$1\n    <script src="./lost-tap-hooks.js"></script>');
writeFileSync(index, html);
console.log(`the ${build} build: its message ${guard ? 'lets touches through at first' : 'takes touches at once'}; the log is in ${index}`);
