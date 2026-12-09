/**
 * TEST ONLY (branch test/l5-labels-app-49qUD, never for merging). Level 5's name labels touched right after a
 * crossing, and while one still plays, inside the app in the simulator: the same two checks as
 * e2e/tests/level-5-labels-after-crossing.spec.ts (pull request 215), with a real touch through XCTest in place of
 * Chromium's raw touch events.
 *
 * Each crossing is played through the debug hook (as the browser test does). A watcher in the page finds the moment
 * the label stands still (all four labels for two drawn frames once the walk's time has passed, for "after"; that
 * one label for two drawn frames from a set time, for "in lock"), and the run touches the label's middle at once.
 * In the app a touch costs a script call and an XCTest call, so it lands later than in Chromium: each record says,
 * by the page's own clock, how long after the crossing began the finger came down and whether the game was still
 * locked then. Reads only, bar the crossings and restarts made through the debug hook.
 *
 * Verdicts per touch: the finger came down on that label (reached), and that explorer, alone, was picked within 10 s
 * (picked). "nobody" is a touch after which nobody was picked.
 */
import { sleep, type Backend, type FakePage } from './fake-page';

const NAMES: Record<string, string> = { pip: 'Pip', juno: 'Juno', bram: 'Bram', mo: 'Grandpa Mo' };
const MIN: Record<string, number> = { pip: 1, juno: 2, bram: 5, mo: 10 };
const spoken = (e: string) => `${NAMES[e]}, ${MIN[e]} ${MIN[e] === 1 ? 'minute' : 'minutes'}`;
const ALL = ['pip', 'juno', 'bram', 'mo'].map(spoken);
type Move = { walkers: string[] };
/** How long the scene draws a crossing (Scene.tsx): a step to the bridge, the walk at the slower one's pace, a step off. */
const crossingMs = (m: Move) => 450 + 800 + Math.max(...m.walkers.map((w) => MIN[w])) * 170 + 450;

export interface LabelTouch {
  check: 'after' | 'in lock';
  rep: number;
  crossing: number;
  walkers: string;
  who: string;
  /** Ms after the crossing began, by the page's clock: label found still, finger down, game free again. */
  stillMs: number | null;
  downMs: number | null;
  freeMs: number | null;
  lockedAtTouch: boolean | null;
  /** The label the finger came down on (its spoken name), else the element's tag. */
  reached: string | null;
  picked: string[];
  verdict: 'right' | 'nobody' | 'WRONG' | 'NO TOUCH SEEN' | 'run missed (label moved on)';
  /** Whether the finger came down inside that label's drawing as it was at that moment (false: the label had moved on). */
  onDrawing: boolean | null;
  /** Every press, lift and click of this touch, and any click the page's click guard held off. */
  events: any[];
  sendMs: number;
}

/** Installed once: every press, lift and click in the page, and clicks the click guard stops (as card-play's probe5). */
const REC = `() => {
  const w = window;
  const lit = () => Array.from(document.querySelectorAll('button[aria-pressed="true"]')).map((b) => b.getAttribute('aria-label') || '').filter((n) => / minutes?$/.test(n)).map((n) => n.split(',')[0]);
  // Where each label's drawing was when a finger came down: a touch that missed a label that had moved on is the run's miss, not the game's.
  const boxes = () => Object.fromEntries(Array.from(document.querySelectorAll('button[aria-label$=" minute"] > div, button[aria-label$=" minutes"] > div')).map((d) => { const r = d.getBoundingClientRect(); return [d.parentElement.getAttribute('aria-label').split(',')[0], [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]]; }));
  if (!w.__l5) {
    w.__l5 = [];
    const stopNow = Event.prototype.stopImmediatePropagation;
    Event.prototype.stopImmediatePropagation = function () {
      const e = this;
      if (e.type === 'click' && w.__l5) {
        const el = e.target;
        const b = el && el.closest ? el.closest('button[aria-label]') : null;
        w.__l5.push({ type: 'click-held', at: Math.round(performance.now()), x: Math.round(e.clientX), y: Math.round(e.clientY), on: el ? el.tagName : '?', label: b ? b.getAttribute('aria-label') : null, detail: e.detail, ptype: e.pointerType, id: e.pointerId, busy: !!w.__riddle.getState().busy, lit: lit() });
      }
      return stopNow.call(this);
    };
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) {
      window.addEventListener(type, (e) => {
        const el = e.target;
        const b = el && el.closest ? el.closest('button[aria-label]') : null;
        w.__l5.push({ type, at: Math.round(performance.now()), x: Math.round(e.clientX), y: Math.round(e.clientY), on: el ? el.tagName : '?', label: b ? b.getAttribute('aria-label') : null, detail: e.detail, ptype: e.pointerType, id: e.pointerId, busy: !!w.__riddle.getState().busy, lit: lit(), boxes: type === 'pointerdown' ? boxes() : undefined });
      }, true);
    }
  }
  w.__l5.length = 0;
  return true;
}`;

