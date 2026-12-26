/**
 * TEST ONLY (task PbhDK). The app closed in the middle of a puzzle and opened again, in the seven levels where a finger
 * can make moves that the solver never lists (a pair in the other order, another like explorer, any weighing, a lone
 * firefly into an empty jar). Every move is a real touch on the scene. Two rounds for each level:
 *
 *   round "sample": two or three moves, unlisted ones wherever there is one; the app is sent Home and ended, opened again;
 *                   the whole run must be back; Undo by touch; ended (from the front) and opened again; Redo by touch;
 *                   then the level is won by taps from there.
 *   round "random": four moves drawn at random (fixed seed) from all that a finger can make, the app ended and opened
 *                   again after each; then Undo, Redo, and won by taps.
 *
 * What to play is worked out from `legalMoves` and the state only, never from `isLegal` (the fix under test), so the
 * same moves are played on a version without the fix. A failed check sets the process's exit status to 1.
 */
import { writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { levelRules } from '../loss-paths';
import { PLAYERS } from '../taps/players';
import type { Taps } from '../taps/harness';
import { solve } from '../../packages/engine/src/solver';
import { sleep, type Backend, type FakePage } from './fake-page';
import { whyNothing } from './why-nothing';

const J = JSON.stringify;
/** The same text for the same content, whatever the order of an object's keys (a run brought back lists them in another order). */
export const same = (v: unknown): string => J(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffled = <T>(xs: T[], random: () => number) => xs.map((x) => [random(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

/** What a finger can send from this state: the listed moves, and their like in other orders or with other like pieces. */
function fingerMoves(n: number, rules: any, s: any, random: () => number): any[] {
  const listed: any[] = rules.legalMoves(s);
  const both = (key: string) => listed.flatMap((m) => (m[key].length === 2 ? [m, { [key]: [m[key][1], m[key][0]] }] : [m]));
  if (n === 7 || n === 11) return both('riders');
  if (n === 9) return both('walkers');
  if (n === 6) {
    const like = (w: string) => ['0', '1', '2'].map((i) => w[0] + i).filter((x) => s[x] === s.boat);
    const all = both('riders').flatMap((m) =>
      m.riders.length === 1 ? like(m.riders[0]).map((a) => [a]) : like(m.riders[0]).flatMap((a) => like(m.riders[1]).filter((b) => b !== a).map((b) => [a, b])),
    );
    return Array.from(new Set(all.map((r) => J(r)))).map((r) => ({ riders: JSON.parse(r) }));
  }
  if (n === 12) {
    if (s.log.length >= 3) return listed;
    // The solver's next weighing, with other coins of the same knowledge and in any order on the pans; and any weighing at all.
    const out: any[] = [];
    const next = solve<any, any>(rules, s)?.moves[0];
    for (let k = 0; k < 12; k++) {
      if (next?.kind === 'weigh') {
        const pool: Record<string, number[]> = {};
        for (const i of shuffled(s.know.map((_: unknown, i: number) => i), random) as number[]) (pool[s.know[i]] ??= []).push(i);
        const swap = (cs: number[]) => shuffled(cs.map((c) => pool[s.know[c]].pop()!), random);
        out.push({ kind: 'weigh', left: swap(next.left), right: swap(next.right) });
      }
      const coins = shuffled(Array.from({ length: 12 }, (_, i) => i), random);
      const c = 1 + Math.floor(random() * 5);
      out.push({ kind: 'weigh', left: coins.slice(0, c), right: coins.slice(c, 2 * c) });
    }
    return out;
  }
  // 16 and 25: the top firefly to any other jar with room that is empty or has its kind on top.
  return s.jars.flatMap((a: string[], from: number) =>
    s.jars.flatMap((b: string[], to: number) => (from !== to && a.length > 0 && b.length < 4 && (b.length === 0 || b[b.length - 1] === a[a.length - 1]) ? [{ from, to }] : [])),
  );
}

export interface PlannedMove { move: any; listed: boolean }

/** Moves that keep the level going and winnable; an unlisted one with the chance `unlistedShare` where there is one. */
export function plan(n: number, rules: any, count: number, unlistedShare: number, seed: number): PlannedMove[] {
  const random = seeded(seed);
  const out: PlannedMove[] = [];
  let s = rules.initialState;
  // Levels 16 and 25 take jars of like content as one position, so a lone firefly in another empty jar is told by the exact state.
  const id = (st: any) => (n === 16 || n === 25 ? J(st.jars) : rules.key(st));
  const seen = new Set([id(s)]);
  for (let i = 0; i < count; i++) {
    const listed = new Set(rules.legalMoves(s).map((m: any) => J(m)));
    const all = shuffled(fingerMoves(n, rules, s, random), random);
    const rare = all.filter((m) => !listed.has(J(m)));
    const order = rare.length && random() < unlistedShare ? [...rare, ...all] : all;
    // A move back to an earlier position is taken only if nothing else is left.
    const fits = (m: any) => { const a = rules.apply(s, m); return rules.status(a).kind === 'playing' && !!solve<any, any>(rules, a); };
    const pick = order.find((m) => !seen.has(id(rules.apply(s, m))) && fits(m)) ?? order.find(fits);
    if (!pick) break;
    out.push({ move: pick, listed: listed.has(J(pick)) });
    s = rules.apply(s, pick);
    seen.add(id(s));
  }
  return out;
}

/** The levels, and how many moves each round has: level 12 has only three weighings. */
export const REOPEN_LEVELS = [6, 7, 9, 11, 12, 16, 25];
const COUNT = (n: number, round: 'sample' | 'random') => (n === 12 ? 2 : round === 'sample' ? 3 : 4);
export const planFor = (n: number, rules: any, round: 'sample' | 'random') =>
  round === 'sample' ? plan(n, rules, COUNT(n, round), 1, 1000 + n) : plan(n, rules, COUNT(n, round), 0.6, 7000 + n);

export interface ReopenCtx {
  page: FakePage;
  backend: Backend;
  out: string;
  log(s: string): void;
  shot(name: string): Promise<string>;
  waitIdle(page: FakePage): Promise<void>;
  waitCameraStill(page: FakePage): Promise<void>;
  makeTaps(level: LevelCase): Taps;
  seedAndReload(level: LevelCase): Promise<void>;
  bundleId: string;
  levels: number[];
  rounds: ('sample' | 'random')[];
}

class Failed extends Error {}


export async function reopenPlay(c: ReopenCtx): Promise<boolean> {
  const { page, backend, log } = c;
  const app = backend as any;
  const inApp = typeof app.terminate === 'function';
  const checks: any[] = [];
  const summary: any[] = [];
  const nn = (n: number) => String(n).padStart(2, '0');

  /** The whole run, as the game holds it. Null when no level is open. */
  const read = () =>
    page.evaluate(() => {
      const r = (window as any).__riddle;
      if (!r) return null;
      const s = r.getState();
      const hud = document.querySelector('[data-hud-panel][role=img]');
      return { level: s.level.id as string, history: s.history, moves: s.moves, future: s.future, status: s.status.kind as string, count: hud ? hud.getAttribute('aria-label') : null };
    }) as Promise<any>;
  const whole = (r: any) => same({ level: r?.level, history: r?.history, moves: r?.moves, future: r?.future, status: r?.status });

  for (const round of c.rounds) {
    for (const n of c.levels) {
      const level = LEVELS.find((l) => l.number === n)!;
      const rules = (await levelRules(level.dir)) as any;
      const tag = `L${nn(n)} ${round}`;
      const res: any = { level: n, id: level.id, round, planned: planFor(n, rules, round), closes: 0, movesByTaps: 0, state: '' };
      const t0 = Date.now();
      const check = (what: string, ok: boolean, detail: unknown = '') => {
        const rec = { level: n, round, what, ok, detail };
        checks.push(rec);
        appendFileSync(join(c.out, 'reopen-checks.jsonl'), J(rec) + '\n');
        log(`REOPEN ${tag}: ${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: ${typeof detail === 'string' ? detail : J(detail)}`}`.slice(0, 2500));
        if (!ok) throw new Failed(what);
      };
      const taps = c.makeTaps(level);
      const player = PLAYERS[level.id];
      /** Where "Let's go!" was at the last opening of this level. */
      let lastGo: { x: number; y: number } | null = null;

      const ready = async () => {
        const go = page.getByRole('button', { name: "Let's go!" });
        await go.waitFor({ state: 'visible', timeout: 180_000 });
        await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 180_000 });
        await sleep(1500);
        const gb = await go.boundingBox();
        if (gb) lastGo = { x: gb.x + gb.width / 2, y: gb.y + gb.height / 2 };
        for (let k = 1; k <= 3; k++) {
          const since = await page.evaluate(() => Date.now());
          await go.tap();
          try {
            await go.waitFor({ state: 'hidden', timeout: 30_000 });
            if (k > 1) log(`REOPEN ${tag}: the rules card closed only at touch ${k}`);
            break;
          } catch (e) {
            // TEST ONLY (8mggj): what the page got of a touch that left the card up.
            const got = await page.evaluate((t) => ((window as any).__appEvents ?? []).filter((x: any) => x.t >= t).map((x: any) => `${x.type}@${x.t - t}:${x.on}(${x.x},${x.y})#${x.id}`).join(' '), since).catch((x: unknown) => String(x));
            log(`REOPEN ${tag}: touch ${k} on "Let's go!" left the card up for 30 s; page events: ${got || 'none: the page never got the touch'}`);
            if (k === 3) throw e;
          }
        }
        await c.waitCameraStill(page);
        await c.waitIdle(page);
      };

      /** Ends the app and opens it again as from its icon. Returns what the game holds as it opens, before any touch. */
      const closeAndOpen = async (how: 'home, then ended' | 'ended from the front') => {
        res.closes++;
        const id = `${n}-${round}-${res.closes}-${Date.now()}`;
        await page.evaluate((m) => { (window as any).__sameLaunch = m; return true; }, id);
        if (inApp) {
          if (how === 'home, then ended') {
            await app.driver.execute('mobile: backgroundApp', { seconds: -1 });
            await sleep(2500);
          }
          await app.terminate(c.bundleId);
          await sleep(2000);
          const st = await app.driver.execute('mobile: queryAppState', { bundleId: c.bundleId });
          check(`close ${res.closes} (${how}): the app is not running`, Number(st) === 1, `app state ${st}`);
          await app.activate(c.bundleId);
          await sleep(5000);
          try {
            await app.toWebview();
          } catch (e) {
            // The test tool can lose its link to a page that opened well (seen on the iPhone SE, level 7). So that a dead
            // link is told from a dead game: a picture, a touch on "Let's go!" without the page's help, and a picture
            // after it. Then a new test session, which starts the app once more from the same save.
            res.linkLost = (res.linkLost ?? 0) + 1;
            log(`REOPEN ${tag}: close ${res.closes}: the test tool got no answer from the page (${String(e).slice(0, 160)})`);
            await c.shot(`reopen-L${nn(n)}-${round}-${res.closes}-no-link-1`);
            if (lastGo) {
              await app.tap(lastGo.x, lastGo.y);
              await sleep(6000);
              await c.shot(`reopen-L${nn(n)}-${round}-${res.closes}-no-link-2-after-lets-go`);
              await sleep(4000);
              await c.shot(`reopen-L${nn(n)}-${round}-${res.closes}-no-link-3`);
            }
            await app.restartSession();
            log(`REOPEN ${tag}: close ${res.closes}: a new test session is up; the app started once more`);
          }
        } else {
          await app.page.goto('about:blank');
          await app.page.goto(app.url);
        }
        await page.waitForFunction((want) => (window as any).__riddle?.getState().level.id === want || !!document.querySelector('[aria-label="About and settings"]'), level.id, { timeout: 180_000 });
        const mark = await page.evaluate(() => (window as any).__sameLaunch ?? null);
        check(`close ${res.closes}: the page is a new one`, mark === null, String(mark));
        const got = await read();
        check(`close ${res.closes}: the game opens in level ${n}, not on the map`, got?.level === level.id, got ? got.level : 'the level map');
        return got;
      };

      const play = async (move: any) => {
        const before = await read();
        const i = before.moves.length;
        taps.step = i + 1;
        await player.move(taps, move, before.history[before.history.length - 1], i);
        await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length === k, i + 1, { timeout: 40_000 });
        await c.waitIdle(page);
        const s = await read();
        check(`move ${i + 1} by taps is played as tapped, ${J(move)}`, J(s.moves[i]) === J(move), s.moves[i]);
        res.movesByTaps++;
        return s;
      };

      /** One closing: the run is back whole, in the game as in the top bar's count. */
      const reopenAndCompare = async (left: any, how: 'home, then ended' | 'ended from the front', what: string) => {
        await c.shot(`reopen-L${nn(n)}-${round}-${res.closes + 1}-before`);
        const got = await closeAndOpen(how);
        await ready();
        await sleep(600);
        await c.shot(`reopen-L${nn(n)}-${round}-${res.closes}-after`);
        const now = await read();
        res.lastSeen = { hadMoves: left.moves.length, hadUndone: left.future.length, cameBackMoves: got.moves.length, cameBackUndone: got.future.length, count: now.count };
        check(`${what}: every move and position is back (${left.moves.length} made, ${left.future.length} undone)`, whole(got) === whole(left) && whole(now) === whole(left), { hadMoves: left.moves, cameBack: got.moves, undoneHad: left.future, undoneBack: got.future, positionsAlike: same(got.history) === same(left.history) });
        check(`${what}: the top bar counts ${left.moves.length}`, new RegExp(`^${left.moves.length} `).test(now.count ?? ''), String(now.count));
        await player.setup?.(taps);
      };

      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          (async () => {
            log(`REOPEN ${tag}: plan ${J(res.planned)}`);
            await c.seedAndReload(level);
            const card = page.getByRole('button', { name: new RegExp(`^Level ${n}: `) });
            await card.waitFor({ state: 'attached', timeout: 60_000 });
            await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
            await sleep(800);
            await card.tap();
            await page.waitForFunction((want) => (window as any).__riddle?.getState().level.id === want, level.id, { timeout: 180_000 });
            await ready();
            await player.setup?.(taps);

            let left = await read();
            for (const [i, { move }] of (res.planned as PlannedMove[]).entries()) {
              left = await play(move);
              if (round === 'random') await reopenAndCompare(left, i % 2 ? 'ended from the front' : 'home, then ended', `after move ${i + 1}`);
            }
            if (round === 'sample') await reopenAndCompare(left, 'home, then ended', `after ${left.moves.length} moves`);

            await taps.tapButton(page.getByRole('button', { name: 'Undo', exact: true }) as any, 'Undo');
            await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length === k, left.moves.length - 1, { timeout: 30_000 });
            await c.waitIdle(page);
            const undone = await read();
            check('Undo by touch takes one move back', same(undone.history) === same(left.history.slice(0, -1)) && undone.future.length === 1, { moves: undone.moves, future: undone.future });
            if (round === 'sample') await reopenAndCompare(undone, 'ended from the front', 'after Undo');
            await taps.tapButton(page.getByRole('button', { name: 'Redo', exact: true }) as any, 'Redo');
            await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length === k, left.moves.length, { timeout: 30_000 });
            await c.waitIdle(page);
            const redone = await read();
            check('Redo by touch brings the move again', whole(redone) === whole(left), { moves: redone.moves, future: redone.future });
            await sleep(1200);
            await c.waitIdle(page);

            await player.setup?.(taps);
            const rest = solve<any, any>(rules, redone.history[redone.history.length - 1])!.moves;
            for (const [i, move] of rest.entries()) {
              if (i < rest.length - 1) await play(move);
              else {
                taps.step = redone.moves.length + i + 1;
                const now = await read();
                await player.move(taps, move, now.history[now.history.length - 1], now.moves.length);
                res.movesByTaps++;
              }
            }
            await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 120_000 });
            const end = await read();
            check(`won by taps from there, in ${end.moves.length} moves`, end.status === 'won' && end.moves.length === redone.moves.length + rest.length, { status: end.status, moves: end.moves.length });
            const stars = await page.evaluate((id) => JSON.parse(localStorage.getItem('riddle-games:progress:v1') ?? '{}').stars?.[id] ?? null, level.id);
            check('the win is kept with its stars', Number(stars) >= 1, String(stars));
            res.stars = stars;
            await c.shot(`reopen-L${nn(n)}-${round}-won`);
          })(),
          new Promise((_, no) => { timer = setTimeout(() => no(new Error('the 25 minutes for this level ran out')), 25 * 60_000); }),
        ]);
        res.state = 'passed';
      } catch (e) {
        res.state = e instanceof Failed ? `FAILED: ${e.message}` : `STOPPED: ${String(e instanceof Error ? e.message : e).slice(0, 700)}`;
        process.exitCode = 1;
        await c.shot(`reopen-L${nn(n)}-${round}-stopped`);
        // What the page saw of the last touches: a touch that the system cut off shows as a pointercancel.
        await whyNothing(c, taps, `REOPEN ${tag}`);
        const events = await page.evaluate(() => ((window as any).__appEvents ?? []).slice(-60).map((e: any) => `${e.type}@${e.t}:${e.on}(${e.x},${e.y})#${e.id}`).join(' ')).catch((x: unknown) => String(x));
        log(`REOPEN ${tag}: page events before it stopped: ${events}`);
        log(`REOPEN ${tag}: last touches sent: ${J(taps.log.slice(-6))}`);
      } finally {
        clearTimeout(timer);
      }
      try {
        const f = await page.evaluate(() => { const a = (window as any).__appFaults; return { page: [...a.pageErrors], console: [...a.consoleErrors], outside: [...a.outsideRequests] }; });
        res.faultsSinceLastOpen = f;
        if ((f as any).page.length || (f as any).console.length || (f as any).outside.length) log(`REOPEN ${tag}: page faults ${J(f).slice(0, 1200)}`);
      } catch { /* no page to ask */ }
      res.seconds = Math.round((Date.now() - t0) / 1000);
      res.unlisted = res.planned.filter((p: PlannedMove) => !p.listed).length;
      log(`REOPEN ${tag}: ${res.state}; ${res.closes} closings, ${res.movesByTaps} moves by taps (${res.unlisted} of ${res.planned.length} planned ones not in the solver's list), ${res.seconds} s`);
      summary.push(res);
      writeFileSync(join(c.out, 'reopen-summary.json'), J(summary));
    }
    log(`REOPEN round "${round}" done: ${summary.filter((r) => r.round === round && r.state === 'passed').length} of ${c.levels.length} levels passed`);
  }
  const ok = summary.length === c.levels.length * c.rounds.length && summary.every((r) => r.state === 'passed');
  log(`REOPEN all: ${ok ? 'PASSED' : 'FAILED'}; ${summary.filter((r) => r.state === 'passed').length} of ${c.levels.length * c.rounds.length} plays, ${checks.filter((x) => x.ok).length} checks held, ${checks.filter((x) => !x.ok).length} failed`);
  if (!ok) process.exitCode = 1;
  return ok;
}
