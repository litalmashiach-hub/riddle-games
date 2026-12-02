/**
 * TEST ONLY (branch test/memory-no-inspector). The one difference of the "inspector attached" run: an Appium session
 * launches the app, attaches WebKit's Web Inspector to its page (a "web view context"), tells the director to
 * start, and then reads the page twice a second, as the earlier memory harness did between its touches. It makes no
 * move and touches nothing. On SIGTERM it ends the session without stopping the app, so the script can watch what
 * memory does once the inspector is gone.
 *   attach.ts <out dir> <caps json>
 */
import { appendFileSync } from 'node:fs';

const [out, capsText] = process.argv.slice(2);
const caps = JSON.parse(capsText);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => { const line = `${Math.round(Date.now() / 1000)} ${new Date().toISOString().slice(11, 19)} [attach] ${s}`; console.log(line); appendFileSync(`${out}/attach-log.txt`, line + '\n'); };
const READ = 'try { return JSON.stringify(window.__memtest ? window.__memtest.status() : null); } catch (e) { return "error " + e; }';

let driver: any;
let stop = false;
process.on('SIGTERM', () => { stop = true; });

async function toWebview(timeout: number) {
  const end = Date.now() + timeout;
  for (;;) {
    const contexts: any[] = await driver.getContexts().catch((x: unknown) => { log(`getContexts: ${String(x).slice(0, 200)}`); return []; });
    const names = contexts.map((c) => (typeof c === 'string' ? c : c.id));
    for (const web of names.filter((n: string) => n.startsWith('WEBVIEW')).reverse()) {
      try {
        await driver.switchContext(web);
        const r = await driver.execute(READ);
        if (typeof r === 'string' && r.startsWith('{')) { log(`page found in ${web}: ${r.slice(0, 200)}`); return true; }
        log(`${web}: not the game page yet (${String(r).slice(0, 120)})`);
      } catch (e) { log(`${web} not ready: ${String(e).slice(0, 200)}`); }
    }
    if (stop || Date.now() > end) { log(`no web view; contexts: ${names.join(', ')}`); return false; }
    await sleep(2000);
  }
}

const { remote } = await import('webdriverio');
log('starting the Appium session (it launches the app)');
driver = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: 30 * 60_000, connectionRetryCount: 1, capabilities: caps });
await driver.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0 }).catch((e: unknown) => log(`settings: ${e}`));
log('session up; looking for the web view');
let attached = await toWebview(13 * 60_000);
if (attached) {
  await driver.execute('window.__memtestGo = true; return true;');
  log('INSPECTOR ATTACHED; director told to go');
}
let reads = 0, failed = 0, ms = 0, last = Date.now(), lastStatus = '';
while (!stop && attached) {
  const t0 = Date.now();
  try {
    lastStatus = String(await driver.execute(READ));
    reads++;
    ms += Date.now() - t0;
  } catch (e) {
    failed++;
    log(`read failed: ${String(e).slice(0, 200)}; finding the web view again`);
    attached = await toWebview(10 * 60_000);
    if (attached) await driver.execute('window.__memtestGo = true; return true;').catch(() => undefined);
  }
  if (Date.now() - last > 60_000) { log(`reads so far ${reads} (failed ${failed}), ${reads ? Math.round(ms / reads) : 0} ms each; page says ${lastStatus.slice(0, 160)}`); last = Date.now(); }
  await sleep(Math.max(0, 500 - (Date.now() - t0)));
}
log(`ending the session after ${reads} reads (failed ${failed}); the app is left running`);
await driver.deleteSession({ shutdownDriver: false }).catch((e: unknown) => log(`deleteSession: ${String(e).slice(0, 200)}`));
log('INSPECTOR DETACHED (session ended)');
process.exit(0);
