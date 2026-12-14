/**
 * TEST ONLY. After `VITE_APP_TEST_HOOKS=1 pnpm build:app`, puts the run's read-only page hooks into
 * the app's content (apps/web/dist-app) as the first script of index.html, so they run before the
 * game's own code. Then `cap sync ios` copies that content into the iOS project.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { READ_SCENE } from '../taps/harness';
import { PAGE_HOOKS } from './page-hooks';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app');
/**
 * TEST ONLY (YHsV8): every page load notes, at 2, 5, 10, 20 and 40 s after it began, what it shows (the level and its
 * moves, the rules card, the map, the stars and the Music setting) in localStorage under app-test:loads (the last 60
 * notes). A load that the page-kill run's tool never reaches (it restarted the app before it could look) still leaves
 * what it showed. The game reads nothing of this key.
 */
function LOAD_LOG() {
  const note = (after: number) => {
    try {
      const w = window as any;
      const s = w.__riddle?.getState?.();
      const vis = (b: Element) => b.getBoundingClientRect().width > 0;
      let stars: Record<string, number> = {};
      try { stars = JSON.parse(localStorage.getItem('riddle-games:progress:v1') || '{}').stars || {}; } catch { /* none */ }
      let music: unknown = null;
      try { music = JSON.parse(localStorage.getItem('riddle-games:settings:v1') || '{}').music ?? null; } catch { /* none */ }
      const row = {
        origin: Math.round(performance.timeOrigin), after, at: Date.now(), hash: location.hash,
        level: s && location.hash.startsWith('#/level/') ? (s.level?.id ?? null) : null,
        moves: s && location.hash.startsWith('#/level/') ? (s.moves?.length ?? null) : null,
        status: s?.status?.kind ?? null,
        rulesCard: Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === "Let's go!" && vis(b)),
        map: !!document.querySelector('[aria-label="About and settings"]') && !location.hash.startsWith('#/level/'),
        drawn: !!document.querySelector('#root > *'),
        starLevels: Object.keys(stars).length, stars3: Object.values(stars).filter((n) => n === 3).length, music,
        save: (() => { const t = localStorage.getItem('riddle-games:level:v1'); if (t === null) return null; if (t === '') return 'cleared'; try { const v = JSON.parse(t); return `${v.level}:${v.moves?.length}`; } catch { return 'bad'; } })(),
      };
      const all = JSON.parse(localStorage.getItem('app-test:loads') || '[]');
      all.push(row);
      localStorage.setItem('app-test:loads', JSON.stringify(all.slice(-60)));
    } catch { /* a note is never worth a fault */ }
  };
  for (const s of [2, 5, 10, 20, 40]) setTimeout(() => note(s), s * 1000);
}
const js = `/* TEST ONLY: e2e/app/page-hooks.ts and READ_SCENE of e2e/taps/harness.ts, and the load log (YHsV8) */\nvar __name = function (f) { return f; };\n(${PAGE_HOOKS.toString()})();\n(${READ_SCENE.toString()})();\n(${LOAD_LOG.toString()})();\n`;
writeFileSync(join(dist, 'app-test-hooks.js'), js);
const indexFile = join(dist, 'index.html');
let html = readFileSync(indexFile, 'utf8');
if (!html.includes('app-test-hooks.js')) {
  html = html.replace(/<head>/i, '<head>\n    <script src="./app-test-hooks.js"></script>');
  writeFileSync(indexFile, html);
}
console.log(`page hooks put into ${indexFile} (${js.length} bytes)`);
