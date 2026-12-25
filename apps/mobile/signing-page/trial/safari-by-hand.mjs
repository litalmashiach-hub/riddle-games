// Safari's WebDriver doesn't open files from disk, so this walks through the page in an ordinary Safari, opened as a
// person opens a file, with key presses and with presses through the Mac's accessibility interface. Apple's files are MADE UP.
//   node safari-by-hand.mjs <out folder>
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { madeUpApple } from '../made-up-apple.mjs';

const out = process.argv[2];
const downloads = join(homedir(), 'Downloads');
mkdirSync(out, { recursive: true });
mkdirSync(downloads, { recursive: true });
const sleep = ms => new Promise(done => setTimeout(done, ms));
const notes = [];
const note = text => { console.log(text); notes.push(text); };
const osa = (...args) => execFileSync('osascript', args, { encoding: 'utf8', timeout: 60000 }).trim();
const ax = (...args) => osa('-l', 'JavaScript', fileURLToPath(new URL('ax.js', import.meta.url)), 'Safari', ...args);
const type = keys => osa('-e', `tell application "System Events" to ${keys}`);
const seen = () => ax('list');
let count = 0;
const picture = label => { try { execFileSync('screencapture', ['-x', join(out, `${++count}-${label}.png`)]); } catch { /* no picture */ } };
const arrived = async (pattern, before) => {
  for (let i = 0; i < 15; i++) {
    const found = readdirSync(downloads).find(file => pattern.test(file) && !before.includes(file));
    if (found) { await sleep(500); return found; }
    // Safari may ask once whether this page may save files.
    if (i === 3 && /AXButton\ton\tAllow/.test(seen())) { note('      Safari asks whether to allow downloads: pressed Allow'); ax('press', '^Allow'); }
    await sleep(1000);
  }
  throw new Error('nothing like ' + pattern + ' arrived in Downloads');
};
const until = async pattern => {
  let now = '';
  for (let i = 0; i < 6; i++) {
    now = seen();
    const line = now.split('\n').find(each => pattern.test(each));
    if (line) return line.split('\t')[2];
    await sleep(1000);
  }
  throw new Error('not shown: ' + pattern);
};
let going = true;
const step = async (title, work) => {
  if (!going) return;
  try { const said = await work(); note(`OK    ${title}${said ? ': ' + said : ''}`); }
  catch (error) {
    note(`FAIL  ${title}: ${String(error.message || error).split('\n').slice(0, 3).join(' | ')}`);
    try { const now = seen(); console.log(now); note('      on the screen: ' + now.split('\n').filter(line => /Button|CheckBox|StaticText/.test(line)).slice(0, 40).join(' / ').replace(/\t/g, ' ').slice(0, 1500)); } catch (e) { note('      the screen could not be read: ' + e.message.split('\n').slice(0, 2).join(' ')); }
    picture('fail');
    process.exitCode = 1;
    going = false;
  }
};

const apple = madeUpApple(join(out, 'apple'));
const file = join(downloads, 'make-signing-files-by-hand.html');
copyFileSync(fileURLToPath(new URL('../make-signing-files.html', import.meta.url)), file);
// The file panel: press the button, go to the folder by its path, and choose.
const choose = async (which, name) => {
  ax('press', 'Choose File|no file selected|\\.(cer|mobileprovision)', String(which));
  await sleep(2000);
  type('keystroke "g" using {command down, shift down}');
  await sleep(1500);
  type(`keystroke "${apple.path(name)}"`);
  await sleep(1500);
  type('key code 36');
  await sleep(1500);
  type('key code 36');
  await sleep(2000);
};

