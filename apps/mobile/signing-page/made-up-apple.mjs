// Plays Apple for the test of make-signing-files.html: issues certificates and profiles that look like Apple's, but
// are MADE UP. Nothing here is real: the issuer is made on the spot, the person is "Test Person", the team ABCDE12345.
// Needs openssl 3.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const TEAM = 'ABCDE12345';
export const APP = 'com.testperson.riddle';

export function madeUpApple(dir, openssl = process.env.OPENSSL || 'openssl') {
  mkdirSync(dir, { recursive: true });
  const run = (...args) => execFileSync(openssl, args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const path = name => join(dir, name);

  // The issuer, and the same extensions as in Apple's own distribution certificates.
  writeFileSync(path('issuer.cnf'), `[req]
distinguished_name = dn
x509_extensions = ca
prompt = no
[dn]
CN = MADE UP Developer Relations Certification Authority
O = MADE UP
C = US
[ca]
basicConstraints = critical, CA:TRUE
subjectKeyIdentifier = hash
keyUsage = critical, keyCertSign, cRLSign
`);
  run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-config', 'issuer.cnf', '-keyout', 'issuer.key', '-out', 'issuer.pem', '-days', '3');
  writeFileSync(path('leaf.cnf'), `basicConstraints = critical, CA:FALSE
authorityKeyIdentifier = keyid
certificatePolicies = @policy
extendedKeyUsage = critical, codeSigning
subjectKeyIdentifier = hash
keyUsage = critical, digitalSignature
1.2.840.113635.100.6.1.4 = critical, DER:0500
1.2.840.113635.100.6.1.7 = critical, DER:0500
[policy]
policyIdentifier = 1.2.840.113635.100.5.1
CPS.1 = "https://made-up.invalid/authority/"
userNotice.1 = @notice
[notice]
explicitText = "A MADE UP certificate, for a test."
`);

  // Like Apple, takes only the key from the request, and writes its own names.
  const certificate = (csr, out, kind = 'Apple Distribution', days = 364) => {
    writeFileSync(path('person.cnf'), `[req]
distinguished_name = dn
prompt = no
utf8 = yes
string_mask = utf8only
[dn]
UID = ${TEAM}
CN = ${kind}: Tést Pérson (${TEAM})
OU = ${TEAM}
O = Tést Pérson
C = US
`);
    run('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-config', 'person.cnf', '-keyout', 'unused.key', '-out', 'person.csr');
    writeFileSync(path('request.pub'), run('req', '-in', csr, '-noout', '-pubkey'));
    run('x509', '-req', '-in', 'person.csr', '-force_pubkey', 'request.pub', '-CA', 'issuer.pem', '-CAkey', 'issuer.key', '-CAcreateserial',
      '-days', String(days), '-extfile', 'leaf.cnf', '-outform', 'DER', '-out', out);
  };

  const profile = (cer, out, { app = `${TEAM}.${APP}`, devices = false, debug = false, days = 364 } = {}) => {
    const lines = readFileSync(path(cer)).toString('base64').match(/.{1,68}/g).join('\n\t\t');
    writeFileSync(path('profile.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>AppIDName</key><string>Made up &amp; עברית</string>
	<key>ApplicationIdentifierPrefix</key><array><string>${TEAM}</string></array>
	<key>CreationDate</key><date>2026-12-25T00:00:00Z</date>
	<key>Platform</key><array><string>iOS</string></array>
	<key>DeveloperCertificates</key>
	<array>
		<data>${lines}</data>
	</array>
	<key>Entitlements</key>
	<dict>
		<key>beta-reports-active</key><true/>
		<key>application-identifier</key><string>${app}</string>
		<key>keychain-access-groups</key><array><string>${TEAM}.*</string></array>
		<key>get-task-allow</key><${debug}/>
		<key>com.apple.developer.team-identifier</key><string>${TEAM}</string>
	</dict>
	<key>ExpirationDate</key><date>${new Date(Date.now() + days * 864e5).toISOString().slice(0, 19)}Z</date>
	<key>Name</key><string>MADE UP App Store</string>
${devices ? '	<key>ProvisionedDevices</key><array><string>00000000-0000000000000000</string></array>\n' : ''}	<key>TeamIdentifier</key><array><string>${TEAM}</string></array>
	<key>TeamName</key><string>Test Person</string>
	<key>UUID</key><string>11111111-2222-3333-4444-555555555555</string>
	<key>Version</key><integer>1</integer>
</dict>
</plist>
`);
    run('smime', '-sign', '-nodetach', '-binary', '-in', 'profile.plist', '-signer', 'issuer.pem', '-inkey', 'issuer.key', '-outform', 'DER', '-out', out);
  };

  return { run, path, certificate, profile };
}
