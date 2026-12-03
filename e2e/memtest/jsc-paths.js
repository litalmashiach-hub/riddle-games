// TEST ONLY (branch test/safari-screen-holder), never for merging. Reads a JavaScriptCore heap snapshot (Web
// Inspector's Heap.snapshot, version 2) and says what holds the page's element wrappers: counts by class, and the
// shortest paths from the GC roots to them through script objects, grouped by the root they hang from.
//   node jsc-paths.js <jsc-heap.json> [groups=12]
// Edges from the root straight to a DOM wrapper are left out of the search: WebKit keeps such wrappers alive
// through their tree (opaque roots), which says nothing of who holds the tree. What is left is held by script.
import fs from 'node:fs';
const snap = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const groups = Number(process.argv[3] || 12);
const per = snap.type === 'GCDebugging' ? 7 : 4;
const names = snap.nodeClassNames, edgeTypes = snap.edgeTypes, edgeNames = snap.edgeNames;
const N = snap.nodes.length / per;
const idx = new Map(), cls = new Array(N), ids = new Array(N);
for (let i = 0; i < N; i++) { ids[i] = snap.nodes[i * per]; idx.set(ids[i], i); cls[i] = names[snap.nodes[i * per + 2]]; }
const out = Array.from({ length: N }, () => []);
const E = snap.edges.length / 4;
for (let e = 0; e < E; e++) {
  const f = idx.get(snap.edges[e * 4]), t = idx.get(snap.edges[e * 4 + 1]);
  if (f === undefined || t === undefined) continue;
  const ty = edgeTypes[snap.edges[e * 4 + 2]], x = snap.edges[e * 4 + 3];
  const label = ty === 'Property' || ty === 'Variable' ? edgeNames[x] : ty === 'Index' ? `[${x}]` : '(internal)';
  out[f].push([t, label]);
}
const isDom = (c) => /(Element|^Text|^Comment|^Document|DocumentFragment|^ShadowRoot)$/.test(c || '');
const isEl = (c) => new RegExp(process.env.ELEMENT_RE || 'Element$').test(c || '');
const count = new Map();
for (let i = 0; i < N; i++) if (isDom(cls[i])) count.set(cls[i], (count.get(cls[i]) || 0) + 1);
console.log(`nodes ${N}, edges ${E}, type ${snap.type}`);
console.log('DOM wrappers by class (top 20):');
for (const [c, n] of [...count].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${n}\t${c}`);

const root = idx.get(0) ?? 0;
const parent = new Int32Array(N).fill(-1), via = new Array(N), top = new Int32Array(N).fill(-1);
const seen = new Uint8Array(N); seen[root] = 1;
let q = [];
let rootDom = 0;
for (const [t, l] of out[root]) { if (isDom(cls[t])) { rootDom++; continue; } if (!seen[t]) { seen[t] = 1; parent[t] = root; via[t] = l; top[t] = t; q.push(t); } }
while (q.length) {
  const nq = [];
  for (const i of q) for (const [t, l] of out[i]) if (!seen[t]) { seen[t] = 1; parent[t] = i; via[t] = l; top[t] = top[i]; nq.push(t); }
  q = nq;
}
let held = 0, onlyTree = 0;
const byTop = new Map();
for (let i = 0; i < N; i++) {
  if (!isEl(cls[i])) continue;
  if (!seen[i]) { onlyTree++; continue; }
  held++;
  const k = top[i];
  if (!byTop.has(k)) byTop.set(k, []);
  byTop.get(k).push(i);
}
console.log(`\nroot edges straight to DOM wrappers: ${rootDom}; element wrappers held only that way: ${onlyTree}; held through script objects: ${held}`);
const pathOf = (i) => { const p = []; for (let j = i; j !== root && j >= 0 && p.length < 60; j = parent[j]) p.push(`--${via[j]}--> ${cls[j]}#${ids[j]}`); return p.reverse(); };
const propsOf = (i, n = 25) => out[i].filter(([, l]) => l !== '(internal)' && !/^\[/.test(l)).slice(0, n).map(([, l]) => l).join(', ');
// The root children that hold the most element wrappers, in short.
for (const [k, els] of [...byTop].sort((a, b) => b[1].length - a[1].length).slice(0, 8)) {
  console.log(`  ${els.length}\t from root child ${cls[k]}#${ids[k]} (properties: ${propsOf(k, 12)})`);
}
// Grouped by the last hops before the element: what holds the element wrappers, nearest first.
const norm = (s) => s.replace(/#\d+/, '').replace(/\[\d+\]/, '[n]');
const shapes = new Map();
for (const ls of byTop.values()) for (const i of ls) {
  const p = pathOf(i);
  const key = p.slice(Math.max(0, p.length - 5)).map(norm).join(' ');
  if (!shapes.has(key)) shapes.set(key, { n: 0, p, kinds: new Map() });
  const v = shapes.get(key); v.n++; v.kinds.set(cls[i], (v.kinds.get(cls[i]) || 0) + 1);
}
for (const [, v] of [...shapes].sort((a, b) => b[1].n - a[1].n).slice(0, groups)) {
  console.log(`\n=== ${v.n} element wrappers held this way (${[...v.kinds].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, n]) => `${n} ${c}`).join(', ')}); one whole path:`);
  console.log(v.p.map((s) => '     ' + s).join('\n'));
}
