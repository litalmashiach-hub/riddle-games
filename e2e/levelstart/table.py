#!/usr/bin/env python3
"""TEST ONLY. One line per level from the director's marks: stalled or not, how long the curtain stayed, whether the
card came, the context's state, and the page errors and context events of that level.   table.py <marks.jsonl>"""
import json, sys
marks = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
print('| # | Level | Fault | Curtain (s) | Card seen | Card at start | Contexts made | Lost at start | Page errors | Context events |')
print('|---|---|---|---|---|---|---|---|---|---|')
opens = {m['pos']: m for m in marks if m['phase'] == 'open'}
asks = {m['pos']: m for m in marks if m['phase'] == 'stall-ask'}
for m in marks:
    if m['phase'] != 'start':
        continue
    o = opens.get(m['pos'], {})
    errs = '; '.join((f.get('message') or '')[:120] for f in m.get('newFaults', [])).replace('\n', ' ') or 'none'
    evs = ', '.join(e for e in m.get('newEvents', []) if 'THREE.Clock' not in e and 'PCFSoft' not in e).replace('\n', ' < ')[:200] or 'none'
    a = asks.get(m['pos'])
    fault = (f"{a.get('fault')} {a.get('after')} s" if a.get('fault') == 'kill' else 'stop') if a else 'none'
    print(f"| {m['pos']} | {m['level']} | {fault} | {m.get('curtainSecs')} | {m.get('cardSeen')} | {m.get('cardNow')} | {m.get('made')} | {m.get('lost')} | {errs} | {evs} |")
done = [m for m in marks if m['phase'] == 'done']
if done:
    print()
    print('Page errors in the whole run:')
    for f in done[-1].get('faultList', []):
        print('-', f.get('at'), 's:', f.get('message'), '\n  ', (f.get('stack') or '').replace('\n', ' < ')[:500])
