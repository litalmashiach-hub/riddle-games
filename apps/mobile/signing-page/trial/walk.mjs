// Walks through make-signing-files.html in a real installed browser, as the owner would, with MADE-UP Apple files.
//   node walk.mjs <chrome|MicrosoftEdge|firefox|safari> <out folder> <page commit>
import { Builder, By, until } from 'selenium-webdriver';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { madeUpApple, APP, TEAM } from '../made-up-apple.mjs';

const [, , name, out, commit] = process.argv;
const win = process.platform === 'win32';
const downloads = join(homedir(), 'Downloads');
const original = fileURLToPath(new URL('../make-signing-files.html', import.meta.url));
mkdirSync(out, { recursive: true });
mkdirSync(downloads, { recursive: true });
const sleep = ms => new Promise(done => setTimeout(done, ms));
const notes = [];
const note = text => { console.log(text); notes.push(text); };
const ps = script => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
const clipboard = () => (win ? ps('Get-Clipboard -Raw') : execFileSync('pbpaste', { encoding: 'utf8' })).trim();
let count = 0;
const desktop = label => {
  const file = join(out, `${String(++count).padStart(2, '0')}-${label}.png`);
  try {
    if (win) ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $s=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $b=New-Object System.Drawing.Bitmap $s.Width,$s.Height; [System.Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size); $b.Save('${file}')`);
    else execFileSync('screencapture', ['-x', file]);
  } catch (error) { note('no desktop picture: ' + error.message.split('\n')[0]); }
};
const key = keys => (win
  ? ps(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys.win}')`)
  : execFileSync('osascript', ['-e', `tell application "System Events" to ${keys.mac}`], { timeout: 20000 }));
const CLOSE = { win: '^w', mac: 'keystroke "w" using command down' }, ESCAPE = { win: '{ESC}', mac: 'key code 53' };
// A new file in Downloads, once it is whole.
const arrived = async (pattern, before, wait = 30) => {
  for (let i = 0; i < wait * 4; i++) {
    const found = readdirSync(downloads).find(file => pattern.test(file) && !before.includes(file));
    if (found && readFileSync(join(downloads, found)).length) { await sleep(500); return found; }
    await sleep(250);
  }
  throw new Error('nothing like ' + pattern + ' arrived in Downloads, only: ' + readdirSync(downloads).join(', '));
};
const step = async (title, work) => {
  try {
    const said = await work();
    note(`OK    ${title}${said ? ': ' + said : ''}`);
    return true;
  } catch (error) {
    note(`FAIL  ${title}: ${String(error.message || error).split('\n').slice(0, 3).join(' | ')}`);
    desktop('fail');
    process.exitCode = 1;
    return false;
  }
};

const driver = await new Builder().forBrowser(name).build();
// The buttons that Windows shows a screen reader right now, among those a closing question has.
const question = () => (win ? ps(`Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$is=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button)
$all=[System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Descendants,$is)
($all | ForEach-Object { $_.Current.Name } | Where-Object { $_ -match '^(Leave|Stay|Cancel)' }) -join ', '`).trim()
  : execFileSync('osascript', ['-e', 'tell application "System Events" to get name of every button of every sheet of every window of (first process whose frontmost is true)'], { encoding: 'utf8', timeout: 20000 }).trim());
const caps = await driver.getCapabilities();
note(`${name} ${caps.getBrowserVersion()} on ${caps.getPlatform() || process.platform}, driven through its own WebDriver`);
const text = async id => (await driver.findElement(By.id(id)).getText()).replace(/\n/g, ' / ');
const press = async css => {
  const element = await driver.findElement(By.css(css));
  await driver.executeScript('arguments[0].scrollIntoView({block:"center"})', element);
  await element.click();
};
const said = async (id, words) => {
  for (let i = 0; i < 120 && !words.test(await text(id)); i++) await sleep(250);
  const answer = await text(id);
  if (!words.test(answer)) throw new Error(`#${id} says "${answer}"`);
  return answer;
};

