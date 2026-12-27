#!/usr/bin/env python3
"""TEST ONLY (task FJMjf). Judges the lost-tap trials from the raw lines (trials.jsonl) and prints the result as Markdown.
    lost-tap-count.py <folder with trials.jsonl> [more folders]        both builds and both devices may be given together
    lost-tap-count.py --self-test                                       made-up trials with a known answer
THE RULES, all here:
  A trial COUNTS if one finger reached the page within 15 points of where it was sent, with the card "Let's go!" up.
  WORKED: the card closed and the level is still there. LOST: anything else; what lay under the finger says why.
  LEFT OUT, and listed: no touch reached the page; the system cancelled it; it landed elsewhere; the page was replaced; no
    card yet; the message had been in plain sight for 0.5 s or more (the mend's own limit; then the finger pressed the message, as it should);
    "loading" trials whose scene was drawn before the app was left; the page hidden for under 2 s (added after the first 30 trials).
  WHY THE MESSAGE CAME: the picture was lost; or no scene after 30 s ON SCREEN (an overloaded Mac, as WE986's three misses);
    or no scene after 30 s of which part was spent AWAY (left while the level was loading).
  An ordinary return is OVERLOADED if, after the page was shown again, it stood still for 2 s or more before it handled the
    finger, or handled it 2 s or more late. All other ordinary returns are CLEAN.
"""
import json, statistics as st, sys
from collections import Counter, defaultdict
from pathlib import Path

ORDINARY, KINDS = ('back', 'other'), ['back', 'other', 'loading', 'away-ended', 'helper', 'away-page', 'page-before', 'page-comes', 'page-gone']
WHAT = {'back': 'Home Screen and back', 'other': 'another app and back', 'loading': 'left while the level was loading', 'away-ended': 'graphics process ended while away', 'helper': 'graphics process ended, card up', 'away-page': 'picture dropped by the page while away', 'page-before': 'dropped by the page, touched before the message', 'page-comes': 'dropped by the page, touched as the message comes', 'page-gone': 'dropped by the page, touched as the message goes'}
NEAR, PLAIN, STAND, LATE = 15, 500, 2000, 2000
AWAY_LEAST = 2000


