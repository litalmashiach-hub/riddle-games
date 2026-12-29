/**
 * TEST ONLY (branch test/qa-final-app-play-WmX1G, never for merging). Tap trials of the final app play, in levels
 * 1, 5, 12, 17 and 24, made after the level's win, on its "Play again": that two quick touches in a row each count,
 * and that a touch made while a piece moves does what the level's rules say (packages/fx/src/heldTaps.tsx: it is
 * held, and acted on when the move is over, by the scene's own handler).
 *
 * Every touch is a real one on the screen. The touches of one trial are sent as one chain with fixed gaps, so the
 * second comes quickly whatever the test machine's own pace is (one touch call takes about a second there). The
 * run's scripts only read: the session through the debug hook, the page's words, and a listener that writes down,
 * for each finger put down, the time and whether a move was animating.
 */
import { slot as slot5 } from '../../levels/05-bridge-and-torch/src/layout';
import { cellPos } from '../../levels/15-slippery-pond/src/layout';
import { DIRS, SIZE, type PondPuzzle } from '../../levels/15-slippery-pond/src/rules';
import { LAYOUT as MIRRORS } from '../../levels/17-moonbeam-mirrors/src/rules';
import { pond as FROSTY } from '../../levels/24-frosty-maze/src/rules';
import type { LevelCase } from '../levels';
import type { Point, Taps, Vec3 } from '../taps/harness';
import { sleep, type Backend, type FakePage } from './fake-page';

export const TRIAL_LEVELS = ['wolf-two-sheep', 'bridge-and-torch', 'twelve-coins', 'moonbeam-mirrors', 'frosty-maze'];

export interface TrialResult {
  level: number;
  trial: string;
  /** What the level's rules say should follow. */
  want: string;
  /** What followed. */
  got: string;
  /** 'as the rules say', 'FAULT', or 'not shown' (the case did not come up, so the try proves nothing). */
  verdict: 'as the rules say' | 'FAULT' | 'not shown';
  /** How the touches were sent, and how long the sending took. */
  sent: string;
  /** Each finger put down, as the page saw it: ms since the first, whether a move was animating, moves made. */
  downs: { ms: number; busy: boolean; moves: number; on: string; x: number; y: number }[];
  /** The page's words that the trial watches, each time they changed. */
  words: string[];
  refusals: string[];
  tries: number;
  shot?: string;
  note?: string;
}

interface Ctx {
  page: FakePage;
  backend: Backend;
  log(s: string): void;
  shot(name: string): Promise<string>;
  waitIdle(page: FakePage, timeout?: number): Promise<void>;
  waitCameraStill(page: FakePage, quietMs?: number, timeout?: number): Promise<void>;
}

const nn = (n: number) => String(n).padStart(2, '0');

/** Reads only: writes down each finger put down, the watched words whenever they change, and each refusal note. */
const RECORD = `(sampler) => {
  const w = window;
  if (w.__tt && w.__tt.stop) w.__tt.stop();
  const t = { downs: [], words: [], refusals: [], t0: null };
  const read = sampler ? new Function('return (' + sampler + ')()') : null;
  const sample = () => {
    try {
      if (read) { const v = String(read()); if (t.words[t.words.length - 1] !== v) t.words.push(v); }
      document.querySelectorAll('[data-refusal]').forEach((e) => { if (!e.__ttSeen) { e.__ttSeen = true; t.refusals.push(e.getAttribute('data-refusal')); } });
    } catch (e) { t.words.push('sampler error: ' + e); }
  };
  const down = (e) => {
    const s = w.__riddle.getState();
    const now = performance.now();
    if (t.t0 === null) t.t0 = now;
    t.downs.push({ ms: Math.round(now - t.t0), busy: !!s.busy, moves: s.moves.length, on: e.target && e.target.tagName ? e.target.tagName : '?', x: Math.round(e.clientX), y: Math.round(e.clientY) });
  };
  document.addEventListener('pointerdown', down, true);
  const mo = new MutationObserver(sample);
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const iv = setInterval(sample, 50);
  t.stop = () => { document.removeEventListener('pointerdown', down, true); mo.disconnect(); clearInterval(iv); };
  w.__tt = t;
  sample();
  return true;
}`;

