# TEST ONLY. summary.py <runs.jsonl>: medians, spread and the update/launch ratio with a bootstrap 90% interval.
import json, sys, random, statistics as st
rows = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
random.seed(1)
def q(v, p): v = sorted(v); return v[min(len(v) - 1, int(p * (len(v) - 1) + 0.5))]
print('kind        measure      version  n  miss  median    p25    p75    min    max  (ms)')
for kind, measures in (('first-open', ('ready', 'tap', 'html', 'cover')), ('relaunch', ('ready', 'tap', 'html', 'cover')), ('resume', ('resume',))):
  for m in measures:
    vals = {}
    for app in ('launch', 'update'):
      sel = [x for x in rows if x['app'] == app and x['kind'] == kind]
      v = [x[m] for x in sel if x.get(m) is not None]; vals[app] = v
      if v: print(f'{kind:11} {m:12} {app:7} {len(v):2} {len(sel)-len(v):4} {st.median(v):7.0f} {q(v,.25):6} {q(v,.75):6} {min(v):6} {max(v):6}')
      else: print(f'{kind:11} {m:12} {app:7}  0 {len(sel):4}  no result')
    a, b = vals['launch'], vals['update']
    if len(a) > 2 and len(b) > 2:
      rs = sorted(st.median(random.choices(b, k=len(b))) / st.median(random.choices(a, k=len(a))) for _ in range(4000))
      print(f'{"":11} {m:12} update/launch median ratio {st.median(b)/st.median(a):.3f}  (90% interval {rs[200]:.3f} to {rs[3800]:.3f})')
labels = sorted({x.get('label') for x in rows if x.get('label')})
print('level 1 card names seen:', labels)
