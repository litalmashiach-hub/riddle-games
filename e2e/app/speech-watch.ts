/**
 * TEST ONLY (branch test/ipad-words-fix-7cde2d0-5DM4Z, never for merging). Watches every speech bubble, name tag and
 * label on the scene while the iPad app is played by taps, to judge pull request 210 ("speech bubbles and name tags
 * never meet"). It only reads the page.
 *
 * In the page, every 120 ms: each speech bubble once it has popped in ([data-speech] with no running animation), each
 * word drawn over the scene (drei's labels: text inside the canvas's own box, other than the bubbles), and the top
 * bar's panels, buttons and the torch clock. For every pair it keeps the smallest gap seen (negative = they overlap),
 * when, in which level and state, and whether a card lay over them at that moment. A bubble that leaves the screen is
 * noted too. A new set of bubbles is queued, so the run takes a picture of it.
 *
 * In the run: a loop asks the page for new sets about every 0.7 s and takes a picture of each (at most `perLevel`),
 * with the page's own measure at that moment beside it in speech-watch.json.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep, type Backend } from './fake-page';

export const SPEECH_SAMPLER = `() => {
  const w = window;
  if (w.__sw) return true;
  const prevBox = new WeakMap();
  const sw = (w.__sw = { meet: {}, off: {}, q: [], samples: 0, withSpeech: 0, lastSet: '', t0: performance.now(), errors: 0, lastError: null });
  const shownBox = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const st = getComputedStyle(n);
      if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.15) return null;
      if (n.classList && n.classList.contains('sr-only')) return null;
    }
    return r;
  };
  const words = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
  /** The drawn chip a label sits in: the nearest box with a background, up to the label's own root. */
  const chip = (el, root) => {
    for (let n = el; n && n !== root.parentElement; n = n.parentElement) {
      const st = getComputedStyle(n);
      if ((st.backgroundColor && st.backgroundColor !== 'rgba(0, 0, 0, 0)' && st.backgroundColor !== 'transparent') || (st.borderStyle !== 'none' && parseFloat(st.borderWidth) > 0)) return n;
      if (n === root) break;
    }
    return el;
  };
  /** True when the element stands where it stood at the last look (a label slides to its place after a move). */
  const still = (el, r) => {
    const k = Math.round(r.left * 2) + ',' + Math.round(r.top * 2) + ',' + Math.round(r.width * 2) + ',' + Math.round(r.height * 2);
    const was = prevBox.get(el);
    prevBox.set(el, k);
    return was === k;
  };
  const gapOf = (a, b) => Math.max(Math.max(a.left, b.left) - Math.min(a.right, b.right), Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
  const R = (r) => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
  const now = () => {
    const s = w.__riddle && w.__riddle.getState ? w.__riddle.getState() : null;
    const level = s && s.level ? s.level.id : location.hash;
    const state = s ? s.status.kind + ' ' + s.moves.length : '-';
    const canvas = document.querySelector('canvas');
    // drei draws each label in a box of its own beside the canvas's own box, inside react-three-fiber's outer box.
    const scene = canvas && canvas.parentElement ? canvas.parentElement.parentElement : null;
    const dialogs = Array.from(document.querySelectorAll('[role=dialog], [role=alertdialog]')).map((d) => shownBox(d)).filter(Boolean);
    const speech = [];
    const popping = [];
    for (const el of document.querySelectorAll('[data-speech]')) {
      const r = shownBox(el);
      if (!r) continue;
      (el.getAnimations().length === 0 ? speech : popping).push({ k: 'speech "' + words(el) + '"', r, el, rest: still(el, r) });
    }
    const labels = [];
    if (scene) {
      for (const root of scene.children) {
        if (root.contains(canvas)) continue;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const seen = new Set();
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
          if (!(t.textContent || '').trim()) continue;
          const el = t.parentElement;
          if (!el || el.closest('[data-speech], style, script')) continue;
          const c = chip(el, root);
          if (seen.has(c)) continue;
          seen.add(c);
          const r = shownBox(c);
          if (r) labels.push({ k: 'label "' + words(c) + '"', r, el: c, rest: still(c, r) });
        }
      }
    }
    const hud = [];
    for (const el of document.querySelectorAll('[data-hud-panel], [data-testid="torch-clock"], button, [role=switch]')) {
      if (scene && scene.contains(el)) continue;
      if (el.closest('[role=dialog], [role=alertdialog]')) continue;
      const r = shownBox(el);
      if (!r || r.width < 8 || r.height < 8) continue;
      hud.push({ k: (el.matches('[data-testid="torch-clock"]') ? 'torch clock' : el.matches('[data-hud-panel]') ? 'top bar panel' : 'button') + ' "' + words(el) + '"', r, el });
    }
    return { level, state, dialogs, speech, popping, labels, hud };
  };
  const covered = (r, dialogs) => dialogs.some((d) => gapOf(r, d) < 0);
  const note = (kind, a, b, g, n) => {
    const key = n.level + ' | ' + kind + ' | ' + a.k + ' ~ ' + b.k;
    const t = Math.round(performance.now() - sw.t0);
    const cov = covered(a.r, n.dialogs) || covered(b.r, n.dialogs);
    const m = sw.meet[key] || (sw.meet[key] = { level: n.level, kind, a: a.k, b: b.k, minGap: 1e9, n: 0, nTouching: 0, nTouchingUncovered: 0, first: t, last: t, states: [], worst: null });
    m.n++;
    const rest = a.rest !== false && b.rest !== false;
    if (rest) {
      if (m.minGapRest === undefined || g < m.minGapRest) { m.minGapRest = Math.round(g * 10) / 10; m.worstRest = { t, state: n.state, covered: cov, a: R(a.r), b: R(b.r) }; }
      if (g < 1 && !cov) m.nTouchingRestUncovered = (m.nTouchingRestUncovered || 0) + 1;
    }
    m.last = t;
    if (g < 1) {
      m.nTouching++;
      if (!cov) {
        // The first look at which these two touch in view: a picture now.
        if (!m.nTouchingUncovered) sw.q.push({ t, level: n.level, state: n.state, set: 'TOUCH ' + a.k + ' ~ ' + b.k, touch: true });
        m.nTouchingUncovered++;
      }
    }
    if (m.states.length < 6 && !m.states.includes(n.state)) m.states.push(n.state);
    if (g < m.minGap) { m.minGap = Math.round(g * 10) / 10; m.worst = { t, state: n.state, covered: cov, a: R(a.r), b: R(b.r), screen: [innerWidth, innerHeight] }; }
  };
  const look = () => {
    sw.samples++;
    const n = now();
    if (n.speech.length || n.popping.length) sw.withSpeech++;
    const set = n.speech.map((x) => x.k).sort().join(' + ');
    if (set && set !== sw.lastSet) sw.q.push({ t: Math.round(performance.now() - sw.t0), level: n.level, state: n.state, set });
    sw.lastSet = set;
    // Pairs worth keeping: anything within 12 px, so a near miss shows too.
    const pairs = (kind, xs, ys, same) => {
      for (let i = 0; i < xs.length; i++)
        for (let j = same ? i + 1 : 0; j < ys.length; j++) {
          const a = xs[i], b = ys[j];
          if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const g = gapOf(a.r, b.r);
          if (g < 12) note(kind, a, b, g, n);
        }
    };
    pairs('speech-speech', n.speech, n.speech, true);
    pairs('speech-label', n.speech, n.labels, false);
    pairs('speech-topbar', n.speech, n.hud, false);
    pairs('label-label', n.labels, n.labels, true);
    pairs('label-topbar', n.labels, n.hud, false);
    for (const a of n.speech) {
      const r = a.r;
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) {
        const key = n.level + ' | ' + a.k;
        const o = sw.off[key] || (sw.off[key] = { level: n.level, what: a.k, n: 0, worst: R(r), state: n.state, screen: [innerWidth, innerHeight] });
        o.n++;
      }
    }
  };
  sw.measure = () => {
    const n = now();
    const pick = (xs) => xs.map((x) => ({ k: x.k, box: R(x.r) }));
    return { level: n.level, state: n.state, screen: [innerWidth, innerHeight], cards: n.dialogs.map(R), speech: pick(n.speech), popping: pick(n.popping), labels: pick(n.labels), topbar: pick(n.hud) };
  };
  sw.timer = setInterval(() => {
    try { look(); } catch (e) { sw.errors++; sw.lastError = String(e).slice(0, 300); }
  }, 120);
  return true;
}`;

export interface SpeechWatch {
  setLevel(label: string): void;
  stop(): Promise<void>;
  /** Writes what the page has gathered so far into speech-watch.json (the page's record is lost at a reload: kept here). */
  save(): Promise<void>;
}

export function startSpeechWatch(o: { backend: Backend; out: string; log(s: string): void; shot(name: string): Promise<string>; perLevel?: number }): SpeechWatch {
  const { backend, out, log } = o;
  const perLevel = o.perLevel ?? 14;
  let label = 'start';
  let running = true;
  const shots: any[] = [];
  const perLabel: Record<string, number> = {};
  /** What earlier pages gathered, before a reload or a relaunch cleared their record. */
  const kept: { meet: Record<string, any>; off: Record<string, any>; samples: number; withSpeech: number; errors: number; lastError: string | null } = { meet: {}, off: {}, samples: 0, withSpeech: 0, errors: 0, lastError: null };
  let pageT0 = -1;
  const merge = (page: any) => {
    const meet = { ...kept.meet };
    for (const [k, m] of Object.entries<any>(page?.meet ?? {})) {
      const was = meet[k];
      if (!was) meet[k] = m;
      else meet[k] = { ...was, minGapRest: Math.min(was.minGapRest ?? 1e9, m.minGapRest ?? 1e9), worstRest: (m.minGapRest ?? 1e9) < (was.minGapRest ?? 1e9) ? m.worstRest : was.worstRest, nTouchingRestUncovered: (was.nTouchingRestUncovered ?? 0) + (m.nTouchingRestUncovered ?? 0), n: was.n + m.n, nTouching: was.nTouching + m.nTouching, nTouchingUncovered: was.nTouchingUncovered + m.nTouchingUncovered, minGap: Math.min(was.minGap, m.minGap), worst: m.minGap < was.minGap ? m.worst : was.worst, states: Array.from(new Set([...was.states, ...m.states])).slice(0, 8) };
    }
    const off = { ...kept.off };
    for (const [k, v] of Object.entries<any>(page?.off ?? {})) off[k] = off[k] ? { ...off[k], n: off[k].n + v.n } : v;
    return { meet, off, samples: kept.samples + (page?.samples ?? 0), withSpeech: kept.withSpeech + (page?.withSpeech ?? 0), errors: kept.errors + (page?.errors ?? 0), lastError: page?.lastError ?? kept.lastError };
  };
  let last: any = null;
  const read = async () => {
    await backend.exec(SPEECH_SAMPLER);
    const r = await backend.exec<any>('() => { const s = window.__sw; const q = s.q.splice(0); return { t0: s.t0, q, meet: s.meet, off: s.off, samples: s.samples, withSpeech: s.withSpeech, errors: s.errors, lastError: s.lastError }; }');
    if (pageT0 !== -1 && r.t0 !== pageT0 && last) {
      // A new page: keep what the old one had gathered.
      const m = merge(last);
      Object.assign(kept, m);
    }
    pageT0 = r.t0;
    last = r;
    return r;
  };
  const save = async () => {
    const all = merge(last);
    const meets = Object.values<any>(all.meet).sort((a, b) => a.minGap - b.minGap);
    writeFileSync(join(out, 'speech-watch.json'), JSON.stringify({ samples: all.samples, samplesWithSpeech: all.withSpeech, errors: all.errors, lastError: all.lastError, touching: meets.filter((m) => m.nTouching > 0), near: meets.filter((m) => m.nTouching === 0), offScreen: Object.values(all.off), shots }, null, 1));
  };
  const loop = (async () => {
    let n = 0;
    while (running) {
      try {
        const r = await read();
        const sets = r.q.filter((x: any) => x.set);
        if (sets.length) {
          // A touch first, else the newest set of bubbles: the picture at once, while it is up.
          const s = sets.find((x: any) => x.touch) ?? sets[sets.length - 1];
          const k = (perLabel[label] = (perLabel[label] ?? 0) + 1);
          if (k <= perLevel) {
            const measure = await backend.exec<any>('() => window.__sw.measure()').catch((e) => ({ error: String(e).slice(0, 200) }));
            const file = await o.shot(`${label}-speech-${String(k).padStart(2, '0')}${s.touch ? '-touch' : ''}`);
            shots.push({ label, file, queued: s, measure, between: sets.length });
            log(`speech watch: ${label}: picture ${k}: ${s.set} (${s.state}); measured ${JSON.stringify(measure).slice(0, 900)}`);
          }
        }
        if (++n % 15 === 0) await save();
      } catch (e) {
        // A reload or a relaunch: the next round installs the watch again.
        if (!/no web view|script link/i.test(String(e))) log(`speech watch: ${String(e).slice(0, 200)}`);
        await sleep(1500);
      }
      await sleep(400);
    }
  })();
  return {
    setLevel(l: string) {
      label = l;
    },
    async save() {
      await save();
    },
    async stop() {
      running = false;
      await loop;
      try {
        await read();
      } catch {
        /* the record so far is kept */
      }
      await save();
      const all = merge(last);
      const touching = Object.values<any>(all.meet).filter((m) => m.nTouchingUncovered > 0);
      log(`speech watch: ${all.samples} looks, ${all.withSpeech} with speech, ${shots.length} pictures; pairs that touched in view: ${touching.length}: ${JSON.stringify(touching.map((m) => `${m.level}: ${m.kind}: ${m.a} ~ ${m.b} (min gap ${m.minGap}, ${m.nTouchingUncovered} looks; at rest: min gap ${m.minGapRest ?? '-'}, ${m.nTouchingRestUncovered ?? 0} looks)`)).slice(0, 4000)}`);
    },
  };
}
