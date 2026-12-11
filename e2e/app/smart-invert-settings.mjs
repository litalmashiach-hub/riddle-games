// TEST ONLY (branch test/smart-invert-JBSTL). Turns Smart Invert on in the simulator's Settings app by touches:
// Settings > Accessibility > Display & Text Size > Smart Invert, found through the Settings search field first,
// else by the list. Writes what it did, the page's element tree and a screenshot into the out folder.
//   node smart-invert-settings.mjs <udid> <out dir>
import { remote } from 'webdriverio';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const [udid, out] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const said = [];
const d = await remote({
  hostname: '127.0.0.1', port: 4723, logLevel: 'warn', connectionRetryTimeout: 1_800_000,
  capabilities: {
    platformName: 'iOS', 'appium:automationName': 'XCUITest', 'appium:udid': udid, 'appium:bundleId': 'com.apple.Preferences',
    'appium:noReset': true, 'appium:newCommandTimeout': 1800, 'appium:wdaLaunchTimeout': 1_800_000,
    'appium:wdaConnectionTimeout': 1_800_000, 'appium:waitForIdleTimeout': 0,
  },
});
const shot = (name) => { try { execFileSync('xcrun', ['simctl', 'io', udid, 'screenshot', join(out, 'shots', `${name}.png`)]); } catch {} };
const find = async (pred, tries = 8) => {
  for (let i = 0; i < tries; i++) {
    const el = await d.$(`-ios predicate string:${pred}`);
    if (await el.isExisting().catch(() => false)) return el;
    await d.execute('mobile: swipe', { direction: 'up' }).catch(() => undefined);
    await sleep(800);
  }
  return null;
};
const named = (n) => `(label == "${n}" OR name == "${n}") AND visible == 1`;
try {
  await d.execute('mobile: terminateApp', { bundleId: 'com.apple.Preferences' }).catch(() => undefined);
  await d.execute('mobile: launchApp', { bundleId: 'com.apple.Preferences' });
  await sleep(4000);
  let sw = null;
  // 1. The search field.
  const search = await d.$('-ios predicate string:type == "XCUIElementTypeSearchField"');
  if (await search.isExisting().catch(() => false)) {
    await search.click();
    await search.setValue('Smart Invert');
    await sleep(3000);
    const hit = await find(`(label BEGINSWITH "Smart Invert" OR name BEGINSWITH "Smart Invert") AND type != "XCUIElementTypeSearchField" AND visible == 1`, 2);
    said.push(`search: ${hit ? 'hit' : 'no hit'}`);
    if (hit) { await hit.click(); await sleep(3000); }
    sw = await find(`type == "XCUIElementTypeSwitch" AND (label CONTAINS "Smart Invert" OR name CONTAINS "Smart Invert")`, 3);
  }
  // 2. The list: Accessibility > Display & Text Size.
  if (!sw) {
    await d.execute('mobile: terminateApp', { bundleId: 'com.apple.Preferences' }).catch(() => undefined);
    await d.execute('mobile: launchApp', { bundleId: 'com.apple.Preferences' });
    await sleep(4000);
    const ax = await find(named('Accessibility'));
    said.push(`list Accessibility: ${ax ? 'found' : 'not found'}`);
    if (ax) {
      await ax.click(); await sleep(2500);
      const disp = await find(named('Display & Text Size'));
      said.push(`Display & Text Size: ${disp ? 'found' : 'not found'}`);
      if (disp) { await disp.click(); await sleep(2500); }
      sw = await find(`type == "XCUIElementTypeSwitch" AND (label CONTAINS "Smart Invert" OR name CONTAINS "Smart Invert")`);
    }
  }
  if (sw) {
    const before = await sw.getAttribute('value');
    if (String(before) !== '1') { await sw.click(); await sleep(3000); }
    said.push(`switch: ${before} -> ${await sw.getAttribute('value')}`);
  } else said.push('switch not found');
  writeFileSync(join(out, 'settings-source.xml'), String(await d.getPageSource().catch(() => '')).slice(0, 400_000));
  shot('on-settings-smart-invert-page');
  await d.execute('mobile: terminateApp', { bundleId: 'com.apple.Preferences' }).catch(() => undefined);
} catch (e) {
  said.push(`error: ${String(e).slice(0, 400)}`);
} finally {
  writeFileSync(join(out, 'settings-touches.txt'), said.join('\n') + '\n');
  console.log(said.join('\n'));
  await d.deleteSession().catch(() => undefined);
}
