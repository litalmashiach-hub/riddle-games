// Tests make-signing-files.html in Chromium, opened from disk with the network off, with made-up Apple files.
//   node apps/mobile/signing-page/test.mjs [folder for screenshots]
// Needs the repository's packages (pnpm install), openssl 3, bash, python3, and npm for the comparison of the library.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { madeUpApple, APP, TEAM } from './made-up-apple.mjs';

const page = fileURLToPath(new URL('make-signing-files.html', import.meta.url));
const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
const shots = process.argv[2];
const work = mkdtempSync(join(tmpdir(), 'signing-page-'));
const passed = text => console.log('ok  ' + text);

// ── The file itself ──
const html = readFileSync(page, 'utf8');
const [own, library, ...more] = [...html.matchAll(/<script>([^]*?)<\/script>/g)].map(match => match[1]);
assert.equal(more.length, 0);
const rules = html.match(/Content-Security-Policy" content="([^"]*)"/)[1];
const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
assert.equal(rules, `default-src 'none'; script-src ${hash(own)} ${hash(library)}; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`,
  'after a change to the first script, put its new SHA-256 into the page');
passed('the page allows its own two scripts by their SHA-256, and nothing else');

const npm = JSON.parse(execFileSync('npm pack node-forge@1.4.5 --json --silent', { cwd: work, shell: true }))[0];
assert.equal('sha512-' + createHash('sha512').update(readFileSync(join(work, npm.filename))).digest('base64'),
  'sha512-z5BfO63F15VDXH2JaidFCClCyILPNIKoy1IewBTLXecAmQGNsSGbepQR+jOpam3QXvs94vj1VP6j6i4QtOojmA==');
execFileSync('tar', ['xzf', npm.filename], { cwd: work });
assert.ok(library === readFileSync(join(work, 'package/dist/forge.min.js'), 'utf8'));
passed('the library is dist/forge.min.js of node-forge 1.4.5 on npm, byte for byte');

// ── The walk ──
const apple = madeUpApple(work);
const browser = await chromium.launch();
const context = await browser.newContext({ offline: true, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 900, height: 900 } });
const tab = await context.newPage();
const requests = [], errors = [];
tab.on('request', request => requests.push(request.url()));
tab.on('pageerror', error => errors.push(error.message));
tab.on('console', message => errors.push(message.text()));
await tab.goto('file://' + page);

const message = async step => (await tab.textContent('#msg' + step)).replace(/\n/g, ' / ');
const open = step => tab.locator('#step' + step).evaluate(element => !element.disabled);
const download = async button => {
  const [file] = await Promise.all([tab.waitForEvent('download'), tab.click(button)]);
  await file.saveAs(apple.path(file.suggestedFilename()));
  return file.suggestedFilename();
};
const choose = async (box, name) => {
  await tab.setInputFiles('#' + box, name ? apple.path(name) : []);
  await tab.waitForTimeout(400);
};
const shot = async name => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const [size, width] of [['wide', 900], ['narrow', 390]]) {
    await tab.setViewportSize({ width, height: 900 });
    await tab.screenshot({ path: join(shots, `${name}-${size}.png`), fullPage: true });
  }
  await tab.setViewportSize({ width: 900, height: 900 });
};
const warns = () => tab.evaluate(() => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
});

assert.deepEqual([await open(1), await open(2), await open(3), await open(4), await open(5), await warns()], [true, false, false, false, false, false]);
await shot('1-start');

const csr = await download('#make');
assert.match(csr, /^distribution-[0-9a-f]{4}\.csr$/);
apple.run('req', '-in', csr, '-noout', '-verify');
assert.match(await message(1), new RegExp(csr));
const first = readFileSync(apple.path(csr), 'utf8');
assert.equal(await download('#make'), csr);
assert.equal(readFileSync(apple.path(csr), 'utf8'), first);
passed('step 1 saves a request that openssl verifies, and the same one when pressed again');
assert.deepEqual([await open(2), await open(3), await warns()], [true, false, true]);
await shot('2-request-made');

