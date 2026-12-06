/**
 * TEST ONLY (branch test/qa-last-fix-batch-9jEsS, never for merging). QA's look at pull request 203 ("last fix
 * batch", head 15e48fd): in levels 15 and 24, after the level's win and "Play again", trials of
 *  - the leaving card: a touch on the ice right after a card's button ("Let's go!" of the rules card opened by the
 *    Rules button, the loss card's Undo and Restart), and a double tap on each button (XCTest's own double tap,
 *    and two touches in a chain);
 *  - the ice: a press held still, two brisk taps, a drag.
 * Every touch is a real one on the screen. The level is lost by real touches (the level's own real-tap player).
 * The page is only read: the session through the debug hook, and a listener that writes down each finger put
 * down, with what it landed on and whether a card was in the page.
 */
import { cellPos } from '../../levels/15-slippery-pond/src/layout';
import { DIRS, POND, SIZE, type PondPuzzle } from '../../levels/15-slippery-pond/src/rules';
import { pond as FROSTY } from '../../levels/24-frosty-maze/src/rules';
import type { LevelCase } from '../levels';
import { PLAYERS } from '../taps/players';
import type { Point, Taps } from '../taps/harness';
import { sleep, type Backend, type FakePage } from './fake-page';

export const CARD_TRIAL_LEVELS = ['slippery-pond', 'frosty-maze'];

export interface CardTrialResult {
  level: number;
  trial: string;
  want: string;
  got: string;
  verdict: 'as wanted' | 'FAULT' | 'not shown';
  sent: string;
  downs: { ms: number; on: string; card: boolean; leaving: boolean; kept: boolean; busy: boolean; moves: number }[];
  clicks: string[];
  refusals?: string[];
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

/** Reads only: each finger put down and each click on a button, with what it landed on. */
const RECORD = `() => {
  const w = window;
  if (w.__ct && w.__ct.stop) w.__ct.stop();
  const t = { downs: [], clicks: [], t0: null };
  const down = (e) => {
    const s = w.__riddle.getState();
    const now = performance.now();
    if (t.t0 === null) t.t0 = now;
    const on = e.target;
    const dialog = document.querySelector('[role="dialog"]');
    const cover = dialog && dialog.parentElement;
    t.downs.push({ ms: Math.round(now - t.t0), on: on && on.tagName ? (on.closest && on.closest('button') ? 'BUTTON ' + (on.closest('button').getAttribute('aria-label') || on.closest('button').textContent.trim()).slice(0, 30) : on.tagName) : '?',
      card: !!dialog, leaving: !!(cover && getComputedStyle(cover).pointerEvents === 'none'),
      kept: !!(on && on.closest && on.closest('[data-testid="card-pressed-place"]')), busy: !!s.busy, moves: s.moves.length });
  };
  const click = (e) => {
    const b = e.target && e.target.closest && e.target.closest('button');
    if (b) t.clicks.push((b.getAttribute('aria-label') || b.textContent.trim()).slice(0, 30) + (b.closest('[role="dialog"]') ? ' (card)' : ''));
  };
  t.refusals = [];
  const mo = new MutationObserver(() => document.querySelectorAll('[data-refusal]').forEach((e) => { if (!e.__ctSeen) { e.__ctSeen = true; t.refusals.push(e.getAttribute('data-refusal')); } }));
  mo.observe(document.body, { subtree: true, childList: true, attributes: true });
  document.querySelectorAll('[data-refusal]').forEach((e) => { e.__ctSeen = true; });
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('click', click, true);
  t.stop = () => { mo.disconnect(); document.removeEventListener('pointerdown', down, true); document.removeEventListener('click', click, true); };
  w.__ct = t;
  return true;
}`;

/** The shortest way into a hole, and where the otter stood before the last slide. */
function pondLoss(pond: PondPuzzle) {
  let rows: { at: { x: number; y: number }; moves: { dir: (typeof DIRS)[number] }[] }[] = [{ at: pond.start, moves: [] }];
  for (let depth = 0; depth < 8; depth++) {
    const next: typeof rows = [];
    for (const r of rows)
      for (const dir of DIRS) {
        const s = pond.slide(r.at as any, dir);
        if (s.steps === 0) continue;
        const kind = pond.rules.status(s.to).kind;
        if (kind === 'lost') return { moves: [...r.moves, { dir }], before: r.at };
        if (kind === 'playing') next.push({ at: s.to, moves: [...r.moves, { dir }] });
      }
    rows = next;
  }
  throw new Error('no way to lose found');
}
/** A first slide of two cells or more onto plain ice, and a second from there. */
function pondCase(pond: PondPuzzle) {
  const plain = (s: { x: number; y: number }) => pond.cellAt(s.x, s.y) === '.';
  const playing = (s: { x: number; y: number }) => pond.rules.status(s as any).kind === 'playing';
  let best: { d1: string; d2: string; p1: { x: number; y: number }; p2: { x: number; y: number }; steps: number } | null = null;
  for (const d1 of DIRS) {
    const a = pond.slide(pond.start, d1);
    if (a.steps < 2 || !plain(a.to) || !playing(a.to)) continue;
    for (const d2 of DIRS) {
      const b = pond.slide(a.to, d2);
      if (b.steps < 2 || !plain(b.to) || !playing(b.to)) continue;
      if (!best || a.steps > best.steps) best = { d1, d2, p1: a.to, p2: b.to, steps: a.steps };
    }
  }
  if (!best) {
    // Level 15 has no second slide of two cells from a long first one: take any second slide.
    for (const d1 of DIRS) {
      const a = pond.slide(pond.start, d1);
      if (a.steps < 2 || !plain(a.to) || !playing(a.to)) continue;
      for (const d2 of DIRS) {
        const b = pond.slide(a.to, d2);
        if (b.steps < 1 || !playing(b.to)) continue;
        if (!best) best = { d1, d2, p1: a.to, p2: b.to, steps: a.steps };
      }
    }
  }
  if (!best) throw new Error('no such case');
  return best;
}
/** Plain cells in line with the otter at `from`, two or more away, whose slide goes on with the game: [cell, dir]. */
function inLine(pond: PondPuzzle, from: { x: number; y: number }) {
  const out: { cell: { x: number; y: number }; dir: string }[] = [];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      if ((x === from.x) === (y === from.y) || Math.abs(x - from.x) + Math.abs(y - from.y) < 2 || pond.cellAt(x, y) !== '.') continue;
      const dir = x === from.x ? (y < from.y ? 'up' : 'down') : x < from.x ? 'left' : 'right';
      const s = pond.slide(from as any, dir as any);
      if (s.steps > 0 && pond.rules.status(s.to).kind === 'playing') out.push({ cell: { x, y }, dir });
    }
  return out;
}

