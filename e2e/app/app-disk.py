#!/usr/bin/env python3
"""TEST ONLY (task WE986, never for merging). What the app has kept on the simulated iPad's disk, read from the Mac
without asking the page: the stars, and how many moves the unfinished level holds, in both of the game's stores (the
web view's localStorage, and the app's own copy in its settings store).
    app-disk.py <udid> <bundle id>      one JSON line
"""
import json, os, plistlib, shutil, sqlite3, subprocess, sys, tempfile

udid, bundle = sys.argv[1], sys.argv[2]
out = {}
try:
    root = subprocess.run(['xcrun', 'simctl', 'get_app_container', udid, bundle, 'data'], capture_output=True, text=True, timeout=60).stdout.strip()
except Exception as e:  # noqa: BLE001
    print(json.dumps({'error': str(e)[:200]})); sys.exit(0)


def short(text):
    if not text:
        return text
    try:
        v = json.loads(text)
    except ValueError:
        return {'unreadable': text[:80]}
    if 'stars' in v:
        return v['stars']
    if 'moves' in v:
        return {'level': v.get('level'), 'moves': len(v['moves']), 'undone': len(v.get('undone', []))}
    return v


def keep(rows):
    return {k.split(':')[1]: short(v) for k, v in rows.items() if k.startswith('riddle-games:')}


try:
    with open(os.path.join(root, 'Library/Preferences', bundle + '.plist'), 'rb') as f:
        p = plistlib.load(f)
    out['copy'] = keep({k.split('.', 1)[1]: v for k, v in p.items() if k.startswith('CapacitorStorage.') and isinstance(v, str)})
except Exception as e:  # noqa: BLE001
    out['copyError'] = str(e)[:200]
found = [os.path.join(a, x) for a, _, f in os.walk(root) for x in f if x.lower() == 'localstorage.sqlite3']
for p in found:
    t = tempfile.mkdtemp()
    try:
        for e in ('', '-wal', '-shm'):
            if os.path.exists(p + e):
                shutil.copy(p + e, os.path.join(t, 'x' + e))
        db = sqlite3.connect(os.path.join(t, 'x'))
        rows = {k: bytes(v).decode('utf-16-le') if isinstance(v, (bytes, memoryview)) else v for k, v in db.execute('select key, value from ItemTable')}
        db.close()
        got = keep(rows)
        if got:
            out['page'] = got
    except Exception as e:  # noqa: BLE001
        out['pageError'] = str(e)[:200]
    finally:
        shutil.rmtree(t, ignore_errors=True)
if not found:
    out['pageError'] = 'no localstorage.sqlite3 under the app'
print(json.dumps(out))
