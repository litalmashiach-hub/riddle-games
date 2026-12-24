// TEST ONLY. Looks inside a built app: does the blank-screen fix (steadyScheduler.ts, #387) stand before React's scheduler?
//   node fix-first.mjs <the app's public folder> [expected sha256 of the entry script]
// It stops with 1 unless one script alone names setImmediate, it is the page's first game script and imports no other
// script before itself, and in it the fix's assignment stands before the scheduler's one look for setImmediate.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
const sha = (b) => createHash('sha256').update(b).digest('hex');
const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath ?? f.path, f.name)).sort();
const named = files.filter((f) => /\.m?js$/.test(f) && readFileSync(f, 'utf8').includes('setImmediate')).map((f) => f.slice(dir.length).replace(/^\//, '')).filter((f) => f !== 'app-test-hooks.js');
const html = readFileSync(join(dir, 'index.html'), 'utf8');
const entry = [...html.matchAll(/<script[^>]*type="module"[^>]*src="\.?\/?([^"]+)"/g)].map((m) => m[1]);
const js = readFileSync(join(dir, entry[0]), 'utf8');
const sets = [...js.matchAll(/\.setImmediate=/g)].map((m) => m.index);
const reads = [...js.matchAll(/typeof setImmediate/g)].map((m) => m.index);
const staticImports = js.match(/(^|[;}\n])import\s*(["'{*]|[\w$]+\s*(,|from))/g) ?? [];
const all = sha(files.map((f) => `${f.slice(dir.length)} ${sha(readFileSync(f))}`).join('\n'));
const right = entry.length === 1 && named.length === 1 && named[0] === entry[0] && sets.length === 1 && reads.length === 1 && sets[0] < reads[0] && staticImports.length === 0;
console.log(JSON.stringify({ fixBeforeReact: right, entry, named, setsAt: sets, reactLooksAt: reads, staticImports: staticImports.length, entrySha: sha(js), files: files.length, allSha: all }, null, 1));
if (sets.length) console.log(`the fix:  ${js.slice(sets[0] - 90, sets[0] + 40)}`);
if (reads.length) console.log(`React:    ${js.slice(reads[0] - 60, reads[0] + 45)}`);
process.exit(right && (!process.argv[3] || process.argv[3] === sha(js)) ? 0 : 1);
