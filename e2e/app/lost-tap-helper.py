#!/usr/bin/env python3
"""TEST ONLY (task FJMjf). WebKit's graphics process ("the helper", com.apple.WebKit.GPU) of the game in one simulator,
seen and ended from the Mac. Each call prints one JSON line with times on the Mac's clock, in ms.
    lost-tap-helper.py <udid> list                     the app's, its page's and its helper's process numbers
    lost-tap-helper.py <udid> end                      ends the helper once: WebKit makes a new one and gives the picture back
    lost-tap-helper.py <udid> end-hold-end <ms>        ends it, freezes the new one as soon as it is there, and after <ms>
                                                       ends that too: the first try at a new picture fails, and late
WebKit ends the whole page at the third loss of a helper within 30 s of the first (WebProcessPool.cpp:184, 546), so the
caller leaves 40 s between calls. For a try on Linux: "try:<process number of a browser>" in place of the udid.
"""
import json, os, re, signal, subprocess, sys, time

WHO, WHAT = sys.argv[1], sys.argv[2]
now = lambda: round(time.time() * 1000)


def rows():
    out = subprocess.run(['ps', '-axo', 'pid=,ppid=,etime=,command='], capture_output=True, text=True).stdout
    for line in out.splitlines():
        m = re.match(r'\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$', line)
        if m:
            days, _, clock = m[3].rpartition('-')
            age = 0
            for part in clock.split(':'):
                age = age * 60 + float(part)
            yield dict(pid=int(m[1]), ppid=int(m[2]), age=age + 86400 * int(days or 0), cmd=m[4])


def look():
    all_ = list(rows())
    if WHO.startswith('try:'):
        kin = {int(WHO[4:])}
        for _ in range(4):
            kin |= {r['pid'] for r in all_ if r['ppid'] in kin}
        return dict(app=int(WHO[4:]), web=[r['pid'] for r in all_ if r['pid'] in kin and '--type=renderer' in r['cmd']],
                    gpu=[r['pid'] for r in all_ if r['pid'] in kin and '--type=gpu-process' in r['cmd']], how='try')
    sims = [r['pid'] for r in all_ if 'launchd_sim' in r['cmd'] and WHO in r['cmd']]
    inside = [r for r in all_ if r['ppid'] in sims]
    app = [r for r in inside if re.search(r'/App\.app/App(\s|$)', r['cmd'])]
    # Only what started with or after the app: another app's web page (Safari's, say) has a helper of its own.
    mine = lambda name, rs: [r['pid'] for r in rs if name in r['cmd'] and app and r['age'] <= app[0]['age'] + 2]
    gpu, how = mine('com.apple.WebKit.GPU', inside), 'child of this simulator'
    if not gpu:
        gpu, how = mine('com.apple.WebKit.GPU', [r for r in all_ if 'imruntime' in r['cmd'] or 'CoreSimulator' in r['cmd']]), 'by its path'
    return dict(app=app[0]['pid'] if app else None, web=mine('com.apple.WebKit.WebContent', inside), gpu=gpu, how=how if gpu else 'none found')


def send(pid, sig):
    try:
        os.kill(pid, sig)
        return now()
    except OSError as e:
        return f'{type(e).__name__}: {e}'


def fresh(old, seconds):
    end = time.time() + seconds
    while time.time() < end:
        new = [p for p in look()['gpu'] if p not in old]
        if new:
            return new
        time.sleep(0.01)
    return []


was = look()
if WHAT == 'list':
    print(json.dumps(was))
elif not was['gpu']:
    print(json.dumps(dict(error='no helper process found', **was)))
elif WHAT == 'end':
    out = dict(first=was['gpu'], ended=[send(p, signal.SIGKILL) for p in was['gpu']], how=was['how'])
    time.sleep(0.05)
    out['web'] = was['web']
    print(json.dumps(out))
elif WHAT == 'end-hold-end':
    hold = float(sys.argv[3]) / 1000
    t = time.time()
    out = dict(first=was['gpu'], ended=[send(p, signal.SIGKILL) for p in was['gpu']], how=was['how'], web=was['web'])
    new = fresh(was['gpu'], 12)
    out['second'] = new
    out['frozen'] = [send(p, signal.SIGSTOP) for p in new]
    time.sleep(max(0, t + hold - time.time()))
    still = [p for p in look()['gpu'] if p in new]
    out['secondStillThere'] = still
    out['endedAgain'] = [send(p, signal.SIGKILL) for p in still]
    out['third'] = fresh(was['gpu'] + new, 12)
    out['thirdSeen'] = now()
    print(json.dumps(out))
else:
    sys.exit('list, end or end-hold-end')