export async function tapTrials(c: Ctx, level: LevelCase, taps: Taps): Promise<TrialResult[]> {
  const { page, backend, log } = c;
  const out: TrialResult[] = [];
  const L = `L${nn(level.number)}`;
  // The backend tries its way of sending several touches on a clear sheet before the first trial records anything
  // (in the first Mac run that try ran inside the first trial, and its three touches stood in that trial's record).
  const b = backend as any;
  if (b.tapChain && typeof b.checkChain === 'function' && !b.chainChecked) await b.checkChain();

  const record = (sampler?: string) => backend.exec(RECORD, sampler ?? null);
  const recorded = () =>
    page.evaluate(() => {
      const t = (window as any).__tt;
      const s = (window as any).__riddle.getState();
      const r = s.level.rules;
      return { downs: t.downs as TrialResult['downs'], words: t.words as string[], refusals: t.refusals as string[], moves: s.moves as any[], busy: !!s.busy, kind: s.status.kind as string, key: r.key(s.history[s.history.length - 1]) as string };
    });
  /** Where these moves lead from the start, by the level's own rules: how many are made (none after one that ends the level) and the state's key. */
  const leadsTo = (moves: unknown[]) =>
    page.evaluate((ms) => {
      const r = (window as any).__riddle.getState().level.rules;
      let st = r.initialState;
      let n = 0;
      for (const m of ms as unknown[]) {
        st = r.apply(st, m);
        n++;
        if (r.status(st).kind !== 'playing') break;
      }
      return { n, key: r.key(st) as string };
    }, moves);
  const onTop = (p: Point) => page.evaluate((q) => { const e = document.elementFromPoint(q.x, q.y); return e ? e.tagName : 'nothing'; }, p);
  const settle = async (ms = 600) => {
    await sleep(ms);
    await c.waitIdle(page);
  };

  /** The touches of one trial, as one chain with fixed gaps. Says how they were sent. */
  const chain = async (points: Point[], gaps: number[]): Promise<string> => {
    const t0 = Date.now();
    const how = (backend as any).tapChain ? await (backend as any).tapChain(points, gaps) : 'one touch call after another';
    if (!(backend as any).tapChain) {
      for (const [i, p] of points.entries()) {
        if (i > 0) await sleep(gaps[i - 1]);
        await backend.tap(p.x, p.y);
      }
    }
    return `${how}, ${points.length} touches at ${points.map((p) => `(${Math.round(p.x)}, ${Math.round(p.y)})`).join(' ')} with gaps ${gaps.join(', ')} ms, sending took ${Date.now() - t0} ms`;
  };

  /** Back to the level's start by a touch on the game's own Restart; through the debug hook only if that can't be (said in the log). */
  const restart = async (why: string) => {
    await c.waitIdle(page).catch(() => undefined);
    const st = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return { moves: s.moves.length, future: s.future.length, kind: s.status.kind }; });
    try {
      if (st.kind !== 'playing') throw new Error(`the level is ${st.kind}`);
      if (st.moves === 0 && st.future === 0) throw new Error('no move made, so Restart is greyed out');
      await page.getByRole('button', { name: 'Restart', exact: true }).first().tap();
      await page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.moves.length === 0 && !s.busy && s.status.kind === 'playing'; }, undefined, { timeout: 20_000 });
      log(`${L} tap trials: back to the start by a touch on Restart (${why})`);
    } catch (e) {
      await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
      log(`${L} tap trials: back to the start through the debug hook, TEST ONLY (${why}; ${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
    }
    await sleep(2500);
    await c.waitIdle(page);
  };

  const done = async (r: Omit<TrialResult, 'level' | 'shot'>) => {
    const full: TrialResult = { level: level.number, ...r };
    // More fingers on the page than were sent is the test's own sending gone wrong, and proves nothing about the game.
    const sentN = Number(/(\d+) touches at/.exec(r.sent)?.[1] ?? NaN);
    if (sentN > 0 && r.downs.length > sentN) {
      full.note = `${r.note ? `${r.note}; ` : ''}the page saw ${r.downs.length} fingers for ${sentN} sent (the test's sending, not the game)${r.verdict === 'FAULT' ? '; read as not shown' : ''}`;
      if (r.verdict === 'FAULT') full.verdict = 'not shown';
      r = { ...r, verdict: full.verdict, note: full.note };
    }
    full.shot = await c.shot(`${L}-trial-${out.length + 1}-${r.trial.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 50)}`);
    out.push(full);
    log(`${L} tap trial "${r.trial}": ${r.verdict}. Wanted: ${r.want}. Got: ${r.got}. Sent: ${r.sent}. Fingers down as the page saw them: ${JSON.stringify(r.downs)}. Words: ${JSON.stringify(r.words)}. Refusals: ${JSON.stringify(r.refusals)}. Tries: ${r.tries}${r.note ? `. Note: ${r.note}` : ''}`);
  };
  /** Canvas under every point? Else the trial is not made (a page element lies there), and that is said. */
  const allOnScene = async (points: Point[], trial: string, want: string) => {
    for (const p of points) {
      const top = await onTop(p);
      if (top !== 'CANVAS') {
        await done({ trial, want, got: `not tried: the point (${Math.round(p.x)}, ${Math.round(p.y)}) lies under a page element (${top})`, verdict: 'not shown', sent: 'nothing sent', downs: [], words: [], refusals: [], tries: 0 });
        return false;
      }
    }
    return true;
  };
  const targetPoint = async (world: Vec3, within: number, what: string): Promise<Point> => {
    const t = await taps.targetNear(world, { handler: 'onClick', within });
    if (!t) throw new Error(`nothing that listens stands at ${what}`);
    return taps.middleOf(t);
  };

  // ---------------- Level 17: one tap turns a crystal; the beam takes 1.9 s to settle ----------------
  if (level.id === 'moonbeam-mirrors') {
    const [first, second] = level.moves as { mirror: number }[];
    const crystal = (m: number): Vec3 => [(MIRRORS.mirrors[m].c - 2) * 1.3, 0, (MIRRORS.mirrors[m].r - 2) * 1.3];
    const name = (m: number) => `the crystal on row ${MIRRORS.mirrors[m].r + 1}, column ${MIRRORS.mirrors[m].c + 1}`;
    const pa = await targetPoint(crystal(first.mirror), 0.6, name(first.mirror));
    const pb = await targetPoint(crystal(second.mirror), 0.6, name(second.mirror));
    {
      const trial = 'two quick taps on one crystal';
      const exp = await leadsTo([first, first]);
      const want = `${exp.n} turns of ${name(first.mirror)}: the first tap turns it, the second, made while the beam still moves, is held and turns it again`;
      if (await allOnScene([pa], trial, want)) {
        await record();
        const sent = await chain([pa, pa], [150]);
        await sleep(6500);
        await c.waitIdle(page);
        const g = await recorded();
        const ok = g.moves.length === exp.n && g.key === exp.key;
        await done({ trial, want, got: `${g.moves.length} turns ${JSON.stringify(g.moves)}`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as the rules say' : 'FAULT', sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1, note: g.downs.length < 2 ? `the page saw ${g.downs.length} of 2 fingers` : undefined });
        await restart('after the trial');
      }
    }
    {
      const trial = 'a tap on another crystal while the beam moves';
      const exp = await leadsTo([first, second]);
      const want = `${exp.n} turns, ${name(first.mirror)} then ${name(second.mirror)}: the second tap is held and acted on when the first turn is over`;
      if (await allOnScene([pa, pb], trial, want)) {
        for (let tri = 1; tri <= 3; tri++) {
          await record();
          const sent = await chain([pa, pb], [[600, 350, 900][tri - 1]]);
          await sleep(7000);
          await c.waitIdle(page);
          const g = await recorded();
          const during = g.downs.length >= 2 && g.downs[1].busy;
          const ok = g.moves.length === exp.n && g.key === exp.key;
          if (during || !ok || tri === 3) {
            await done({ trial, want, got: `${g.moves.length} turns ${JSON.stringify(g.moves)}; the second finger came down ${during ? 'while the beam moved' : 'with no move animating'}`, verdict: !ok ? 'FAULT' : during ? 'as the rules say' : 'not shown', sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: tri });
            await restart('after the trial');
            break;
          }
          await restart('the second touch missed the move; again');
        }
      }
    }
  }

  // ---------------- Level 24: a tap on the ice in line with the otter slides it there ----------------
  if (level.id === 'frosty-maze') {
    const { p1, p2, off } = pondCase(FROSTY);
    const pts = [await taps.screenOf(cellPos(p1.x, p1.y)), await taps.screenOf(cellPos(p2.x, p2.y)), await taps.screenOf(cellPos(off.x, off.y))];
    const cell = (p: { x: number; y: number }) => `column ${p.x + 1}, row ${p.y + 1}`;
    {
      const trial = 'two quick taps on the ice, the second in line with where the first slide stops';
      const want = `2 slides, ending on ${cell(p2)}: the second tap is held during the first slide and measured from where the otter stops`;
      if (await allOnScene(pts.slice(0, 2), trial, want)) {
        await record();
        const sent = await chain(pts.slice(0, 2), [150]);
        await sleep(6500);
        await c.waitIdle(page);
        const g = await recorded();
        const at = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return s.history[s.history.length - 1]; });
        const ok = g.moves.length === 2 && at.x === p2.x && at.y === p2.y;
        await done({ trial, want, got: `${g.moves.length} slides ${JSON.stringify(g.moves)}, the otter on ${cell(at)}`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as the rules say' : 'FAULT', sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1 });
        await restart('after the trial');
      }
    }
    {
      const trial = 'two taps during a slide, the second not in line';
      const want = `exactly 2 slides, ending on ${cell(p2)}: the tap on ${cell(off)} is in line with the first stop only, so it is refused ("Tap in line with the otter")`;
      if (await allOnScene(pts, trial, want)) {
        for (let tri = 1; tri <= 3; tri++) {
          await record();
          const sent = await chain(pts, [[400, 250, 600][tri - 1], 300]);
          await sleep(8000);
          await c.waitIdle(page);
          const g = await recorded();
          const at = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return s.history[s.history.length - 1]; });
          const during = g.downs.length >= 3 && g.downs[1].busy;
          const ok = g.moves.length === 2 && at.x === p2.x && at.y === p2.y;
          if (during || !ok || tri === 3) {
            await done({ trial, want, got: `${g.moves.length} slides ${JSON.stringify(g.moves)}, the otter on ${cell(at)}; the second finger came down ${during ? 'during the first slide' : 'with no slide running'}`, verdict: !ok ? 'FAULT' : during ? 'as the rules say' : 'not shown', sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: tri });
            await restart('after the trial');
            break;
          }
          await restart('the second touch missed the slide; again');
        }
      }
    }
  }

  // ---------------- Level 1: a tap puts an animal in the boat (one seat); a tap on the boat rows ----------------
  if (level.id === 'wolf-two-sheep') {
    const ROW = `() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /^Row (across|back)/.test(x.getAttribute('aria-label') || '')); return b ? b.getAttribute('aria-label') : '(no Row button)'; }`;
    const rowReads = () => backend.exec<string>(ROW);
    // The animals' places on the near bank (levels/01-wolf-two-sheep/src/Scene.tsx SLOTS, as the level's player has them).
    const wolfAt: Vec3 = [-4.1, 0, -0.3];
    const sheepAt: Vec3 = [-3.9, 0, 1.4];
    const pw = await targetPoint(wolfAt, 1.2, "the wolf's place");
    const ps = await targetPoint(sheepAt, 0.6, "a sheep's place");
    {
      const trial = 'two quick taps, the wolf then a sheep';
      const want = 'the Row button reads "with wolf", then "with sheep" (the boat has one seat, so the sheep takes the wolf\'s place), and no move is made';
      if (await allOnScene([pw, ps], trial, want)) {
        await record(ROW);
        const sent = await chain([pw, ps], [200]);
        await sleep(3500);
        const g = await recorded();
        const seq = g.words.join(' > ');
        const ok = g.moves.length === 0 && /with wolf.*with sheep$/.test(seq);
        await done({ trial, want, got: `the Row button read: ${seq}; ${g.moves.length} moves`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as the rules say' : 'FAULT', sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1 });
      }
    }
    {
      const trial = 'a tap on a sheep while the boat rows the wolf across';
      const want = '1 move (the wolf across); the tap on the sheep left behind is held, and when the boat has landed it is refused with the note "The boat is on the other side"; the Row button then reads "Row back, alone"';
      // The wolf into the boat, by one calm touch (the sheep steps out: one seat).
      await sleep(1200);
      const pw2 = await targetPoint(wolfAt, 1.2, "the wolf's place");
      await record(ROW);
      await backend.tap(pw2.x, pw2.y);
      await page.waitForFunction(() => /with wolf/.test(Array.from(document.querySelectorAll('button')).find((x) => /^Row (across|back)/.test(x.getAttribute('aria-label') || ''))?.getAttribute('aria-label') ?? ''), undefined, { timeout: 15_000 }).catch(() => undefined);
      await sleep(1500);
      const reads = await rowReads();
      if (!/with wolf/.test(reads)) {
        const g = await recorded();
        await done({ trial, want, got: `not tried: one calm tap on the wolf left the Row button reading "${reads}"`, verdict: 'FAULT', sent: 'one calm touch on the wolf', downs: g.downs, words: g.words, refusals: g.refusals, tries: 1, note: 'a single tap on the wolf did not put it in the boat' });
      } else {
        // The boat is tapped on the part of it clear of the wolf that sits in it (levels/01-wolf-two-sheep/src/Scene.tsx: the boat stands at x -1.55).
        const boat = await taps.targetNear([-1.55, 0.25, 0], { handler: 'onClick', within: 1.6 });
        const sheep = await taps.targetNear(sheepAt, { handler: 'onClick', within: 0.6 });
        if (!boat || !sheep) throw new Error('the boat or the sheep was not found');
        const pb = await taps.clearMiddleOf(boat);
        const ps2 = taps.middleOf(sheep);
        if (await allOnScene([pb, ps2], trial, want)) {
          await record(ROW);
          const sent = await chain([pb, ps2], [900]);
          await sleep(7000);
          await c.waitIdle(page);
          const g = await recorded();
          const now = await rowReads();
          const during = g.downs.length >= 2 && g.downs[1].busy;
          const rowed = g.moves.length === 1 && g.moves[0]?.passenger === 'wolf';
          const refused = g.refusals.includes('The boat is on the other side');
          const ok = rowed && refused && /Row back, alone/.test(now);
          await done({
            trial, want,
            got: `${g.moves.length} moves ${JSON.stringify(g.moves)}; refusal notes ${JSON.stringify(g.refusals)}; the Row button now reads "${now}"; the second finger came down ${during ? 'while the boat rowed' : 'with no move animating'}`,
            verdict: ok && during ? 'as the rules say' : !rowed && g.moves.length === 0 ? 'not shown' : ok ? 'not shown' : 'FAULT',
            sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1,
            note: !rowed && g.moves.length === 0 ? 'the tap on the boat did not row (it may have met the wolf in the boat: the aim of this trial, not a rule)' : undefined,
          });
        }
      }
      await restart('after the trials');
    }
  }

  // ---------------- Level 5: a tap picks an explorer (two at most); Cross sends them over ----------------
  if (level.id === 'bridge-and-torch') {
    const PICKED = `() => Array.from(document.querySelectorAll('button[aria-pressed="true"]')).map((b) => b.getAttribute('aria-label') || '').filter((n) => /minute/.test(n)).map((n) => n.split(',')[0]).join(' and ') || 'nobody'`;
    const pPip = await targetPoint(slot5('pip', 'L'), 0.1, "Pip's place");
    const pJuno = await targetPoint(slot5('juno', 'L'), 0.1, "Juno's place");
    const pBram = await targetPoint(slot5('bram', 'L'), 0.1, "Bram's place");
    let both = false;
    {
      const trial = 'two quick taps, Pip then Juno';
      const want = 'both are picked: first Pip, then Pip and Juno; no move is made';
      if (await allOnScene([pPip, pJuno], trial, want)) {
        await record(PICKED);
        const sent = await chain([pPip, pJuno], [200]);
        await sleep(3500);
        const g = await recorded();
        const seq = g.words.join(' > ');
        both = g.words[g.words.length - 1] === 'Pip and Juno';
        const ok = g.moves.length === 0 && both;
        await done({ trial, want, got: `picked, as the name tags said: ${seq}; ${g.moves.length} moves`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as the rules say' : 'FAULT', sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1 });
      }
    }
    {
      const trial = 'a tap on Bram while Pip and Juno cross';
      const want = '1 move (Pip and Juno across); the tap on Bram, left behind, is held, and when the crossing is over it is refused with the note "The torch is on the other side"; nobody is picked';
      if (!both) {
        await done({ trial, want, got: 'not tried: Pip and Juno were not both picked by the trial before', verdict: 'not shown', sent: 'nothing sent', downs: [], words: [], refusals: [], tries: 0 });
      } else {
        // Let both reach the bridgehead; Bram has not moved.
        await sleep(2000);
        const cross = page.getByRole('button', { name: /Cross/ }).filter({ hasText: '2 min' });
        const box = await cross.boundingBox();
        if (!box) throw new Error('no Cross button reading 2 min');
        const pc = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        if (await allOnScene([pBram], trial, want)) {
          await record(PICKED);
          const sent = await chain([pc, pBram], [1200]);
          await sleep(8500);
          await c.waitIdle(page);
          const g = await recorded();
          const during = g.downs.length >= 2 && g.downs[1].busy;
          const crossed = g.moves.length === 1 && JSON.stringify(g.moves[0]?.walkers) === JSON.stringify(['pip', 'juno']);
          const refused = g.refusals.includes('The torch is on the other side');
          const nobody = g.words[g.words.length - 1] === 'nobody';
          const ok = crossed && refused && nobody;
          await done({
            trial, want,
            got: `${g.moves.length} moves ${JSON.stringify(g.moves)}; refusal notes ${JSON.stringify(g.refusals)}; picked at the end: ${g.words[g.words.length - 1]}; the second finger came down ${during ? 'during the crossing' : 'with no move animating'}`,
            verdict: ok && during ? 'as the rules say' : crossed && !during ? 'not shown' : 'FAULT',
            sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1,
          });
        }
      }
      await restart('after the trials');
    }
  }

  // ---------------- Level 12: each tap on a coin moves it on: left pan, right pan, back ----------------
  if (level.id === 'twelve-coins') {
    const PANS = `() => { const p = document.querySelector('.tc-pans'); return p ? p.textContent.replace(/\\s+/g, ' ').trim() : '(no coin on a pan)'; }`;
    const pansNow = () => backend.exec<string>(PANS);
    // A coin's place on the table (levels/12-twelve-coins/src/Scene.tsx traySlot, as the level's player has it).
    const tray = (i: number): Vec3 => [((i % 6) - 2.5) * 0.8, 0.95, 1.15 + Math.floor(i / 6) * 0.72];
    const coin = (i: number) => targetPoint(tray(i), 0.3, `coin ${i + 1}'s place`);
    {
      const trial = 'two quick taps, coin 1 then coin 2';
      const want = 'both coins go to the left pan: the pans line reads "Left: 1, 2 · Right: none"';
      const pts = [await coin(0), await coin(1)];
      if (await allOnScene(pts, trial, want)) {
        await record(PANS);
        const sent = await chain(pts, [200]);
        await sleep(3000);
        const g = await recorded();
        const now = await pansNow();
        const ok = /^Left: 1, 2 · Right: none$/.test(now) && g.moves.length === 0;
        await done({ trial, want, got: `the pans line read: ${g.words.join(' > ')}`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as the rules say' : 'FAULT', sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1 });
      }
    }
    for (const i of [2, 3]) {
      const trial = `two quick taps on coin ${i + 1}`;
      const before = await pansNow();
      const want = `the coin goes to the left pan, then on to the right pan (each tap moves it on); the right pan gains coin ${i + 1}`;
      const p = await coin(i);
      if (await allOnScene([p], trial, want)) {
        await record(PANS);
        const sent = await chain([p, p], [250]);
        await sleep(3000);
        const g = await recorded();
        const now = await pansNow();
        const right = (now.split('Right:')[1] ?? '').split(',').map((s) => s.trim());
        const ok = right.includes(String(i + 1)) && g.moves.length === 0;
        await done({
          trial, want, got: `the pans line read: ${g.words.join(' > ')} (before: ${before})`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as the rules say' : 'FAULT', sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1,
          note: ok ? undefined : 'the second touch goes where the coin lay; the coin is in flight by then and its empty place must take the touch, so a miss here can be the aim of this trial as well as a lost tap',
        });
      }
    }
    {
      const trial = 'a tap on coin 12 during a weighing';
      const want = '1 move (coins 1 and 2 weighed against 3 and 4); the tap on coin 12 is held, and when the weighing is over (the pans are cleared) it puts coin 12 on the left pan: "Left: 12 · Right: none"';
      const before = await pansNow();
      const weigh = page.getByRole('button', { name: /Weigh/ });
      const box = await weigh.boundingBox();
      const p12 = await coin(11);
      if (before !== 'Left: 1, 2 · Right: 3, 4' || !box) {
        await done({ trial, want, got: `not tried: the pans read "${before}" after the trials before, not 1 and 2 against 3 and 4`, verdict: 'not shown', sent: 'nothing sent', downs: [], words: [], refusals: [], tries: 0 });
      } else if (await allOnScene([p12], trial, want)) {
        const pw = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await record(PANS);
        const sent = await chain([pw, p12], [1000]);
        await sleep(8000);
        await c.waitIdle(page);
        const g = await recorded();
        const now = await pansNow();
        const during = g.downs.length >= 2 && g.downs[1].busy;
        const m = g.moves[0];
        const weighed = g.moves.length === 1 && m?.kind === 'weigh' && [...m.left].sort().join() === '0,1' && [...m.right].sort().join() === '2,3';
        const ok = weighed && now === 'Left: 12 · Right: none';
        await done({
          trial, want,
          got: `${g.moves.length} moves ${JSON.stringify(g.moves)}; the pans line read: ${g.words.join(' > ')}; the second finger came down ${during ? 'during the weighing' : 'with no move animating'}`,
          verdict: ok && during ? 'as the rules say' : !during && (ok || g.moves.length === 0) ? 'not shown' : 'FAULT',
          sent, downs: g.downs, words: g.words, refusals: g.refusals, tries: 1,
        });
      }
      await restart('after the trials');
    }
  }

  await backend.exec('() => { if (window.__tt && window.__tt.stop) window.__tt.stop(); return true; }').catch(() => undefined);
  return out;
}

/** A first slide, a second from where it stops, and a cell in line with the first stop only. From e2e/taps/tests/quick-taps.spec.ts. */
function pondCase(pond: PondPuzzle) {
  const plain = (s: { x: number; y: number }) => pond.cellAt(s.x, s.y) === '.';
  const playing = (s: { x: number; y: number }) => pond.rules.status(s as any).kind === 'playing';
  const s0 = pond.start;
  let best: { p1: { x: number; y: number }; p2: { x: number; y: number }; off: { x: number; y: number }; steps: number } | null = null;
  for (const d1 of DIRS) {
    const a = pond.slide(s0, d1);
    if (a.steps < 2 || !plain(a.to) || !playing(a.to)) continue;
    for (const d2 of DIRS) {
      const b = pond.slide(a.to, d2);
      if (b.steps === 0 || !plain(b.to) || !playing(b.to)) continue;
      for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++) {
          const c = { x, y };
          const inLineWithP1 = (x === a.to.x) !== (y === a.to.y);
          if (!inLineWithP1 || x === b.to.x || y === b.to.y || !plain(c)) continue;
          if (!best || a.steps > best.steps) best = { p1: a.to, p2: b.to, off: c, steps: a.steps };
        }
    }
  }
  if (!best) throw new Error('no such case on this pond');
  return best;
}