/** Plays a crossing through the debug hook once the game is free; returns the page's time it began. */
const PLAY = `(m) => {
  const w = window;
  const s = w.__riddle.getState();
  if (s.busy) return null;
  const at = performance.now();
  w.__freeAt = null;
  const stop = w.__riddle.subscribe((now) => { if (!now.busy) { w.__freeAt = performance.now(); stop(); } });
  w.__l5.length = 0;
  s.play(m);
  return at;
}`;

/**
 * Starts a watcher, on the page's own frames: once \`from\` ms have passed since \`since\`, and the labels in \`watch\`
 * have stood in one place for two drawn frames, it writes the middle of \`name\`'s label to window.__l5at.
 */
const WATCH = `(a) => {
  const w = window;
  w.__l5at = null;
  let key = '', frames = 0;
  const tick = () => {
    if (performance.now() >= a.since + a.from) {
      const boxes = a.watch.map((n) => { const d = document.querySelector('button[aria-label="' + n + '"] > div'); return d ? d.getBoundingClientRect() : null; });
      if (boxes.every((r) => r && r.width > 0)) {
        const k = JSON.stringify(boxes.map((r) => [Math.round(r.x), Math.round(r.y)]));
        if (k !== key) { key = k; frames = 1; } else if (++frames >= 2) {
          const r = document.querySelector('button[aria-label="' + a.name + '"] > div').getBoundingClientRect();
          w.__l5at = { x: r.x + r.width / 2, y: r.y + r.height / 2, at: performance.now() };
          return;
        }
      }
    }
    if (performance.now() < a.since + 30000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return true;
}`;

/** The explorers picked, by their labels (other switches, like Sound, are left out). */
const PICKED = `() => Array.from(document.querySelectorAll('button[aria-pressed="true"]')).map((b) => b.getAttribute('aria-label') || '').filter((n) => ${JSON.stringify(ALL)}.includes(n)).map((n) => n.split(',')[0])`;

