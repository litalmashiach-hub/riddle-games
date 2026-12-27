/**
 * TEST ONLY (branches test/final-head-app-Xbrtx and test/level5-one-tap-PXyhH, never for merging). The card screens of the launch head, played by
 * real touches in the app: the loss card (Undo, then Restart) before the level is won, and the win card's
 * "Play again" followed by a whole second win by taps. "Let's go!" and "Next level" are touched by run.ts itself.
 *
 * After each touch on a card's button the run waits, then reads the session through the debug hook (read only):
 * the card must be gone after one touch (else the touch was LOST), the moves must stand where the button puts them
 * (a move more is a STRAY or DOUBLED touch, one fewer than wanted is a doubled Undo), and nothing more may follow
 * while the run sits still. A listener writes down every finger put down, with its own time stamp, so the log
 * shows what the page got.
 */
import { lossPath } from '../loss-paths';
import type { LevelCase } from '../levels';
import { PLAYERS } from '../taps/players';
import { TapFault, type Taps } from '../taps/harness';
import { sleep, type Backend, type FakePage } from './fake-page';

export interface CardTouch {
  level: number;
  /** "loss card: Undo", "loss card: Restart", "win card: Play again". */
  card: string;
  /** The card's words and its buttons, in their order on the screen, before the touch. */
  before: { title: string | null; buttons: string[]; moves: number; kind: string };
  /** How many touches the button took (1 is right; more means a touch was lost). */
  touches: number;
  /** Seconds from the touch until the card was gone. */
  goneAfter: number | null;
  after: { moves: number; kind: string; busy: boolean; cardUp: boolean };
  /** The same, read again after the run sat still for a while. */
  later: { moves: number; kind: string; cardUp: boolean };
  want: { moves: number; kind: string };
  verdict: 'right' | 'LOST' | 'STRAY' | 'WRONG';
  note?: string;
  /** Fingers put down that the page saw, from the touch on the button until the later read. */
  downs: { type?: string; ms: number; stamp: number; target: string; card: boolean; moves: number }[];
  shot?: string;
}

export interface Play {
  made: number;
  of: number;
  touches: number;
  fault: string | null;
}

interface Ctx {
  page: FakePage;
  backend: Backend;
  log(s: string): void;
  look(level: number, moment: string): Promise<string>;
  makeTaps(level: LevelCase): Taps;
  waitIdle(page: FakePage, timeout?: number): Promise<void>;
  waitCameraStill(page: FakePage, quietMs?: number, timeout?: number): Promise<void>;
}

const nn = (n: number) => String(n).padStart(2, '0');

/** Reads only: each finger put down, with its own time stamp and the moves at that moment. */
const LISTEN = `() => {
  const w = window;
  if (!w.__cpDowns) {
    w.__cpDowns = [];
    // TEST ONLY (RQjHp): the lift, a cancel and the click are written down too, so a touch that did nothing shows why.
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) {
      document.addEventListener(type, (e) => {
        const s = w.__riddle && w.__riddle.getState();
        w.__cpDowns.push({ type, at: performance.now(), stamp: e.timeStamp, target: (e.target && e.target.tagName) || '?', card: !!document.querySelector('[role=dialog]'), moves: s ? s.moves.length : -1 });
      }, true);
    }
  }
  w.__cpDowns.length = 0;
  w.__cpT0 = performance.now();
  return true;
}`;
const DOWNS = `() => (window.__cpDowns || []).map((d) => ({ type: d.type, ms: Math.round(d.at - window.__cpT0), stamp: Math.round(d.stamp - window.__cpT0), target: d.target, card: d.card, moves: d.moves }))`;
const NOW = `() => { const s = window.__riddle.getState(); const d = document.querySelector('[role=dialog]'); return { moves: s.moves.length, kind: s.status.kind, busy: !!s.busy, cardUp: !!d && d.getBoundingClientRect().width > 0 }; }`;
const CARD = `() => {
  const d = document.querySelector('[role=dialog]');
  if (!d) return { title: null, buttons: [] };
  const h = d.querySelector('h1,h2,h3');
  const buttons = Array.from(d.querySelectorAll('button')).filter((b) => b.getBoundingClientRect().width > 0)
    .map((b) => ({ name: (b.getAttribute('aria-label') || b.textContent || '').trim(), r: b.getBoundingClientRect() }))
    .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).map((b) => b.name);
  return { title: h ? h.textContent.trim() : null, buttons };
}`;

