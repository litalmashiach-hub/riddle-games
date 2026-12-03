#!/usr/bin/env python3
"""TEST ONLY (branch test/rating-prompt-mac-test; from test/qa-whole-branch-ff143d1). Reads the director's marks from outside the app, with no inspector:
from the app's Preferences file (Capacitor's store) and from WebKit's localStorage file, both in the app's data
folder on the Mac. Prints the longer list as JSON lines; the last line of stderr says where it came from.
  marks.py <app data container> <bundle id>"""
import glob, json, os, plistlib, shutil, sqlite3, sys, tempfile

box, bundle = sys.argv[1], sys.argv[2]
found = {}
try:
    with open(os.path.join(box, 'Library', 'Preferences', bundle + '.plist'), 'rb') as f:
        v = plistlib.load(f).get('CapacitorStorage.qa.log')
    if v:
        found['preferences'] = json.loads(v)
except Exception as e:
    found['preferences-error'] = str(e)
for db in glob.glob(os.path.join(box, 'Library', 'WebKit', '**', '*.sqlite3'), recursive=True) + glob.glob(os.path.join(box, 'Library', 'WebKit', '**', '*.localstorage'), recursive=True):
    try:
        tmp = tempfile.mkdtemp()
        for ext in ('', '-wal', '-shm'):
            if os.path.exists(db + ext):
                shutil.copy(db + ext, os.path.join(tmp, 'db' + ext))
        con = sqlite3.connect(os.path.join(tmp, 'db'))
        row = con.execute("select value from ItemTable where key = 'qa:log'").fetchone()
        con.close()
        shutil.rmtree(tmp, ignore_errors=True)
        if row and row[0]:
            raw = row[0]
            text = raw.decode('utf-16-le') if isinstance(raw, (bytes, memoryview)) else raw
            got = json.loads(text)
            if len(got) > len(found.get('localstorage', [])):
                found['localstorage'] = got
    except Exception as e:
        found['localstorage-error'] = str(e)
best = max((k for k in ('preferences', 'localstorage') if k in found), key=lambda k: len(found[k]), default=None)
for m in (found[best] if best else []):
    print(json.dumps(m))
print('source: %s; preferences %s, localstorage %s; %s' % (best, len(found.get('preferences', [])), len(found.get('localstorage', [])), ' '.join('%s=%s' % (k, v) for k, v in found.items() if k.endswith('error'))), file=sys.stderr)
