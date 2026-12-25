// The page refuses a certificate that its library can't write anew exactly as Apple made it. Does that ever happen?
// The same for profiles: it refuses one that the library can't read as a whole signed file.
// Takes the public certificates out of the signed apps on this Mac, all issued by Apple, and tries each.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

const html = readFileSync(new URL('../make-signing-files.html', import.meta.url), 'utf8');
const library = [...html.matchAll(/<script>([^]*?)<\/script>/g)][1][1];
const world = vm.createContext({ setTimeout, clearTimeout });
world.window = world;
world.self = world;
vm.runInContext(library, world);
const { forge } = world;

const seen = new Map();
const profiles = [];
for (const app of readdirSync('/Applications').filter(name => name.endsWith('.app'))) {
  const profile = join('/Applications', app, 'Contents/embedded.provisionprofile');
  if (existsSync(profile)) {
    const bytes = readFileSync(profile).toString('latin1');
    let result = 'read whole';
    try { forge.asn1.fromDer(bytes); } catch (error) { result = 'REFUSED ' + error.message; }
    const list = bytes.slice(bytes.indexOf('<?xml'), bytes.indexOf('</plist>'));
    const names = ['UUID', 'TeamIdentifier', 'ExpirationDate', 'Entitlements', 'DeveloperCertificates'].filter(name => list.includes(`<key>${name}</key>`));
    profiles.push(`profile in ${app}: ${result}; its list has ${names.join(', ')}`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'cert-'));
  try {
    execFileSync('codesign', ['-d', '--extract-certificates', join('/Applications', app)], { cwd: dir, stdio: 'pipe' });
  } catch { continue; }
  for (const file of readdirSync(dir)) {
    const der = readFileSync(join(dir, file)).toString('latin1');
    if (seen.has(der)) continue;
    let result;
    try {
      const cert = forge.pki.certificateFromAsn1(forge.asn1.fromDer(der));
      const name = cert.subject.getField('CN').value.replace(/:.*/, ': …');
      result = (forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes() === der ? 'same  ' : 'DIFFERENT  ') + name;
    } catch (error) { result = 'unreadable  ' + error.message; }
    seen.set(der, result);
  }
}
const tally = {};
for (const line of [...seen.values()].sort()) tally[line] = (tally[line] || 0) + 1;
const text = Object.entries(tally).map(([line, n]) => `${n} x ${line}`).concat(profiles.length ? profiles : ['no profiles found']).join('\n');
console.log(`::notice title=Real certificates from Apple::${text.replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