export function cardPlay(c: Ctx) {
  const { page, backend, log } = c;

  /** Plays `moves` by taps from the move numbered `from` (0 = a fresh level, with the player's setup). */
  const playByTaps = async (level: LevelCase, moves: unknown[], taps: Taps, opts: { from?: number; lastNoWait?: boolean } = {}): Promise<Play> => {
    const player = PLAYERS[level.id];
    const from = opts.from ?? 0;
    let made = from;
    try {
      if (!player) throw new TapFault('no-response', 1, 'no real-tap player for this level');
      if (!from) await player.setup?.(taps);
      for (let i = from; i < moves.length; i++) {
        const move = moves[i];
        taps.step = i + 1;
        const before = await taps.snapshot();
        if (before.moves.length !== i) throw new TapFault('wrong-move', i + 1, `${before.moves.length} moves made before step ${i + 1}`);
        await player.move(taps, move, before.state, i);
        try {
          await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 30_000 });
        } catch {
          throw new TapFault('no-move', i + 1, `no move followed the touches for ${JSON.stringify(move)}. Last touch: ${taps.lastTouch()}`);
        }
        const after = await page.evaluate(
          ([prev, want]) => {
            const s = (window as any).__riddle.getState();
            const ru = s.level.rules;
            return { count: s.moves.length, played: s.moves[s.moves.length - 1], same: ru.key(s.history[s.history.length - 1]) === ru.key(ru.apply(prev, want)) };
          },
          [before.state, move] as const,
        );
        if (after.count !== i + 1 || !after.same) throw new TapFault('wrong-move', i + 1, `aimed at ${JSON.stringify(move)}, the game played ${JSON.stringify(after.played)}. Last touch: ${taps.lastTouch()}`);
        made = i + 1;
        if (i < moves.length - 1 || !opts.lastNoWait) await c.waitIdle(page);
      }
      return { made, of: moves.length, touches: taps.log.length, fault: null };
    } catch (e) {
      if (!(e instanceof TapFault)) throw e;
      const events = await page.evaluate(() => (window as any).__appEvents?.slice(-40) ?? null).catch((x: unknown) => String(x));
      log(`card-play: tap fault in ${level.id} at step ${e.step} (${e.kind}): ${e.detail}; page events before it: ${JSON.stringify(events)}`);
      return { made, of: moves.length, touches: taps.log.length, fault: `${e.kind} at step ${e.step}: ${e.detail}` };
    }
  };

  /** One touch on a card's button, and what followed. Touched again (at most twice more) if the card stays up. */
  const touchCardButton = async (level: LevelCase, card: string, name: string, want: { moves: number; kind: string }, shotName: string): Promise<CardTouch> => {
    const head = await backend.exec<{ title: string | null; buttons: string[] }>(CARD);
    const s0 = await backend.exec<{ moves: number; kind: string }>(NOW);
    await backend.exec(LISTEN);
    const button = page.locator('[role=dialog]').getByRole('button', { name });
    let touches = 0;
    let goneAfter: number | null = null;
    const t0 = Date.now();
    for (let n = 1; n <= 3 && goneAfter === null; n++) {
      touches = n;
      const at = Date.now();
      await button.tap();
      log(`L${nn(level.number)} ${card}: touch ${n} on "${name}" sent (${Date.now() - at} ms)`);
      try {
        await page.waitForFunction(() => { const d = document.querySelector('[role=dialog]'); return !d || d.getBoundingClientRect().width === 0; }, undefined, { timeout: 20_000 });
        goneAfter = (Date.now() - t0) / 1000;
      } catch {
        log(`L${nn(level.number)} ${card}: card still up 20 s after touch ${n} on "${name}"`);
      }
    }
    await c.waitIdle(page).catch(() => undefined);
    await sleep(1500);
    const after = await backend.exec<CardTouch['after']>(NOW);
    // Sit still: a touch that the page kept back, or a click that comes late, would show now.
    await sleep(4000);
    const later = await backend.exec<CardTouch['later']>(NOW);
    const downs = await backend.exec<CardTouch['downs']>(DOWNS);
    const shot = await c.look(level.number, shotName);
    let verdict: CardTouch['verdict'] = 'right';
    let note: string | undefined;
    if (goneAfter === null || touches > 1) {
      verdict = 'LOST';
      note = goneAfter === null ? `the card stayed up after ${touches} touches` : `the card left only at touch ${touches}`;
    } else if (later.moves > want.moves || after.moves > want.moves) {
      verdict = 'STRAY';
      note = `${Math.max(later.moves, after.moves) - want.moves} move(s) more than the button gives`;
    } else if (after.moves !== want.moves || later.moves !== want.moves || after.kind !== want.kind || later.kind !== want.kind || later.cardUp) {
      verdict = 'WRONG';
      note = `wanted ${JSON.stringify(want)}, got ${JSON.stringify(after)} then ${JSON.stringify(later)}`;
    }
    const r: CardTouch = { level: level.number, card, before: { ...head, moves: s0.moves, kind: s0.kind }, touches, goneAfter, after, later, want, verdict, note, downs, shot };
    log(`L${nn(level.number)} ${card}: ${verdict}${note ? ` (${note})` : ''}; card ${JSON.stringify(head)}; ${s0.moves} moves before, ${after.moves} after, ${later.moves} later; fingers seen ${JSON.stringify(downs)}`);
    return r;
  };

  /**
   * Before the win: lose by taps, Undo on the loss card, lose again by the same last move, Restart on the loss card.
   * Only for a level whose shortest loss is at most `maxMoves` moves. The level is left fresh, with no move made.
   */
  const lossRound = async (level: LevelCase, rules: any, maxMoves = 6) => {
    const path = lossPath(rules);
    const o: any = { level: level.number, path, touches: [] as CardTouch[] };
    if (!path || path.length > maxMoves) {
      o.skipped = path ? `the shortest loss is ${path.length} moves` : 'this level cannot be lost';
      log(`L${nn(level.number)} loss round: skipped, ${o.skipped}`);
      return o;
    }
    const taps = c.makeTaps(level);
    o.lose1 = await playByTaps(level, path, taps, { lastNoWait: true });
    log(`L${nn(level.number)} loss round: lost by taps in ${path.length} move(s): ${o.lose1.fault ? `TAP FAULT ${o.lose1.fault}` : 'yes'}`);
    if (o.lose1.fault) return o;
    await page.getByRole('heading', { name: 'Oh no!' }).waitFor({ state: 'visible', timeout: 90_000 });
    await sleep(2500);
    o.touches.push(await touchCardButton(level, 'loss card', 'Undo', { moves: path.length - 1, kind: 'playing' }, 'loss-card-after-undo'));
    // The first touch after Undo: the losing move again, by taps.
    o.lose2 = await playByTaps(level, path, taps, { from: path.length - 1, lastNoWait: true });
    log(`L${nn(level.number)} loss round: the first move after Undo, by taps: ${o.lose2.fault ? `TAP FAULT ${o.lose2.fault}` : 'counted'}`);
    if (o.lose2.fault) return o;
    await page.getByRole('heading', { name: 'Oh no!' }).waitFor({ state: 'visible', timeout: 90_000 });
    await sleep(2500);
    o.lossCardShot = await c.look(level.number, 'loss-card');
    o.touches.push(await touchCardButton(level, 'loss card', 'Restart', { moves: 0, kind: 'playing' }, 'loss-card-after-restart'));
    await c.waitCameraStill(page).catch(() => undefined);
    o.touchCount = taps.log.length;
    return o;
  };

  /** On the win card: "Play again" by a touch, then the whole level won again by taps. The win card is left up. */
  const againRound = async (level: LevelCase) => {
    const o: any = { level: level.number, touches: [] as CardTouch[] };
    o.touches.push(await touchCardButton(level, 'win card', 'Play again', { moves: 0, kind: 'playing' }, 'after-play-again'));
    await c.waitCameraStill(page).catch(() => undefined);
    const taps = c.makeTaps(level);
    o.replay = await playByTaps(level, level.moves, taps, { lastNoWait: true });
    log(`L${nn(level.number)} replay after "Play again": ${o.replay.fault ? `TAP FAULT ${o.replay.fault}` : 'won by taps'} (${o.replay.made} of ${o.replay.of} moves by taps, ${o.replay.touches} touches)`);
    if (!o.replay.fault) {
      await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
      await sleep(2500);
      o.winCardShot = await c.look(level.number, 'win-card-again');
      o.card = await backend.exec(CARD);
    }
    return o;
  };

  /**
   * Level 5 only (TEST ONLY): its shortest loss (Pip and Grandpa Mo cross, then the same two are picked to come
   * back) played by taps `tries` times from a fresh start, with every press, lift and click written down: where it
   * landed, on what (the label button it is in, if any), and which explorers' labels were lit just before and
   * 150 ms after. A picture after each touch of the second move. The level is started over through the debug hook.
   */
  const probe5 = async (level: LevelCase, rules: any, tries: number) => {
    const out: any[] = [];
    const path = lossPath(rules)!;
    const REC = `() => {
      const w = window;
      const lit = () => Array.from(document.querySelectorAll('button[aria-pressed="true"]')).map((b) => (b.getAttribute('aria-label') || '').split(',')[0]);
      if (!w.__p5) {
        w.__p5 = [];
        // A click that the page's click guard holds off never reaches the listeners below (it stops it on the
        // window, first): it is written down here, as "click-held", when the guard stops it.
        const stopNow = Event.prototype.stopImmediatePropagation;
        Event.prototype.stopImmediatePropagation = function () {
          const e = this;
          if (e.type === 'click' && w.__p5) {
            const el = e.target;
            const b = el && el.closest ? el.closest('button') : null;
            w.__p5.push({ type: 'click-held', ts: Math.round(e.timeStamp), x: Math.round(e.clientX), y: Math.round(e.clientY), on: el ? el.tagName : '?', inButton: b ? b.getAttribute('aria-label') : null, detail: e.detail, ptype: e.pointerType, id: e.pointerId, litBefore: lit(), litAfter: null, moves: w.__riddle.getState().moves.length });
          }
          return stopNow.call(this);
        };
        for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) {
          document.addEventListener(type, (e) => {
            const el = e.target;
            const b = el && el.closest ? el.closest('button') : null;
            const rec = { type, ts: Math.round(e.timeStamp), x: Math.round(e.clientX), y: Math.round(e.clientY), on: el ? el.tagName : '?', inButton: b ? b.getAttribute('aria-label') : null, detail: e.detail, ptype: e.pointerType, id: e.pointerId, litBefore: lit(), litAfter: null, moves: w.__riddle.getState().moves.length };
            w.__p5.push(rec);
            setTimeout(() => { rec.litAfter = lit(); }, 150);
          }, true);
        }
      }
      w.__p5.length = 0;
      return true;
    }`;
    for (let t = 1; t <= tries; t++) {
      await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
      await sleep(2500);
      await c.waitIdle(page);
      await c.waitCameraStill(page).catch(() => undefined);
      await backend.exec(REC);
      const taps = c.makeTaps(level);
      const got = await playByTaps(level, path, taps, { lastNoWait: true });
      await sleep(1500);
      const events = await backend.exec<any[]>('() => window.__p5.slice()');
      const now = await backend.exec<any>(NOW);
      const shot = await c.look(level.number, `probe5-try-${t}-end`);
      const lost = await page.evaluate(() => (window as any).__riddle.getState().status.kind);
      const r = { try: t, play: got, status: lost, now, events, touches: taps.log.map((x: any) => ({ what: x.what, at: x.at, onTop: x.onTop })), shot };
      out.push(r);
      log(`L05 probe try ${t}: ${got.fault ? `TAP FAULT ${got.fault}` : `lost as planned (${got.made} of ${got.of} moves by taps)`}; status ${lost}; touches ${JSON.stringify(r.touches)}; events ${JSON.stringify(events)}`);
    }
    await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
    await sleep(2500);
    await c.waitIdle(page);
    return out;
  };

  return { lossRound, againRound, playByTaps, probe5 };
}