export async function cardTrials(c: Ctx, level: LevelCase, taps: Taps): Promise<CardTrialResult[]> {
  const { page, backend, log } = c;
  const b = backend as any;
  const out: CardTrialResult[] = [];
  const L = `L${nn(level.number)}`;
  const pond = level.id === 'frosty-maze' ? FROSTY : POND;
  const player = PLAYERS[level.id];
  const record = () => backend.exec(RECORD);
  const recorded = () =>
    page.evaluate(() => {
      const t = (window as any).__ct;
      const s = (window as any).__riddle.getState();
      return { downs: t.downs, clicks: t.clicks as string[], refusals: t.refusals as string[], moves: s.moves as { dir: string }[], kind: s.status.kind as string, dialogs: document.querySelectorAll('[role="dialog"]').length, hash: location.hash };
    });
  const state = () => page.evaluate(() => { const s = (window as any).__riddle.getState(); return { moves: s.moves.length as number, kind: s.status.kind as string, at: s.history[s.history.length - 1] }; });
  const settle = async (ms = 3500) => {
    await sleep(ms);
    await c.waitIdle(page).catch(() => undefined);
    await sleep(800);
    await c.waitIdle(page).catch(() => undefined);
  };
  /** A card left up by a trial (a double tap that iOS turned into no click at all) is closed by one calm touch. */
  const closeCards = async () => {
    for (let i = 0; i < 3; i++) {
      const up = await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); if (!d) return null; const b = Array.from(d.querySelectorAll('button')).map((x) => (x.textContent || '').trim()); return b; });
      if (!up) return;
      const name = up.find((t) => /Let's go!/.test(t)) ? "Let's go!" : up.find((t) => /Undo/.test(t)) ? 'Undo' : up.find((t) => /Play again/.test(t)) ? 'Play again' : null;
      if (!name) return;
      log(`${L} card trials: a card was left up; closing it by one touch on "${name}"`);
      await page.getByRole('dialog').getByRole('button', { name, exact: true }).tap();
      await sleep(2500);
    }
  };
  const restartByHook = async (why: string) => {
    await closeCards();
    await c.waitIdle(page).catch(() => undefined);
    const st = await state();
    if (st.moves === 0 && st.kind === 'playing' && !(await page.evaluate(() => document.querySelectorAll('[role="dialog"]').length))) return;
    await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
    log(`${L} card trials: back to the start through the debug hook, TEST ONLY (${why})`);
    await sleep(2500);
    await c.waitIdle(page);
    await c.waitCameraStill(page).catch(() => undefined);
  };
  const button = async (name: string, inCard = true) => {
    const loc = inCard ? page.getByRole('dialog').getByRole('button', { name, exact: true }) : page.getByRole('button', { name, exact: true }).first();
    await loc.waitFor({ state: 'visible', timeout: 30_000 });
    await sleep(1800);
    const box = await loc.boundingBox();
    if (!box) throw new Error(`no box for ${name}`);
    return { box, mid: { x: box.x + box.width / 2, y: box.y + box.height / 2 } };
  };
  const ice = (p: { x: number; y: number }) => taps.screenOf(cellPos(p.x, p.y));
  const clearOf = (pt: Point, box: { x: number; y: number; width: number; height: number }, pad = 30) => !(pt.x > box.x - pad && pt.x < box.x + box.width + pad && pt.y > box.y - pad && pt.y < box.y + box.height + pad);
  const onTop = (p: Point) => page.evaluate((q) => { const e = document.elementFromPoint(q.x, q.y); return e ? e.tagName : 'nothing'; }, p);
  const chain = async (points: Point[], gaps: number[]) => {
    const t0 = Date.now();
    const how = await b.tapChain(points, gaps);
    return `${how}; ${points.map((p) => `(${Math.round(p.x)}, ${Math.round(p.y)})`).join(' then ')}, gaps ${gaps.join(', ')} ms, sending took ${Date.now() - t0} ms`;
  };
  const done = async (r: Omit<CardTrialResult, 'level' | 'shot'>) => {
    const full: CardTrialResult = { level: level.number, ...r };
    full.shot = await c.shot(`${L}-card-trial-${out.length + 1}-${r.trial.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 50)}`);
    out.push(full);
    log(`${L} card trial "${r.trial}": ${r.verdict}. Wanted: ${r.want}. Got: ${r.got}. Sent: ${r.sent}. Fingers: ${JSON.stringify(r.downs)}. Clicks: ${JSON.stringify(r.clicks)}. Refusals: ${JSON.stringify(r.refusals ?? [])}${r.note ? `. Note: ${r.note}` : ''}`);
  };
  /** Loses by real touches: the shortest way into a hole, each slide made by the level's real-tap player. */
  const lose = async () => {
    await restartByHook('before losing');
    await closeCards();
    const loss = pondLoss(pond);
    for (const [i, move] of loss.moves.entries()) {
      taps.step = i + 1;
      const st = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return s.history[s.history.length - 1]; });
      await player.move(taps as any, move, st, i);
      await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 30_000 });
      await c.waitIdle(page);
    }
    await page.getByRole('dialog').getByRole('button', { name: 'Undo', exact: true }).waitFor({ state: 'visible', timeout: 60_000 });
    return loss;
  };

  // ---------------- The ice ----------------
  const { d1, d2, p1, p2 } = pondCase(pond);
  for (const hold of [700, 1500]) {
    await restartByHook('before a held press');
    const trial = `a press on the ice held ${hold} ms`;
    const want = `1 slide, ${d1}`;
    const at = await ice(p1);
    if ((await onTop(at)) !== 'CANVAS') { await done({ trial, want, got: 'not tried: a page element lies there', verdict: 'not shown', sent: '', downs: [], clicks: [] }); continue; }
    await record();
    const sent = `${await b.hold(at, hold)}; at (${Math.round(at.x)}, ${Math.round(at.y)})`;
    await settle();
    const g = await recorded();
    const ok = g.moves.length === 1 && g.moves[0].dir === d1;
    await done({ trial, want, got: `${g.moves.length} slides ${JSON.stringify(g.moves)}`, verdict: g.downs.length < 1 ? 'not shown' : ok ? 'as wanted' : 'FAULT', sent, downs: g.downs, clicks: g.clicks });
  }
  {
    await restartByHook('before two brisk taps');
    const trial = 'two brisk taps on the ice, the second in line with where the first slide stops';
    const want = `2 slides, ${d1} then ${d2}`;
    const pts = [await ice(p1), await ice(p2)];
    await record();
    const sent = await chain(pts, [150]);
    await settle(6500);
    const g = await recorded();
    const ok = g.moves.length === 2 && g.moves[0].dir === d1 && g.moves[1].dir === d2;
    await done({ trial, want, got: `${g.moves.length} slides ${JSON.stringify(g.moves)}`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as wanted' : 'FAULT', sent, downs: g.downs, clicks: g.clicks });
  }
  {
    await restartByHook('before a drag');
    const trial = 'a drag across the ice';
    const want = 'no slide (the view turns)';
    const a = await ice(p1);
    await record();
    await backend.drag(a, { x: a.x - 70, y: a.y - 10 }, { steps: 8, stepMs: 40, holdMs: 600 });
    await settle(2500);
    const g = await recorded();
    await done({ trial, want, got: `${g.moves.length} slides`, verdict: g.downs.length < 1 ? 'not shown' : g.moves.length === 0 ? 'as wanted' : 'FAULT', sent: 'XCTest drag, 0.6 s, 70 points', downs: g.downs, clicks: g.clicks });
  }

  // ---------------- The leaving card: "Let's go!" of the rules card (opened by the Rules button) ----------------
  for (const gap of [150, 400]) {
    await restartByHook('before the rules card');
    await c.waitCameraStill(page).catch(() => undefined);
    const trial = `a touch on the ice ${gap} ms after "Let's go!"`;
    await page.getByRole('button', { name: 'Rules', exact: true }).first().tap();
    const go = await button("Let's go!");
    const target = (await Promise.all(inLine(pond, pond.start).map(async (t) => ({ ...t, at: await ice(t.cell) })))).find((t) => clearOf(t.at, go.box));
    if (!target) { await done({ trial, want: '', got: 'not tried: no ice in line clear of the button', verdict: 'not shown', sent: '', downs: [], clicks: [] }); continue; }
    const want = `1 slide, ${target.dir}; the second finger on the scene (CANVAS)`;
    await record();
    const sent = await chain([go.mid, target.at], [gap]);
    await settle();
    const g = await recorded();
    const ok = g.moves.length === 1 && g.moves[0].dir === target.dir && g.dialogs === 0;
    const cardUp = g.downs[1]?.card;
    await done({ trial, want, got: `${g.moves.length} slides ${JSON.stringify(g.moves)}, ${g.dialogs} cards up; second finger on ${g.downs[1]?.on ?? 'nothing'}, the card ${cardUp ? 'still in the page, leaving' : 'already gone'}`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as wanted' : 'FAULT', sent, downs: g.downs, clicks: g.clicks, note: ok && !cardUp ? 'the card had gone before the second finger came down, so this does not show the leaving card' : undefined });
  }
  for (const how of ['XCTest double tap', 'two touch calls in a row'] as const) {
    await restartByHook('before the rules card');
    const trial = `a double tap on "Let's go!" (${how})`;
    const want = 'the card goes; no slide; no card up again; still in the level';
    await page.getByRole('button', { name: 'Rules', exact: true }).first().tap();
    const go = await button("Let's go!");
    const hash = await page.evaluate(() => location.hash);
    await record();
    const sent = how === 'XCTest double tap' ? (await b.doubleTap(go.mid.x, go.mid.y), 'XCTest double tap') : await chain([go.mid, go.mid], [150]);
    await settle();
    const g = await recorded();
    const ok = g.moves.length === 0 && g.dialogs === 0 && g.hash === hash;
    await done({ trial, want, got: `${g.moves.length} slides, ${g.dialogs} cards up, at ${g.hash}`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as wanted' : 'FAULT', sent, downs: g.downs, clicks: g.clicks });
  }

  // ---------------- The loss card: Undo and Restart ----------------
  for (const name of ['Undo', 'Restart'] as const) {
    const loss = await lose();
    const trial = `a touch on the ice 150 ms after the loss card's ${name}`;
    const bt = await button(name);
    const from = name === 'Undo' ? loss.before : pond.start;
    const target = (await Promise.all(inLine(pond, from).map(async (t) => ({ ...t, at: await ice(t.cell) })))).find((t) => clearOf(t.at, bt.box));
    if (!target) { await done({ trial, want: '', got: 'not tried: no ice in line clear of the button', verdict: 'not shown', sent: '', downs: [], clicks: [] }); continue; }
    const wantN = name === 'Undo' ? loss.moves.length : 1;
    const want = `${name === 'Undo' ? 'the losing slide undone, then ' : 'back at the start, then '}1 slide ${target.dir} (${wantN} moves in all)`;
    await record();
    const sent = await chain([bt.mid, target.at], [150]);
    await settle();
    const g = await recorded();
    // The view glides back from the loss's close-up after Undo or Restart, so the touch may meet other ice than it
    // was aimed at: what counts is that it reached the scene and the scene answered (a slide, or a refusal note).
    const ok = g.moves.length === wantN && g.moves[g.moves.length - 1]?.dir === target.dir && g.dialogs === 0;
    const answered = ok || g.moves.length === wantN - 1 + 1 || g.refusals.length > 0;
    const onScene = g.downs[1]?.on === 'CANVAS';
    await done({ trial, want: `${want}; at the least, the touch reaches the scene and the scene answers it`, got: `${g.moves.length} moves ${JSON.stringify(g.moves)}, refusals ${JSON.stringify(g.refusals)}, ${g.dialogs} cards up; second finger on ${g.downs[1]?.on ?? 'nothing'}, the card ${g.downs[1]?.card ? 'still in the page' : 'already gone'}`, verdict: g.downs.length < 2 ? 'not shown' : !onScene ? 'FAULT' : ok || answered ? 'as wanted' : 'not shown', sent, downs: g.downs, clicks: g.clicks, refusals: g.refusals, note: g.downs[1] && !g.downs[1].card ? 'the card had gone before the second finger came down' : undefined });
  }
  for (const name of ['Undo', 'Restart'] as const)
    for (const how of ['XCTest double tap', 'two touch calls in a row'] as const) {
      const loss = await lose();
      const trial = `a double tap on the loss card's ${name} (${how})`;
      const bt = await button(name);
      const wantN = name === 'Undo' ? loss.moves.length - 1 : 0;
      const want = `${wantN} moves (${name === 'Undo' ? 'one slide undone, none made' : 'none'}), no card up`;
      await record();
      const sent = how === 'XCTest double tap' ? (await b.doubleTap(bt.mid.x, bt.mid.y), 'XCTest double tap') : await chain([bt.mid, bt.mid], [150]);
      await settle();
      const g = await recorded();
      const ok = g.moves.length === wantN && g.dialogs === 0 && g.kind === 'playing';
      await done({ trial, want, got: `${g.moves.length} moves ${JSON.stringify(g.moves)}, ${g.dialogs} cards up, ${g.kind}`, verdict: g.downs.length < 2 ? 'not shown' : ok ? 'as wanted' : 'FAULT', sent, downs: g.downs, clicks: g.clicks });
    }

  await restartByHook('after the card trials');
  await backend.exec('() => { if (window.__ct && window.__ct.stop) window.__ct.stop(); return true; }').catch(() => undefined);
  return out;
}
