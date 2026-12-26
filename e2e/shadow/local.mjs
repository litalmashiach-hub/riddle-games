// TEST ONLY. node local.mjs <chromium|webkit> <query>: the same run in a browser on Linux.
import { createRequire } from 'node:module'; const pw = createRequire(import.meta.url)('@playwright/test');
const [name, query] = process.argv.slice(2); const b = await pw[name].launch(); const p = await b.newPage({ viewport: { width: 1200, height: 800 } });
p.on('crash', () => console.log('crash')); await p.goto('http://127.0.0.1:8765/run?' + query);
await p.waitForFunction(() => document.getElementById('o').textContent.includes('"done"'), null, { timeout: 3000000, polling: 1000 }); await b.close();