// What Apple gives back, right and wrong.
apple.run('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'other.key', '-out', 'other.csr', '-subj', '/CN=other');
apple.run('genpkey', '-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256', '-out', 'AuthKey_MADEUP1234.p8');
apple.certificate(csr, 'distribution.cer');
apple.certificate(csr, 'development.cer', 'Apple Development');
apple.certificate(csr, 'ending.cer', 'Apple Distribution', 0);
apple.certificate('other.csr', 'other.cer');
apple.profile('distribution.cer', 'store.mobileprovision');
apple.profile('distribution.cer', 'devices.mobileprovision', { devices: true });
apple.profile('distribution.cer', 'debug.mobileprovision', { debug: true });
apple.profile('distribution.cer', 'ended.mobileprovision', { days: -1 });
apple.profile('distribution.cer', 'all-apps.mobileprovision', { app: TEAM + '.*' });
apple.profile('other.cer', 'other.mobileprovision');
writeFileSync(apple.path('cut-short.mobileprovision'), readFileSync(apple.path('store.mobileprovision')).subarray(0, -100));
writeFileSync(apple.path('big.cer'), Buffer.alloc(1000001));

const refused = async (box, name, step, words) => {
  await choose(box, name);
  assert.match(await message(step), words);
  assert.ok(await tab.locator('#msg' + step).evaluate(element => element.classList.contains('bad')));
  assert.deepEqual([await open(4), await open(5)], [false, false]);
  console.log(`    ${name}: ${await message(step)}`);
};
await refused('cer', 'AuthKey_MADEUP1234.p8', 2, /key file/);
await refused('cer', 'store.mobileprovision', 2, /not a certificate/);
await refused('cer', csr, 2, /not a certificate/);
await refused('cer', 'big.cer', 2, /too big/);
await refused('cer', 'development.cer', 2, /another kind/);
await refused('cer', 'ending.cer', 2, /certificate ends on/);
await refused('cer', 'other.cer', 2, /doesn't fit the key/);
await shot('3-wrong-certificate');
await choose('cer', 'distribution.cer');
assert.match(await message(2), /right certificate: Apple Distribution: Tést Pérson \(ABCDE12345\)/);
assert.deepEqual([await open(3), await open(4)], [true, false]);
await shot('4-certificate-right');
await refused('profile', 'AuthKey_MADEUP1234.p8', 3, /key file/);
await refused('profile', 'distribution.cer', 3, /not a whole profile/);
await refused('profile', 'cut-short.mobileprovision', 3, /not a whole profile/);
await refused('profile', 'devices.mobileprovision', 3, /not for the App Store/);
await refused('profile', 'debug.mobileprovision', 3, /not for the App Store/);
await refused('profile', 'ended.mobileprovision', 3, /has ended/);
await refused('profile', 'all-apps.mobileprovision', 3, /not for one app/);
await refused('profile', 'other.mobileprovision', 3, /another certificate/);
await shot('5-wrong-profile');
passed('wrong files are refused in plain words');

await choose('profile', 'store.mobileprovision');
assert.match(await message(3), new RegExp(`identifier\\? / ${APP} / If not`));
assert.deepEqual([await open(4), await open(5), await warns()], [true, true, true]);
await shot('6-files-right');
await choose('cer', 'other.cer');
assert.deepEqual([await open(3), await open(4), await open(5)], [false, false, false]);
await choose('cer', 'distribution.cer');
assert.deepEqual([await open(4), await open(5)], [true, true]);
passed('the right files open steps 4 and 5; a wrong one chosen later closes them');

// A file that is slow to read, from a network drive for example, must not overtake one chosen after it.
await tab.evaluate(() => {
  const read = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = async function () {
    if (this.name === 'store.mobileprovision') await new Promise(done => setTimeout(done, 1500));
    return read.call(this);
  };
});
await choose('profile', 'store.mobileprovision');
await choose('cer', 'other.cer');
await tab.waitForTimeout(2000);
assert.deepEqual([await open(3), await open(4), await open(5)], [false, false, false]);
assert.match(await message(2), /doesn't fit the key/);
await choose('cer', 'distribution.cer');
await tab.waitForTimeout(2000);
assert.deepEqual([await open(4), await open(5)], [true, true]);
passed('a slow file does not overtake one that was chosen after it');

const copyFile = await download('#save');
assert.equal(copyFile, 'SECRET-signing-copy.txt');
const copy = readFileSync(apple.path(copyFile), 'utf8').split('\n');
assert.equal(await warns(), true);
await tab.check('#seen');
assert.equal(await warns(), false);
const values = {};
for (const name of ['APPLE_DISTRIBUTION_CERTIFICATE', 'APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD', 'APPSTORE_PROVISIONING_PROFILE', 'APPLE_TEAM_ID', 'APP_BUNDLE_ID']) {
  for (const [kind, text] of [['name', name], ['value', copy[copy.indexOf(name) + 1]]]) {
    await tab.click(`[data-${kind}="${name}"]`);
    await tab.waitForFunction(() => document.querySelector('#msg5').textContent.startsWith('Copied'));
    assert.equal(await tab.evaluate(() => navigator.clipboard.readText()), text);
    values[name] = text;
  }
}
assert.deepEqual([values.APPLE_TEAM_ID, values.APP_BUNDLE_ID], [TEAM, APP]);
await shot('7-done');
passed('the saved copy and the ten Copy buttons give the same five values; the tab may close once the owner has seen the copy');

await tab.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('refused')); });
await tab.click('[data-value="APPLE_TEAM_ID"]');
await tab.waitForSelector('#manual:not([hidden])');
assert.equal(await tab.textContent('#manual'), TEAM);
assert.equal(await tab.evaluate(() => String(getSelection())), TEAM);
await shot('8-copy-refused');
passed('if the browser refuses to copy, the text is shown in a box');