def judge(r, usual):
    """usual: from sending a touch to its handling, in a page at rest, for this kind of touch."""
    out = dict(r=r, why_out=None, lost=None, over=[], reason=None)
    if r.get('stopped') or 'log' not in r:
        return {**out, 'why_out': 'trial stopped: ' + str(r.get('stopped'))[:120]}
    g, t0, sent, kase = r['log'], r['t0'], r['sent'], r['kase']
    ev = [e for e in g['ev'] if e['at'] + e['late'] >= sent - 5]
    down = next((e for e in ev if e['type'] in ('pointerdown', 'touchstart')), None)
    if kase != 'loading' and (g['id'] != r['pageBefore'] or r['after']['id'] != r['pageBefore']):
        return {**out, 'why_out': 'the page was replaced (ended by the system, or the app was closed)'}
    if not down:
        return {**out, 'why_out': 'no touch reached the page'}
    if max(abs(down['x'] - r['at']['x']), abs(down['y'] - r['at']['y'])) > NEAR:
        return {**out, 'why_out': f"it landed elsewhere ({down['x']},{down['y']} for {r['at']['x']},{r['at']['y']})"}
    # The finger's page events up to its click; a second touch comes later and isn't in this log.
    click = next((e for e in ev if e['type'] == 'click'), None)
    if not click and any(e['type'] in ('touchcancel', 'pointercancel') for e in ev):
        return {**out, 'why_out': 'the system cancelled the touch'}
    out['messages'] = sum(1 for m in g['msgs'] if m[0] == 'up' and m[1] >= t0)
    out['picture_lost'] = any(p[0] == 'lost' and p[1] >= t0 for p in g['pic'])
    vis, shown = [v for v in g['vis'] if v[1] >= t0 - 5], None
    if kase in ('back', 'other', 'loading') or kase.startswith('away'):
        # A picture of the time away: hidden, then shown.
        hid = next((v[1] for v in vis if v[0] == 'hidden'), None)
        shown = next((v[1] for v in vis if v[0] == 'shown' and hid and v[1] >= hid), None)
        if not hid:
            return {**out, 'why_out': 'the page never went away'}
        out['away_ms'] = shown - hid if shown else None
        # On a swamped Mac the other app came up so late that the game was called back at once: that was no time away.
        if shown and shown - hid < AWAY_LEAST:
            return {**out, 'why_out': f'away for under {AWAY_LEAST / 1000:.0f} s'}
        if kase == 'loading':
            sc = g.get('scene') or {}
            out['drawn_after_leaving'] = sc.get('drawn', 0) - hid if sc.get('drawn') else None
            out['load_ms'], out['load_hidden'] = sc.get('ms'), sc.get('hiddenMs')
            if sc.get('drawn') and sc['drawn'] <= hid:
                return {**out, 'why_out': 'the scene was drawn before the app was left'}
    if not down['goThere']:
        return {**out, 'why_out': 'no card there yet'}
    handled = down['at'] + down['late']
    ups = [m for m in g['msgs'] if m[0] == 'up' and m[1] <= handled + 5]
    gones = [m for m in g['msgs'] if m[0] == 'gone' and m[1] <= handled + 5]
    up = ups[-1] if ups and (not gones or gones[-1][1] < ups[-1][1]) else None
    # The message a player saw or could have met, for the reason: the last one that came since the trial began.
    seen = next((m for m in reversed(g['msgs']) if m[0] == 'up' and m[1] >= t0), None)
    if seen and seen[2]:
        i = seen[2]
        on = (i['sceneMs'] or 0) - (i['sceneHiddenMs'] or 0)
        out['reason'] = 'picture lost' if i['lost'] else 'no scene in 30 s on screen: OVERLOADED MAC' if not i['sceneDrawn'] and on >= 29000 else 'no scene in 30 s, part of them away' if not i['sceneDrawn'] else 'other'
    out['wait'] = max(handled - sent - usual, down['late'])
    out['after_return'] = down['at'] - shown if shown else None
    if shown:
        stood = max((min(b, handled) - max(a, shown) for a, b in g['still'] if b > shown and a < handled), default=0)
        out['stood'] = max(0, stood)
        if stood >= STAND:
            out['over'].append(f'page stood still {stood / 1000:.1f} s after the return')
        if out['wait'] >= LATE:
            out['over'].append(f"finger handled {out['wait'] / 1000:.1f} s late")
    # Where the finger came down decides, if that was the message: its click can fall on what appears as the message goes.
    e = down if down['top'].startswith('MESSAGE') else click or down
    left = not str(r['after']['hash']).startswith('#/level/') or not str(g['hash']).startswith('#/level/')
    worked = not left and not r.get('second') and r['after']['card'] != 'up'
    if e['top'].startswith('MESSAGE') and up:
        # The page's own time of the finger can be late if the page stood still; the sending time then says more.
        by_page, by_sending = down['at'] - up[1], sent + usual - up[1]
        if by_page >= PLAIN and by_sending >= PLAIN - 300:
            return {**out, 'why_out': 'the message was in plain sight: the finger pressed the message' + (' (' + e['top'][8:] + ')' if len(e['top']) > 8 else '')}
        if by_page >= PLAIN:
            out['doubt'] = 'the finger may have come after the message was in plain sight'
    guard = [x for x in g['guard'] if x[1] >= t0]
    if len(guard) > 1 and guard[0][0].startswith('lets'):
        out['guard_ms'] = guard[1][1] - guard[0][1]
        # Slow drawing makes the mended build's guard last longer than on a phone; such a saving is shown apart.
        if worked and up and down['at'] - up[1] > 500:
            out['saved_by_slow'] = True
    out['met'] = bool(up) or down['goInert'] or e['goInert'] or bool(seen and abs(seen[1] - handled) <= 500)
    out['moves_lost'] = bool(r['movesBefore']) and (r['after'].get('saved') or 0) < r['movesBefore']
    if worked and out['moves_lost']:
        out['lost'] = 'the card closed but the moves are gone'
    elif not worked:
        out['lost'] = ('the message took it' if e['top'].startswith('MESSAGE') else 'the card was dead ([inert]) with no message over it' if e['goInert'] else f"NOT EXPLAINED, the finger came down on {down['top']}, {'its click on ' + click['top'] if click else 'no click came'}")
        out['lost'] += ': THE LEVEL CLOSED' if left else ': nothing happened'
        out['second'] = (r.get('second') or {}).get('worked')
    return out


