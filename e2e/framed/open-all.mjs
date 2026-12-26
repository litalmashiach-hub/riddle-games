// TEST ONLY. node open-all.mjs <repo> <dist> <out>: the built website less its Home Screen and offline parts, with one small script
// ahead of the game that gives a star to each of levels 1 to 34 that has none, so that all 35 levels are open. No other file is changed.
import { cpSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const [repo, src, out] = process.argv.slice(2);
const ids = readdirSync(join(repo, 'levels')).sort().map((d) => readFileSync(join(repo, 'levels', d, 'src/index.ts'), 'utf8').match(/\bid:\s*'([\w-]+)'/)[1]);
if (ids.length !== 35) throw new Error(`${ids.length} levels`);
cpSync(src, out, { recursive: true, filter: (f) => !['sw.js', 'splash', 'icons', 'manifest.webmanifest'].some((x) => f === join(src, x)) });
const drop = /rel="(manifest|apple-touch-icon|apple-touch-startup-image)"|name="(mobile-web-app-capable|apple-mobile-web-app-[a-z-]+)"|home-screen app/;
const stars = `<script>try{const k='riddle-games:progress:v1',ids=${JSON.stringify(ids.slice(0, 34))};let s;try{s=JSON.parse(localStorage.getItem(k))}catch{}if(!s||typeof s!=='object'||Array.isArray(s))s={};const old=s.stars&&typeof s.stars==='object'&&!Array.isArray(s.stars)?s.stars:{};const st={...old};for(const id of ids)if(!(st[id]>0))st[id]=1;if(ids.some((id)=>!(old[id]>0)))localStorage.setItem(k,JSON.stringify({...s,stars:st}))}catch{}</script>`;
const f = join(out, 'index.html');
const h = readFileSync(f, 'utf8').split('\n').filter((l) => !drop.test(l)).join('\n');
if (h.split('<title>').length !== 2) throw new Error('title');
writeFileSync(f, h.replace('<title>', `${stars}\n    <title>`));