let file = join(out, 'make-signing-files.html');
copyFileSync(original, file);
await step('GitHub\'s page at the named commit has a download button that saves the file', async () => {
  const before = readdirSync(downloads);
  await driver.get(`https://github.com/litalmashiach-hub/riddle-games/blob/${commit}/apps/mobile/signing-page/make-signing-files.html`);
  const button = () => driver.wait(until.elementLocated(By.css('[data-testid="download-raw-button"]')), 30000);
  await button();
  await sleep(4000);
  const words = await (await button()).getAccessibleName();
  await (await button()).click();
  const got = await arrived(/^make-signing-files.*\.html$/, before);
  const clean = buffer => buffer.toString('utf8').replace(/\r\n/g, '\n');
  if (clean(readFileSync(join(downloads, got))) !== clean(readFileSync(original))) throw new Error('the downloaded file differs');
  file = join(downloads, got);
  return `"${words}" saved ${got}, the same as in the repository`;
});

if (win) await step('this browser is cut off from the network by the firewall', async () => {
  const program = { chrome: 'chrome', MicrosoftEdge: 'msedge', firefox: 'firefox' }[name];
  const path = ps(`(Get-Process ${program} | Where-Object Path | Select-Object -First 1).Path`).trim();
  ps(`New-NetFirewallRule -DisplayName "cut ${program}" -Direction Outbound -Program "${path}" -Action Block | Out-Null`);
  await driver.manage().setTimeouts({ pageLoad: 15000 });
  let blocked = false;
  try {
    await driver.get('https://example.com/?' + Date.now());
    blocked = !/Example Domain/.test(await driver.getTitle());
  } catch { blocked = true; }
  if (!blocked) throw new Error('example.com still opened');
});

const ready = await step('the page opens from disk', async () => {
  await driver.get(pathToFileURL(file).href);
  await sleep(1000);
  const where = await driver.getCurrentUrl();
  if (!where.startsWith('file:')) throw new Error('the browser shows ' + where + ' instead');
  const state = await driver.executeScript('return {url: location.protocol, secure: isSecureContext, subtle: !!(window.crypto && crypto.subtle), clipboard: !!navigator.clipboard, problem: document.getElementById("problem").textContent, step1: !document.getElementById("step1").disabled}');
  desktop('start');
  if (!state.step1) throw new Error('step 1 is closed: ' + JSON.stringify(state));
  return JSON.stringify(state);
});

let csr;
const apple = madeUpApple(join(out, 'apple'));
const made = ready && await step('1. Make my request', async () => {
  const before = readdirSync(downloads);
  await press('#make');
  await said('msg1', /Look in your Downloads/);
  desktop('request');
  csr = await arrived(/^distribution-[0-9a-f]{4}\.csr$/, before);
  copyFileSync(join(downloads, csr), apple.path('from-page.csr'));
  apple.run('req', '-in', 'from-page.csr', '-noout', '-verify');
  return csr + ' is in Downloads, and openssl verifies it';
});

