"""TEST ONLY (task FJMjf). Prints the id of the simulated device $NAME on the newest iOS whose version starts with
$SIM_RUNTIME (such as 27.2 or 27), and makes the device from its type if there is none."""
import json, os, subprocess, sys

sim = lambda *a: json.loads(subprocess.check_output(['xcrun', 'simctl', 'list', *a, '-j']))
want, name = os.environ.get('SIM_RUNTIME') or '27', os.environ['NAME']
rts = sorted((r for r in sim('runtimes')['runtimes'] if r['isAvailable'] and r['platform'] == 'iOS' and (r['version'] + '.').startswith(want + '.')),
             key=lambda r: [int(n) for n in r['version'].split('.')], reverse=True)
if not rts:
    sys.exit(f'no iOS {want} here')
have = sim('devices', 'available')['devices']
found = [d['udid'] for r in rts for d in have.get(r['identifier'], []) if d['name'] == name]
if not found:
    kind = next(t['identifier'] for t in sim('devicetypes')['devicetypes'] if t['name'] == name)
    # A hosted Mac can hold a second iOS of the same version made for one new iPhone only: it is tried last, and a refusal isn't the end.
    fits = lambda r: any(t['identifier'] == kind for t in r.get('supportedDeviceTypes', []))
    for r in sorted(rts, key=lambda r: not fits(r)):
        made = subprocess.run(['xcrun', 'simctl', 'create', name, kind, r['identifier']], capture_output=True, text=True)
        print(f"{name} on {r['identifier']}, listed as fitting: {fits(r)}: exit {made.returncode} {made.stdout.strip()} {made.stderr.strip()}", file=sys.stderr)
        if made.returncode == 0:
            found = [made.stdout.strip()]
            break
    else:
        sys.exit(f'no iOS {want} here takes a {name}')
print(found[0])
