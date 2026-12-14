// TEST ONLY. Runs one step of driver.js inside the app's web view, through ios_webkit_debug_proxy (port 9222),
// and prints its result as JSON. Usage: node inspect.mjs <step> [timeoutSeconds]
// step "load" puts the driver into the page; any other step calls window.__qa[step]() and waits for it.
import { readFileSync } from 'node:fs';
const [step, secs = '240'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const deadline = Date.now() + Number(secs) * 1000;

async function pageUrl() {
  for (;;) {
    try {
      const list = await (await fetch('http://127.0.0.1:9222/json')).json();
      const p = list.find((x) => String(x.url).startsWith('capacitor://')) || list[0];
      if (p && p.webSocketDebuggerUrl) return p.webSocketDebuggerUrl;
    } catch {}
    if (Date.now() > deadline) throw new Error('no inspectable page on port 9222');
    await sleep(1000);
  }
}

const ws = new WebSocket(await pageUrl());
let targetId = null, nextId = 1;
const waiting = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
  if (m.method === 'Target.targetCreated' && m.params?.targetInfo?.type !== 'worker') targetId = m.params.targetInfo.targetId;
  const inner = m.method === 'Target.dispatchMessageFromTarget' ? JSON.parse(m.params.message) : m;
  if (inner.id && waiting.has(inner.id)) { waiting.get(inner.id)(inner); waiting.delete(inner.id); }
};
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('websocket error')); });
await sleep(1500);
// The page target can be announced a moment after the socket opens; until then WebKit answers
// "'Runtime' domain was not found". Retry such answers for up to 15 s.
async function evaluate(expression) {
  for (let i = 0; ; i++) {
    try { return await evaluateOnce(expression); }
    catch (e) { if (i >= 15 || !/domain was not found/.test(String(e))) throw e; await sleep(1000); }
  }
}
function evaluateOnce(expression) {
  const id = nextId++;
  const msg = { id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } };
  ws.send(JSON.stringify(targetId ? { id: nextId++, method: 'Target.sendMessageToTarget', params: { targetId, message: JSON.stringify(msg) } } : msg));
  return new Promise((res, rej) => {
    waiting.set(id, res);
    setTimeout(() => rej(new Error('no answer to evaluate')), 20000);
  }).then((r) => {
    if (r.error) throw new Error(JSON.stringify(r.error));
    if (r.result?.wasThrown) throw new Error(JSON.stringify(r.result.result));
    return r.result?.result?.value;
  });
}

let out;
if (step === 'load') {
  out = await evaluate(readFileSync(new URL('./driver.js', import.meta.url), 'utf8'));
} else {
  await evaluate(`window.__qaR = null; Promise.resolve().then(() => window.__qa[${JSON.stringify(step)}]()).then((v) => { window.__qaR = JSON.stringify({ ok: v }); }, (e) => { window.__qaR = JSON.stringify({ err: String((e && e.stack) || e) }); }); 'started'`);
  for (;;) {
    const r = await evaluate('window.__qaR');
    if (r) { out = JSON.parse(r); break; }
    if (Date.now() > deadline) throw new Error('step ' + step + ' did not finish');
    await sleep(1000);
  }
}
console.log(JSON.stringify(out, null, 1));
ws.close();
process.exit(out && out.err ? 2 : 0);