note('Safari ' + execFileSync('defaults', ['read', '/Applications/Safari.app/Contents/Info', 'CFBundleShortVersionString'], { encoding: 'utf8' }).trim() + ', opened as a person opens a file, not driven');
await step('the page opens from disk, and step 1 is open', async () => {
  execFileSync('open', ['-a', 'Safari', file]);
  await sleep(8000);
  picture('start');
  await until(/Make my request/);
  const now = seen();
  if (/This browser can't make the key/.test(now)) return note('      the page says: ' + now.split('\n').find(line => /can't make the key/.test(line)).split('\t')[2]);
  if (!/AXButton\ton\tMake my request/.test(now)) throw new Error('the button is closed');
  return 'no warning, so Safari offers the key generator to a file from disk';
});
let csr;
await step('1. Make my request', async () => {
  const before = readdirSync(downloads);
  ax('press', '^Make my request');
  csr = await arrived(/^distribution-[0-9a-f]{4}\.csr$/, before);
  copyFileSync(join(downloads, csr), apple.path('from-page.csr'));
  apple.run('req', '-in', 'from-page.csr', '-noout', '-verify');
  await until(/key is now in this tab/);
  return csr + ' is in Downloads, and openssl verifies it';
});
await step('closing the tab now brings up Safari\'s question', async () => {
  type('keystroke "w" using command down');
  await sleep(2500);
  picture('close-question');
  const asked = seen().split('\n').filter(line => /leave|stay|sure|changes/i.test(line) && !/Do steps 1 to 4/.test(line)).map(line => line.split('\t')[2]);
  type('key code 53');
  await sleep(1500);
  await until(/key is now in this tab/);
  if (!asked.length) throw new Error('the page is still there, but no question was seen');
  return asked.join(' / ') + '. After Escape the page is still there';
});
if (going) {
  apple.certificate('from-page.csr', 'development.cer', 'Apple Development');
  apple.certificate('from-page.csr', 'distribution.cer');
  apple.profile('distribution.cer', 'store.mobileprovision');
}
await step('2. a wrong certificate is refused', async () => { await choose(0, 'development.cer'); return until(/another kind/); });
await step('2. the right certificate is taken', async () => { await choose(0, 'distribution.cer'); return until(/right certificate/); });
await step('3. the profile is taken', async () => { await choose(1, 'store.mobileprovision'); picture('files-right'); return until(/belong together/); });
let copy;
await step('4. Save my secret copy', async () => {
  const before = readdirSync(downloads);
  ax('press', '^Save my secret copy');
  const got = await arrived(/^SECRET-signing-copy.*\.txt$/, before);
  copy = readFileSync(join(downloads, got), 'utf8');
  mkdirSync(join(out, 'made-up'), { recursive: true });
  writeFileSync(join(out, 'made-up', 'made-up-safari.txt'), 'MADE UP, FOR A TEST. ' + copy);
  copyFileSync(apple.path('issuer.pem'), join(out, 'made-up', 'made-up-safari-issuer.pem'));
  return got + ' is in Downloads';
});
await step('5. the ten Copy buttons put the right text on the Mac\'s clipboard', async () => {
  const lines = copy.split('\n');
  const names = ['APPLE_DISTRIBUTION_CERTIFICATE', 'APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD', 'APPSTORE_PROVISIONING_PROFILE', 'APPLE_TEAM_ID', 'APP_BUNDLE_ID'];
  let right = 0;
  for (const [i, name] of names.entries()) {
    for (const [kind, want] of [['name', name], ['value', lines[lines.indexOf(name) + 1]]]) {
      ax('press', `Copy the ${kind}`, String(i));
      await sleep(700);
      if (execFileSync('pbpaste', { encoding: 'utf8' }) !== want) throw new Error(`${right} right, then the clipboard is wrong for the ${kind} of ${name}`);
      right++;
    }
  }
  picture('all-copied');
  return right + ' of 10';
});
await step('once the box is ticked, the tab closes without a question', async () => {
  ax('press', 'I opened the file');
  await sleep(500);
  type('keystroke "w" using command down');
  await sleep(2500);
  if (/Make the signing files|key is now in this tab/.test(seen())) throw new Error('the tab is still open');
});
writeFileSync(join(out, 'result.txt'), notes.join('\n') + '\n');
for (let i = 0; i < notes.length; i += 6) {
  console.log(`::notice title=Safari by hand ${i / 6 + 1}::${notes.slice(i, i + 6).join('\n').replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
}