export async function labels5(c: { page: FakePage; backend: Backend; log(s: string): void; waitIdle(page: FakePage, timeout?: number): Promise<void> }, reps: number, lockReps: number) {
  const { page, backend, log } = c;
  const out: LabelTouch[] = [];
  await backend.exec(REC);

  const restart = async () => {
    await c.waitIdle(page);
    await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
    await sleep(2500);
    await c.waitIdle(page);
    await sleep(800);
  };

  const one = async (check: LabelTouch['check'], rep: number, crossing: number, move: Move, who: string, from: number, watchAll: boolean) => {
    await c.waitIdle(page);
    await sleep(300);
    let since: number | null = null;
    for (let i = 0; i < 50 && since === null; i++) {
      since = await backend.exec<number | null>(PLAY, move);
      if (since === null) await sleep(100);
    }
    if (since === null) throw new Error('the game stayed busy; no crossing played');
    await backend.exec(WATCH, { since, from, name: spoken(who), watch: watchAll ? ALL : [spoken(who)] });
    let at: { x: number; y: number; at: number } | null = null;
    const end = Date.now() + 30_000;
    while (!at && Date.now() < end) {
      at = await backend.exec<{ x: number; y: number; at: number } | null>('() => window.__l5at');
      if (!at) await sleep(40);
    }
    if (!at) throw new Error(`${NAMES[who]}'s label never stood still`);
    const t0 = Date.now();
    await backend.tap(at.x, at.y);
    const sendMs = Date.now() - t0;
    let picked: string[] = [];
    const pend = Date.now() + 10_000;
    for (;;) {
      picked = await backend.exec<string[]>(PICKED);
      if (picked.length || Date.now() > pend) break;
      await sleep(150);
    }
    // Let a held tap or a late second pick show, then read everything once more.
    await c.waitIdle(page);
    await sleep(1200);
    picked = await backend.exec<string[]>(PICKED);
    const r = await backend.exec<{ events: any[]; free: number | null }>('() => ({ events: window.__l5.slice(), free: window.__freeAt })');
    const down = r.events.find((e) => e.type === 'pointerdown');
    const box: number[] | undefined = down?.boxes?.[NAMES[who]];
    const onDrawing = box ? down.x >= box[0] && down.x <= box[0] + box[2] && down.y >= box[1] && down.y <= box[1] + box[3] : null;
    const rec: LabelTouch = {
      check, rep, crossing, walkers: move.walkers.map((w) => NAMES[w]).join(' and '), who: NAMES[who],
      stillMs: Math.round(at.at - since), downMs: down ? Math.round(down.at - since) : null, freeMs: r.free == null ? null : Math.round(r.free - since),
      onDrawing, lockedAtTouch: down ? down.busy : null, reached: down ? down.label ?? down.on : null, picked,
      verdict: !down ? 'NO TOUCH SEEN' : picked.length === 1 && picked[0] === NAMES[who] ? 'right' : onDrawing === false ? 'run missed (label moved on)' : picked.length === 0 ? 'nobody' : 'WRONG',
      events: r.events.map((e) => ({ ...e, at: Math.round(e.at - since!) })), sendMs,
    };
    out.push(rec);
    log(`L05 labels ${check} rep ${rep} crossing ${crossing} (${rec.walkers}, ${crossingMs(move)} ms): ${NAMES[who]}'s label still at ${rec.stillMs} ms, finger down at ${rec.downMs} ms (${rec.lockedAtTouch ? 'game locked' : 'game free'}), game free at ${rec.freeMs} ms; reached ${rec.reached} (${rec.onDrawing === false ? 'OFF the label as drawn then' : 'on the label as drawn then'}); picked ${JSON.stringify(picked)}: ${rec.verdict}; touch call ${sendMs} ms; events ${JSON.stringify(rec.events)}`);
  };

  // Check 1, "after": each crossing of a win, then the label of an explorer on the torch's side once it is over.
  const after: [Move, string][] = [
    [{ walkers: ['pip', 'juno'] }, 'pip'],
    [{ walkers: ['pip'] }, 'pip'],
    [{ walkers: ['bram', 'mo'] }, 'mo'],
    [{ walkers: ['juno'] }, 'juno'],
  ];
  for (let rep = 1; rep <= reps; rep++) {
    await restart();
    for (const [i, [move, who]] of after.entries()) {
      try {
        await one('after', rep, i + 1, move, who, crossingMs(move), true);
      } catch (e) {
        log(`L05 labels after rep ${rep} crossing ${i + 1} stopped: ${String(e).slice(0, 400)}`);
        break;
      }
    }
  }
  // Check 2, "in lock": Pip's label the moment his walk is over; Bram's while Pip walks back to him; Juno's while
  // Bram and Grandpa Mo walk over to her (from 600 ms on, once that label stands still).
  const lock: [Move, string, number][] = [
    [{ walkers: ['pip', 'juno'] }, 'pip', crossingMs({ walkers: ['pip', 'juno'] })],
    [{ walkers: ['pip'] }, 'bram', 600],
    [{ walkers: ['bram', 'mo'] }, 'juno', 600],
  ];
  for (let rep = 1; rep <= lockReps; rep++) {
    await restart();
    for (const [i, [move, who, from]] of lock.entries()) {
      try {
        // Pip's label right after his walk: all four labels still, as in "after" (one label can pause a frame before the rest settle).
        await one('in lock', rep, i + 1, move, who, from, i === 0);
      } catch (e) {
        log(`L05 labels in lock rep ${rep} crossing ${i + 1} stopped: ${String(e).slice(0, 400)}`);
        break;
      }
    }
  }
  await restart();
  const tally = (check: string) => {
    const t = out.filter((r) => r.check === check);
    const n = (v: string) => t.filter((r) => r.verdict === v).length;
    return `${t.length} touches: right ${n('right')}, nobody ${n('nobody')}, WRONG ${n('WRONG')}, no touch seen ${n('NO TOUCH SEEN')}, run missed (label moved on) ${n('run missed (label moved on)')}; reached the label ${t.filter((r) => r.reached === spoken(Object.keys(NAMES).find((k) => NAMES[k] === r.who)!)).length}; finger down while locked ${t.filter((r) => r.lockedAtTouch).length}; off the label as drawn then ${t.filter((r) => r.onDrawing === false).length}`;
  };
  log(`L05 labels after: ${tally('after')}`);
  log(`L05 labels in lock: ${tally('in lock')}`);
  return out;
}
