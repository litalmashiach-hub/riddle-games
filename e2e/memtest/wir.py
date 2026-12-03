#!/usr/bin/env python3
"""TEST ONLY (branch test/safari-screen-holder), never for merging. A small Web Inspector client for the iOS
simulator: it speaks the simulator's inspector socket (webinspectord_sim, length-prefixed binary plists), finds the
Safari page whose address holds <url part>, attaches to it, and sends inspector commands. Used once, at the end of a
run, to take the page's JavaScript heap snapshot (Heap.snapshot), which names what holds each object.
  wir.py <socket path> <url part> <out dir>
Writes <out dir>/jsc-heap.json (the snapshot) and <out dir>/wir-log.txt."""
import json, os, plistlib, socket, struct, sys, time, uuid

SOCK, URLPART, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(OUT, 'wir-log.txt'), 'a')


def log(*a):
    line = time.strftime('%H:%M:%S ') + ' '.join(str(x) for x in a)
    print(line, flush=True)
    LOG.write(line + '\n'); LOG.flush()


s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
s.connect(SOCK)
s.settimeout(30)
CONN = str(uuid.uuid4()).upper()
SENDER = str(uuid.uuid4()).upper()


def send(selector, arg):
    data = plistlib.dumps({'__selector': selector, '__argument': arg}, fmt=plistlib.FMT_BINARY)
    s.sendall(struct.pack('>I', len(data)) + data)


buf = b''


def recv(timeout=30):
    global buf
    end = time.time() + timeout
    while True:
        if len(buf) >= 4:
            n = struct.unpack('>I', buf[:4])[0]
            if len(buf) >= 4 + n:
                msg = plistlib.loads(buf[4:4 + n])
                buf = buf[4 + n:]
                return msg
        left = end - time.time()
        if left <= 0:
            return None
        s.settimeout(min(left, 30))
        try:
            chunk = s.recv(1 << 20)
        except socket.timeout:
            return None
        if not chunk:
            return None
        buf += chunk


apps, listings, inbox = {}, {}, []
target = None


def pump(timeout=2):
    """Reads what has come in, keeps apps, listings and page messages."""
    global target
    msg = recv(timeout)
    if msg is None:
        return False
    sel, arg = msg.get('__selector'), msg.get('__argument', {})
    if sel in ('_rpc_reportConnectedApplicationList:',):
        apps.update(arg.get('WIRApplicationDictionaryKey', {}))
    elif sel == '_rpc_applicationConnected:':
        apps[arg['WIRApplicationIdentifierKey']] = arg
    elif sel == '_rpc_applicationSentListing:':
        listings[arg['WIRApplicationIdentifierKey']] = arg.get('WIRListingKey', {})
    elif sel == '_rpc_applicationSentData:':
        raw = arg.get('WIRMessageDataKey') or b''
        try:
            m = json.loads(raw)
        except Exception:
            log('bad data', len(raw)); return True
        if m.get('method') == 'Target.targetCreated':
            target = m['params']['targetInfo']['targetId']
            log('target', m['params']['targetInfo'])
        elif m.get('method') == 'Target.dispatchMessageFromTarget':
            inbox.append(json.loads(m['params']['message']))
        else:
            inbox.append(m)
    else:
        log('got', sel, json.dumps({k: (str(v)[:80]) for k, v in arg.items()}) if isinstance(arg, dict) else '')
    return True


send('_rpc_reportIdentifier:', {'WIRConnectionIdentifierKey': CONN})
send('_rpc_getConnectedApplications:', {'WIRConnectionIdentifierKey': CONN})
t0 = time.time()
while time.time() - t0 < 6:
    pump(1)
log('apps', json.dumps({k: {kk: str(vv)[:60] for kk, vv in v.items()} for k, v in apps.items()}))
for app in list(apps):
    send('_rpc_forwardGetListing:', {'WIRConnectionIdentifierKey': CONN, 'WIRApplicationIdentifierKey': app})
t0 = time.time()
while time.time() - t0 < 8:
    pump(1)
page = None
for app, lst in listings.items():
    for pid, p in lst.items():
        log('listing', app, pid, p.get('WIRTypeKey'), p.get('WIRURLKey'), p.get('WIRTitleKey'))
        if URLPART in str(p.get('WIRURLKey', '')):
            page = (app, p.get('WIRPageIdentifierKey', pid))
if not page:
    log('no page with', URLPART); sys.exit(2)
APP, PAGE = page
log('attaching to', APP, PAGE)
send('_rpc_forwardSocketSetup:', {'WIRConnectionIdentifierKey': CONN, 'WIRApplicationIdentifierKey': APP, 'WIRPageIdentifierKey': PAGE,
                                  'WIRSenderKey': SENDER, 'WIRAutomaticallyPause': False})
t0 = time.time()
while time.time() - t0 < 6:
    pump(1)
log('target after setup:', target)

ids = [100]


def command(method, params=None, timeout=600):
    ids[0] += 1
    mid = ids[0]
    inner = {'id': mid, 'method': method, 'params': params or {}}
    if target:
        outer = {'id': mid + 100000, 'method': 'Target.sendMessageToTarget', 'params': {'targetId': target, 'message': json.dumps(inner)}}
    else:
        outer = inner
    send('_rpc_forwardSocketData:', {'WIRConnectionIdentifierKey': CONN, 'WIRApplicationIdentifierKey': APP, 'WIRPageIdentifierKey': PAGE,
                                     'WIRSenderKey': SENDER, 'WIRSocketDataKey': json.dumps(outer).encode()})
    end = time.time() + timeout
    while time.time() < end:
        for m in list(inbox):
            if m.get('id') == mid:
                inbox.remove(m)
                return m
        pump(5)
    return None


r = command('Runtime.evaluate', {'expression': 'JSON.stringify({url: location.href, dom: document.getElementsByTagName("*").length, divs: document.getElementsByTagName("div").length, probe: window.__probe && window.__probe.read()})', 'returnByValue': True}, 60)
log('page now', json.dumps(r)[:600] if r else 'no answer')
r = command('Heap.gc', {}, 120)
log('Heap.gc', json.dumps(r)[:200] if r else 'no answer')
time.sleep(3)
r = command('Heap.snapshot', {}, 900)
if not r or 'result' not in r:
    log('Heap.snapshot failed', json.dumps(r)[:400] if r else 'no answer'); sys.exit(3)
data = r['result']['snapshotData']
with open(os.path.join(OUT, 'jsc-heap.json'), 'w') as f:
    f.write(data)
log('snapshot written', len(data), 'bytes')
r = command('Runtime.evaluate', {'expression': 'JSON.stringify({probe: window.__probe && window.__probe.read()})', 'returnByValue': True}, 60)
log('page after snapshot', json.dumps(r)[:400] if r else 'no answer')