def bound(n, k):
    return f'under {100 * (1 - 0.05 ** (1 / n)):.0f} %' if n and not k else ''


def report(folders):
    rows = []
    for f in folders:
        for line in open(Path(f) / 'trials.jsonl'):
            # The control on the map, the message's own buttons and touches in mid-level are read by hand.
            if line.strip() and json.loads(line).get('kase') in KINDS:
                rows.append({**json.loads(line), 'folder': Path(f).name})
    usual = {}
    for key in {(r['folder'], r.get('how')) for r in rows}:
        d = [e['at'] + e['late'] - r['sent'] for r in rows if (r['folder'], r.get('how')) == key and 'log' in r for e in [next((e for e in r['log']['ev'] if e['type'] in ('pointerdown', 'touchstart') and e['at'] + e['late'] >= r['sent'] - 5), None)] if e]
        # The lower quartile: many trials stop the page on purpose. Never above 0.8 s: a Mac that is slow all the way through
        # must not pass for a calm one (in WE986's run a finger was down 0.4 to 1.3 s after sending, 0.5 s in the middle).
        usual[key] = min(sorted(d)[len(d) // 4], 800) if d else 0
    J = [judge(r, usual[(r['folder'], r.get('how'))]) for r in rows]
    p = []
    say = p.append
    good = [j for j in J if not j['why_out']]
    group = lambda f: [j for j in good if f(j)]
    is_as = lambda j: j['r']['build'] == 'as-it-is'
    clean = group(lambda j: is_as(j) and j['r']['kase'] in ORDINARY and not j['over'])
    swamped = group(lambda j: is_as(j) and j['r']['kase'] in ORDINARY and j['over'])
    # A doubtful one never decides anything by itself.
    bad = [j for j in clean if j['lost'] and not j.get('doubt')]
    forced = lambda b: group(lambda j: j['r']['build'] == b and j['r']['kase'] not in (*ORDINARY, 'loading'))
    names = lambda js: ', '.join(j['r']['folder'] + ' #' + str(j['r']['n']) for j in js[:9])
    n_lost = lambda js: sum(1 for j in js if j['lost'])
    say('# The lost first touch on "Let\'s go!": what the trials say\n')
    say(f"1. **Ordinary use, launch version, nothing forced, Mac not overloaded: {n_lost(clean)} of {len(clean)} first touches lost.** " + (f'**THIS BRINGS THE MEND INTO 1.0** (trials {names(bad)}); look at each below first.' if bad else f'With none lost, the true share is {bound(len(clean), 0)} (95 % sure) in a simulator. It does not prove real iPhones safe: a simulator, as far as we know, never ends the graphics process to free memory.' if clean else 'NOTHING WAS MEASURED.'))
    say(f'   On returns with the Mac overloaded: {n_lost(swamped)} of {len(swamped)} lost. These do not decide.')
    # Also those whose touch was left out.
    usual_use = [j for j in J if is_as(j) and j['r']['kase'] in ORDINARY and 'picture_lost' in j]
    lost_pic = [j for j in usual_use if j['picture_lost']]
    say(f"   The picture was lost by itself on {len(lost_pic)} of {len(usual_use)} ordinary returns; the message came on {sum(1 for j in usual_use if j['messages'])}." + (f' **A picture lost with nothing forced is news in itself: look at {names(lost_pic)}.**' if lost_pic else ''))
    fa, fm = forced('as-it-is'), forced('mended')
    held = bound(sum(1 for j in fm if j['met']), 0)
    say(f"2. **Forced: launch version {n_lost(fa)} of {len(fa)} lost, mended build {n_lost(fm)} of {len(fm)} lost.** Only touches that met the message count for the comparison (it was there, or came or went within 0.5 s): {n_lost([j for j in fa if j['met']])} of {sum(1 for j in fa if j['met'])} against {n_lost([j for j in fm if j['met']])} of {sum(1 for j in fm if j['met'])}. " + (f'The mend held each time (its true loss there is {held}, 95 % sure).' if fm and not n_lost(fm) and n_lost(fa) else 'THE MEND DID NOT HOLD EVERY TIME: see below.' if n_lost(fm) else 'The fault was not reproduced, so nothing is shown about the mend.' if fa and fm else 'One of the builds has no counted trials.'))
    for b in ('as-it-is', 'mended'):
        lo = group(lambda j: j['r']['build'] == b and j['r']['kase'] == 'loading')
        plain = sum(1 for j in J if j['r']['build'] == b and j['r']['kase'] == 'loading' and 'plain sight' in (j['why_out'] or ''))
        if lo or plain:
            ms = [j['load_ms'] - (j['load_hidden'] or 0) for j in lo if j.get('load_ms')]
            say(f"3. Left while loading, {b}: {n_lost(lo)} of {len(lo)} lost; level closed {sum(1 for j in lo if j['lost'] and 'CLOSED' in j['lost'])}, moves lost {sum(1 for j in lo if j.get('moves_lost'))}; the loading took {', '.join(f'{m / 1000:.0f}' for m in ms) or '?'} s on screen; the message came in {sum(1 for j in lo if j.get('messages'))}. In {plain} more it was already in plain sight on the return, so the finger pressed the message itself. Lead decides on this.")
    say('\n| Device, build | What happened | Counted | Worked | Lost | Level closed | Moves lost | Left out | Message came |\n|---|---|---|---|---|---|---|---|---|')
    keys = sorted({(j['r']['folder'], j['r']['build'], j['r']['kase']) for j in J}, key=lambda k: (k[0], k[1], KINDS.index(k[2])))
    for f, b, k in keys:
        js = [j for j in J if (j['r']['folder'], j['r']['build'], j['r']['kase']) == (f, b, k)]
        c = [j for j in js if not j['why_out']]
        say(f"| {f}, {b} | {WHAT[k]} (`{k}`) | {len(c)} | {len(c) - n_lost(c)} | {n_lost(c)} | {sum(1 for j in c if j['lost'] and 'CLOSED' in j['lost'])} | {sum(1 for j in c if j.get('moves_lost'))} | {len(js) - len(c)} | {', '.join(f'{v} x {n}' for n, v in Counter(j['reason'] for j in c if j['reason']).items()) or 'never'} |")
    say('\n## Every lost touch\n')
    for j in good:
        if j['lost']:
            r = j['r']
            say(f"- {r['folder']} #{r['n']} `{r['kase']}`, level {r['level']}: {j['lost']}{'; moves lost' if j.get('moves_lost') else ''}{'; a second touch worked' if j.get('second') else '; A SECOND TOUCH DID NOTHING' if j.get('second') is False else ''}. Message: {j['reason'] or 'none'}. {'; '.join(j['over'])}{' DOUBTFUL: ' + j['doubt'] if j.get('doubt') else ''}{' Played in place of ' + r['instead']['of'] if r.get('instead') else ''}")
    if not any(j['lost'] for j in good):
        say('None.')
    say('\n## Left out, and why\n')
    outs = defaultdict(list)
    for j in J:
        if j['why_out']:
            outs[j['why_out'].split(' (')[0] if 'landed' not in j['why_out'] else 'it landed elsewhere'].append(f"{j['r'].get('folder')} #{j['r'].get('n')} {j['r']['kase']}")
    for k, v in outs.items():
        say(f"- {k}: {len(v)} ({', '.join(v[:12])}{' …' if len(v) > 12 else ''})")
    if not outs:
        say('None.')
    say('\n## How it ran\n')
    line = lambda xs: f'{min(xs) / 1000:.1f} / {st.median(xs) / 1000:.1f} / {max(xs) / 1000:.1f} s' if xs else 'none'
    for f in sorted({j['r']['folder'] for j in J}):
        c = [j for j in good if j['r']['folder'] == f]
        o = [j for j in c if j['r']['kase'] in ORDINARY]
        say(f"- {f}: finger on an ordinary return, after the page was shown (shortest / middle / longest): {line([j['after_return'] for j in o if j['after_return'] is not None])}; the page's longest standstill then: {line([j['stood'] for j in o if 'stood' in j])}; load of the Mac {min((j['r'].get('load') or 0 for j in c), default=0)} to {max((j['r'].get('load') or 0 for j in c), default=0)}.")
        gu = [j['guard_ms'] for j in c if 'guard_ms' in j]
        if gu:
            say(f"  The mended message let touches through for {line(gu)}; on a phone it is about 0.5 s. Touches saved only by the longer time here: {sum(1 for j in c if j.get('saved_by_slow'))}.")
        h = [j['r']['helper'] for j in J if j['r']['folder'] == f and j['r'].get('helper')]
        if h:
            say(f"  Graphics process ended in {sum(1 for x in h if any(isinstance(t, int) for t in x.get('ended', [])))} of {len(h)} tries.")
        miss = sum(1 for j in J if j['r']['folder'] == f and j['r'].get('instead'))
        if miss:
            say(f'  {miss} trials were played the second way, because no graphics process was found.')
    return '\n'.join(p) + '\n', J


def self_test():
    """One made-up trial per rule."""
    def t(kase='back', build='as-it-is', top="Let's go!", inert=False, at=5600, late=10, sent=5100, msgs=(), pic=(), still=(), vis=(('hidden', 100), ('shown', 5000)), after=None, second=None, x=100, ids=('p', 'p'), types=('pointerdown', 'click'), guard=(), scene=None, go=True):
        m = lambda a: [[q[0], q[1] + 10 ** 12, *q[2:]] for q in a]
        a = dict(id=ids[1], hash='#/level/x', card='none', saved=2, **{}); a.update(after or {})
        return dict(kase=kase, build=build, level=20, t0=10 ** 12, sent=10 ** 12 + sent, at=dict(x=100, y=100), how='tap', pageBefore='p', movesBefore=2, load=5, after=a, **({'second': second} if second else {}),
                    log=dict(id=ids[0], hash=a['hash'], ev=[dict(type=k, at=10 ** 12 + at, late=late, x=x, y=100, on=top, top=top, goInert=inert, goThere=go, title=top.startswith('MESSAGE')) for k in types], msgs=m(msgs), inert=[], guard=m(guard), pic=m(pic), vis=m(vis), still=[[p + 10 ** 12, q + 10 ** 12] for p, q in still], scene=scene))
    def on_click(r, top):
        r['log']['ev'][1].update(top=top, on=top, at=r['log']['ev'][1]['at'] + 60)
        return r
    lost = dict(sceneDrawn=True, sceneMs=60000, sceneHiddenMs=5000, lost=True, hidden=False)
    swamp, away = dict(lost, sceneDrawn=False, sceneMs=30000, sceneHiddenMs=0, lost=False), dict(lost, sceneDrawn=False, sceneMs=36000, sceneHiddenMs=30000, lost=False)
    ALL = 'MESSAGE "All levels"'
    stay = dict(after=dict(card='up'), second=dict(worked=True))
    closed = dict(after=dict(hash='#/', saved=0))
    T = [  # what it is, the trial, left out (part of its reason) or lost (part), overloaded, message's reason
        ('fine', t(), None, None, False, None),
        ('level closed after a clean return', t(top=ALL, msgs=[['up', 5400, lost]], pic=[['lost', 5050, 1]], **closed), None, 'took it: THE LEVEL CLOSED', False, 'picture lost'),
        ('dead card', t(inert=True, msgs=[['up', 5100, lost], ['gone', 5500, None]], **stay), None, 'dead ([inert])', False, 'picture lost'),
        ('unexplained', t(**stay), None, 'NOT EXPLAINED', False, None),
        ('plain sight', t(kase='page-gone', vis=(), top=ALL, msgs=[['up', 3000, lost]], **closed), 'plain sight', None, False, None),
        ('page dated the finger late, the sending says it came before', t(kase='page-before', vis=(), top=ALL, sent=1000, at=5600, late=5, msgs=[['up', 4800, lost]], **closed), None, 'took it: THE LEVEL CLOSED', False, 'picture lost'),
        ('overloaded return', t(top=ALL, at=5600, late=4000, msgs=[['up', 9500, swamp]], still=[[5100, 9500]], **stay), None, 'took it: nothing', True, 'no scene in 30 s on screen: OVERLOADED MAC'),
        ('left while loading', t(kase='loading', ids=('q', 'q'), top=ALL, msgs=[['up', 5300, away]], scene=dict(drawn=0), **closed), None, 'took it: THE LEVEL CLOSED', False, 'no scene in 30 s, part of them away'),
        ('drawn before leaving', t(kase='loading', ids=('q', 'q'), scene=dict(drawn=10 ** 12 + 50, ms=900, hiddenMs=0)), 'drawn before', None, False, None),
        ('no touch', t(types=()), 'no touch', None, False, None),
        ('cancelled', t(types=('pointerdown', 'pointercancel'), **stay), 'cancelled', None, False, None),
        ('elsewhere', t(x=140), 'elsewhere', None, False, None),
        ('page replaced', t(ids=('z', 'z')), 'replaced', None, False, None),
        ('no card yet', t(go=False), 'no card', None, False, None),
        ('standstill only while away', t(still=[[200, 5010]]), None, None, False, None),
        ('moves gone', t(after=dict(saved=0)), None, 'moves are gone', False, None),
        ('mended: the message is there and lets it through', t(kase='page-comes', build='mended', vis=(), sent=1000, at=1500, msgs=[['up', 1300, lost]], guard=[['lets touches through', 1300], ['takes touches', 2100]]), None, None, False, 'picture lost'),
        ('ordinary, message in plain sight', t(top=ALL, sent=8000, at=8500, msgs=[['up', 7600, lost]], pic=[['lost', 5050, 1]], **closed), 'plain sight', None, False, None),
        ('pressed the message in plain sight, its click fell on the card', on_click(t(kase='page-gone', vis=(), top=ALL, msgs=[['up', 3000, lost], ['gone', 5650, None]], **stay), "Let's go!"), 'plain sight', None, False, None),
        ('the message came between the finger and its click', on_click(t(kase='page-comes', vis=(), msgs=[['up', 5650, lost]], **closed), ALL), None, 'took it: THE LEVEL CLOSED', False, 'picture lost'),
        ('stopped', dict(kase='back', build='as-it-is', stopped='x'), 'stopped', None, False, None),
    ]
    wrong = 0
    for name, r, out, lo, over, reason in T:
        j = judge(r, 480)
        ok = (out is None) == (j['why_out'] is None) and (not out or out in j['why_out']) and (out or ((lo is None) == (j['lost'] is None) and (not lo or lo in j['lost']) and bool(j['over']) == over and j['reason'] == reason))
        wrong += not ok
        print('ok   ' if ok else 'WRONG', name, '' if ok else {k: v for k, v in j.items() if k != 'r'})
    print(f'{len(T) - wrong} of {len(T)} right')
    sys.exit(bool(wrong))


if __name__ == '__main__':
    if sys.argv[1:] == ['--self-test']:
        self_test()
    print(report(sys.argv[1:])[0], end='')