// ── What the packed file holds ──
writeFileSync(apple.path('out.p12'), Buffer.from(values.APPLE_DISTRIBUTION_CERTIFICATE, 'base64'));
writeFileSync(apple.path('out.password'), values.APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD);
const unpack = (...args) => apple.run('pkcs12', '-in', 'out.p12', '-passin', 'file:out.password', '-legacy', ...args);
writeFileSync(apple.path('out.key'), unpack('-nocerts', '-nodes'));
writeFileSync(apple.path('out.pem'), unpack('-nokeys'));
assert.deepEqual(apple.run('x509', '-in', 'out.pem', '-outform', 'DER'), readFileSync(apple.path('distribution.cer')));
apple.run('verify', '-CAfile', 'issuer.pem', '-ignore_critical', 'out.pem');
assert.deepEqual(apple.run('pkey', '-in', 'out.key', '-pubout'), apple.run('req', '-in', csr, '-noout', '-pubkey'));
assert.deepEqual(Buffer.from(values.APPSTORE_PROVISIONING_PROFILE, 'base64'), readFileSync(apple.path('store.mobileprovision')));
passed('the .p12 opens with its password, and holds the certificate exactly as issued and the key of the request');

apple.run('req', '-new', '-sha256', '-key', 'out.key', '-out', 'script.csr', '-subj', '/CN=App Store distribution/O=Riddle Games/C=US');
assert.equal(readFileSync(apple.path('script.csr'), 'utf8').trim(), first.replace(/\r/g, '').trim());
passed('for the same key, the request is byte for byte the one that make-signing-files.sh would make');

// ── The checks of the upload workflow, on the page's values ──
const env = {
  ...process.env, APP_BUNDLE_ID_VAR: values.APP_BUNDLE_ID, APPLE_TEAM_ID: values.APPLE_TEAM_ID,
  ASC_KEY_ID: 'MADEUP1234', ASC_ISSUER_ID: '00000000-0000-0000-0000-000000000000', ASC_KEY_P8: readFileSync(apple.path('AuthKey_MADEUP1234.p8'), 'utf8'),
  CERT_P12_B64: values.APPLE_DISTRIBUTION_CERTIFICATE, CERT_PASSWORD: values.APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD,
  PROFILE_B64: values.APPSTORE_PROVISIONING_PROFILE, GITHUB_STEP_SUMMARY: '',
};
assert.match(String(execFileSync('bash', [join(scripts, 'testflight-preflight.sh')], { env })), new RegExp('BUNDLE_ID=' + APP));
writeFileSync(apple.path('profile-right.plist'), apple.run('smime', '-verify', '-noverify', '-inform', 'DER', '-in', 'store.mobileprovision'));
const profileCheck = String(execFileSync('python3', ['-I', join(scripts, 'testflight-profile-check.py'), apple.path('profile-right.plist')], {
  env: {
    ...process.env, TEAM_ID: TEAM, BUNDLE_ID: APP,
    SIGN_SHA1: createHash('sha1').update(readFileSync(apple.path('distribution.cer'))).digest('hex').toUpperCase(),
  },
}));
assert.equal(profileCheck.split('\n')[3], '');
passed('testflight-preflight.sh and testflight-profile-check.py accept the page\'s values');

// ── Nothing leaves the page ──
assert.deepEqual(errors, []);
assert.deepEqual(requests.filter(url => !url.startsWith('blob:')), ['file://' + page]);
// Even with a network and a server that would answer, the page's rules refuse a connection.
await context.setOffline(false);
await context.route('https://made-up.invalid/**', route => route.fulfill({ body: 'hello', headers: { 'access-control-allow-origin': '*' } }));
const rule = await tab.evaluate(() => new Promise(done => {
  document.addEventListener('securitypolicyviolation', event => done(event.effectiveDirective));
  fetch('https://made-up.invalid/').then(() => done('sent'), () => setTimeout(done, 1000, 'refused by something else'));
}));
assert.equal(rule, 'connect-src');

// A browser that offers no key generator to a file on disk.
const poor = await browser.newPage({ viewport: { width: 900, height: 900 } });
await poor.addInitScript(() => Object.defineProperty(Crypto.prototype, 'subtle', { value: undefined }));
await poor.goto('file://' + page);
assert.match(await poor.textContent('#problem'), /can't make the key .* Open With/);
assert.ok(await poor.isDisabled('#make'));
if (shots) await poor.screenshot({ path: join(shots, '9-no-key-generator-wide.png') });
passed('a browser without a key generator is told so at once, and step 1 stays closed');
await browser.close();
passed('no request but the page itself and its own saved files, and no error in the console');
rmSync(work, { recursive: true });
