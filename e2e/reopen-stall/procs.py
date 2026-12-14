#!/usr/bin/env python3
"""TEST ONLY (task 4SCYD, never for merging). The simulator's processes, seen from the Mac.

    procs.py <udid> app                    pid of the game's app process ("-" if none)
    procs.py <udid> web                    page processes (WebContent) of this simulator, oldest first
    procs.py <udid> appweb                 the page processes started after the app's own start (1 s granularity)
    procs.py <udid> killnew "<pids>"       watches every 20 ms (90 s at most) and ends (kill -9) the first page process
                                           not in <pids>; prints "<pid> <seconds>", or "- <seconds>" if none came
    procs.py <udid> mem                    one JSON line: memory (MB) of the app, its page processes, WebKit's GPU
                                           process, the simulator's render server and Metal host, load and swap
"""
import json, os, re, subprocess, sys, time

UDID, WHAT = sys.argv[1], sys.argv[2]


def ps():
    out = subprocess.run(['ps', '-axo', 'pid=,ppid=,etime=,rss=,command='], capture_output=True, text=True).stdout
    rows = []
    for line in out.splitlines():
        m = re.match(r'\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.*)$', line)
        if not m:
            continue
        pid, ppid, et, rss, cmd = int(m[1]), int(m[2]), m[3], int(m[4]), m[5]
        d, _, hms = et.rpartition('-')
        parts = [int(x) for x in hms.split(':')]
        while len(parts) < 3:
            parts.insert(0, 0)
        secs = (int(d) if d else 0) * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]
        rows.append(dict(pid=pid, ppid=ppid, age=secs, rss=rss // 1024, cmd=cmd))
    return rows


def web_pids(rows):
    sims = [r['pid'] for r in rows if 'launchd_sim' in r['cmd'] and UDID in r['cmd']]
    return [r['pid'] for r in rows if r['ppid'] in sims and 'com.apple.WebKit.WebContent' in r['cmd']]


if WHAT == 'killnew':
    before = {int(x) for x in (sys.argv[3] if len(sys.argv) > 3 else '').split()}
    t0 = time.time()
    while time.time() - t0 < 90:
        new = [p for p in web_pids(ps()) if p not in before]
        if new:
            for p in new:
                try:
                    os.kill(p, 9)
                except OSError:
                    pass
            print(' '.join(map(str, new)), f"{time.time() - t0:.2f}")
            sys.exit(0)
        time.sleep(0.02)
    print('-', f"{time.time() - t0:.2f}")
    sys.exit(0)

rows = ps()
sims = [r['pid'] for r in rows if 'launchd_sim' in r['cmd'] and UDID in r['cmd']]
inside = [r for r in rows if r['ppid'] in sims]
app = [r for r in inside if re.search(r'/App\.app/App(\s|$)', r['cmd'])]
web = sorted([r for r in inside if 'com.apple.WebKit.WebContent' in r['cmd']], key=lambda r: -r['age'])

if WHAT == 'app':
    print(app[0]['pid'] if app else '-')
elif WHAT == 'web':
    print(' '.join(str(r['pid']) for r in web))
elif WHAT == 'appweb':
    print(' '.join(str(r['pid']) for r in web if app and r['age'] <= app[0]['age'] + 1))
elif WHAT == 'mem':
    def by(pat):
        return [r for r in rows if re.search(pat, r['cmd'])]
    vm = subprocess.run(['vm_stat'], capture_output=True, text=True).stdout
    swap = re.search(r'Swapouts:\s+(\d+)', vm)
    print(json.dumps({
        't': int(time.time()),
        'app': [r['rss'] for r in app],
        'web': {r['pid']: r['rss'] for r in web},
        'gpu': [r['rss'] for r in inside if 'com.apple.WebKit.GPU' in r['cmd']],
        'renderServer': [r['rss'] for r in by(r'SimRenderServer')],
        'metalHost': [r['rss'] for r in by(r'SimMetalHost')],
        'load': os.getloadavg()[0],
        'swapouts': int(swap[1]) if swap else None,
    }))
