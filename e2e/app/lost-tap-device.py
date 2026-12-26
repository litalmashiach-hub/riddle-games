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
    found = [subprocess.check_output(['xcrun', 'simctl', 'create', name, kind, rts[0]['identifier']], text=True).strip()]
print(found[0])