if (made) {
  // A Firefox that is driven answers its own question before closing, so that one is tried by hand below.
  if (name !== 'firefox') await step('closing the tab now brings up the browser\'s question', async () => {
    key(CLOSE);
    await sleep(2500);
    let asked;
    try { asked = question(); } catch (error) { asked = 'its buttons could not be read (' + String(error.message).split('\n').slice(-2).join(' ') + ')'; }
    desktop('close-question');
    key(ESCAPE);
    await sleep(1500);
    if (!/key is now in this tab/.test(await text('msg1'))) throw new Error('the page is gone');
    if (win && !asked) throw new Error('the page is still there, but no question was seen');
    return `it offers: ${asked}. After Escape the page is still there`;
  });
  apple.certificate('from-page.csr', 'development.cer', 'Apple Development');
  apple.certificate('from-page.csr', 'distribution.cer');
  apple.profile('distribution.cer', 'store.mobileprovision');
  const choose = (id, chosen) => driver.findElement(By.id(id)).sendKeys(apple.path(chosen));
  await step('2. a wrong certificate is refused', async () => {
    await choose('cer', 'development.cer');
    return said('msg2', /another kind/);
  });
  await step('2. the right certificate is taken', async () => {
    await choose('cer', 'distribution.cer');
    return said('msg2', /right certificate/);
  });
  await step('3. the profile is taken', async () => {
    await choose('profile', 'store.mobileprovision');
    const words = await said('msg3', /belong together/);
    desktop('files-right');
    return words;
  });
  let copy;
  await step('4. Save my secret copy', async () => {
    const before = readdirSync(downloads);
    await press('#save');
    await said('msg4', /Look in your Downloads/);
    const got = await arrived(/^SECRET-signing-copy.*\.txt$/, before);
    desktop('copy-saved');
    copy = readFileSync(join(downloads, got), 'utf8');
    mkdirSync(join(out, 'made-up'), { recursive: true });
    writeFileSync(join(out, 'made-up', `made-up-${name}.txt`), 'MADE UP, FOR A TEST. ' + copy);
    copyFileSync(apple.path('issuer.pem'), join(out, 'made-up', `made-up-${name}-issuer.pem`));
    return got + ' is in Downloads';
  });
  await step('5. the ten Copy buttons put the right text on the system\'s clipboard', async () => {
    const lines = copy.split('\n');
    let right = 0;
    for (const value of ['APPLE_DISTRIBUTION_CERTIFICATE', 'APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD', 'APPSTORE_PROVISIONING_PROFILE', 'APPLE_TEAM_ID', 'APP_BUNDLE_ID']) {
      for (const [kind, want] of [['name', value], ['value', lines[lines.indexOf(value) + 1]]]) {
        await press(`[data-${kind}="${value}"]`);
        await sleep(300);
        const answer = await text('msg5');
        if (!answer.startsWith('Copied')) throw new Error(`${right} right, then the page says: ${answer}`);
        if (clipboard() !== want) throw new Error(`${right} right, then the clipboard is wrong for the ${kind} of ${value}`);
        right++;
      }
    }
    if (lines[lines.indexOf('APPLE_TEAM_ID') + 1] !== TEAM || lines[lines.indexOf('APP_BUNDLE_ID') + 1] !== APP) throw new Error('wrong team or app');
    desktop('all-copied');
    return right + ' of 10';
  });
  await step('once the box "I opened the file" is ticked, the tab closes without a question', async () => {
    await press('#seen');
    key(CLOSE);
    await sleep(2500);
    let still = true;
    try { still = (await driver.getAllWindowHandles()).length > 0; } catch { still = false; }
    if (still) throw new Error('the tab is still open');
  });
}
try { await driver.quit(); } catch { /* it may be closed already */ }

// Firefox as a person starts it, with nothing driving it but keys on the keyboard.
if (name === 'firefox') await step('Firefox, not driven: closing the tab before the copy is saved brings up the question', async () => {
  const profile = join(out, 'profile');
  mkdirSync(profile, { recursive: true });
  writeFileSync(join(profile, 'user.js'), ['browser.aboutwelcome.enabled", false', 'termsofuse.bypassNotification", true', 'datareporting.policy.dataSubmissionPolicyBypassNotification", true', 'browser.shell.checkDefaultBrowser", false']
    .map(line => `user_pref("${line});\n`).join(''));
  const before = readdirSync(downloads);
  spawn('C:\\Program Files\\Mozilla Firefox\\firefox.exe', ['-no-remote', '-profile', profile, pathToFileURL(file).href], { stdio: 'ignore' });
  await sleep(12000);
  key({ win: '{TAB}' });
  await sleep(500);
  key({ win: '{ENTER}' });
  const got = await arrived(/^distribution-[0-9a-f]{4}\.csr$/, before, 15);
  key(CLOSE);
  await sleep(3000);
  const asked = question();
  key(ESCAPE);
  await sleep(1500);
  const alive = /Make the signing files/.test(ps('(Get-Process firefox | Where-Object MainWindowTitle).MainWindowTitle'));
  // Once the box in step 4 is ticked it closes without a question, but step 4 can't be reached here without Apple's files.
  ps('Get-Process firefox | Stop-Process -Force');
  if (!asked) throw new Error(`${got} arrived, then no question was seen; the page is ${alive ? 'still there' : 'gone'}`);
  return `${got} arrived; it offers: ${asked}; after Escape the page is ${alive ? 'still there' : 'gone'}`;
});
writeFileSync(join(out, 'result.txt'), notes.join('\n') + '\n');
// Shown on the commit's check, so that the result can be read without the log.
for (let i = 0; i < notes.length; i += 6) {
  console.log(`::notice title=${name} ${i / 6 + 1}::${notes.slice(i, i + 6).join('\n').replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
}
