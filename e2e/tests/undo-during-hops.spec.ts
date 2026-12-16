import type { Page } from '@playwright/test';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, musicOff, passRulesCard, test, waitForSession } from './fixtures';

/**
 * Undo while the duck is still hopping. In Log Jam and Timber Tangle (one scene, levels/18-log-jam) a loss
 * plays out as a short scene: Dottie quacks, hops along the logs with a boing at each hop, slips and splashes.
 * A player who takes the loss back with Undo during the hops must hear no boing of that loss afterwards.
 *
 * The undo is made in two ways, because the game redraws the scene differently for each:
 *  - a press of Z on a keyboard, a real input. React redraws the scene inside the event itself;
 *  - a click made by a script at a set moment of the scene. To React that is no input, so the scene is redrawn
 *    a moment later, and its effects are cleaned up only after the next drawn frame. On a slow device that
 *    frame can take a second. This is the way that shows a sound which waits on an effect's cleanup.
 *
 * Each undo is tried at several moments of the hops, since one try can fall between two boings by luck.
 * The page listens to what the game starts to play (nobody hears it): a boing is a sine tone from 180 to 720 Hz.
 *
 * It runs at the phone's size and on a very small page. Drawn in software, the phone's size gives about six
 * frames a second and the small page about twenty; the faults of a late cleanup differ between the two.
 *
 * Nothing is held: the hops are drawn as the machine draws them. A hop starts in a drawn frame, so a slow page
 * begins fewer hops: drawn slowly, the duck falls behind and the slip comes before her last hop, which is left out
 * with its boing. Right for the scene. So a loss left alone is judged against the hops the scene began, which it
 * tells a test page of (`__hopsBegun`): a boing for each. Beside other browsers drawn in software (this file's own
 * tests in other workers did it), a frame here can take two seconds and the hops pass with none begun: the
 * machine is too busy. So the tests of this file take turns, one browser at a time whatever the number of workers
 * (see `oneAtATime`); before each loss the test waits until the page draws steadily again (frames, not a set time),
 * and a loss left alone with no hop begun is played again, up to eight times.
 */

const LEVELS = [
  { id: 'log-jam', number: 18, title: 'Log Jam', dir: '18-log-jam', jam: 'JAM' },
  { id: 'timber-tangle', number: 27, title: 'Timber Tangle', dir: '27-timber-tangle', jam: 'jam' },
];

/**
 * How many hops the loss scene has after the losing move, from the rules alone (as `failPlan` in the scene): one
 * a log in Dottie's row after her raft, up to three, until a gap. It sets the moments of the undos, and no loss
 * may begin more hops. Taken from the rules, not from the first loss heard, so that a boing missing from that
 * first loss changes nothing else.
 */
async function hopsDue(level: (typeof LEVELS)[number], pos: number[]) {
  const rules = (dir: string) => import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'levels', dir, 'src', 'rules.ts')).href);
  const g: number[] = ((await rules(level.dir)) as Record<string, any>)[level.jam].grid(pos);
  const { SIZE, EXIT_ROW } = await rules('18-log-jam');
  let n = 0;
  for (let c = pos[0] + 2; c < SIZE && n < 3; c++) {
    if (g[EXIT_ROW * SIZE + c] === -1) break;
    n++;
  }
  return n;
}

/** The hops take 1.4 s of the scene, from 0.9 s after its first quack (PHASES and HOPS_MS in the scene). */
const HOPS_FROM_MS = 900;
const HOPS_MS = 1400;

/** Frames a second the page must draw before a loss is played: alone, the phone's size gives about six. */
const ENOUGH_FRAMES = 4;

/**
 * Listens to every tone the page starts, marks the first quack of a loss scene, and notes when each frame is drawn.
 */
function listen() {
  const q = ((window as any).__hops = { tones: [] as { at: number; sig: string }[], frames: [] as number[], sceneAt: 0, undoAt: 0, onScene: null as null | (() => void) });
  const frame = () => {
    q.frames.push(performance.now());
    if (q.frames.length > 4000) q.frames.splice(0, 2000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const param = AudioParam.prototype as any;
  for (const fn of ['setValueAtTime', 'exponentialRampToValueAtTime']) {
    const real = param[fn];
    param[fn] = function (this: any, v: number, t: number) {
      (this.__set ||= []).push(v);
      return real.call(this, v, t);
    };
  }
  const start = AudioScheduledSourceNode.prototype.start;
  AudioScheduledSourceNode.prototype.start = function (this: any, ...a: any[]) {
    if (this instanceof OscillatorNode) {
      const sig = `${this.type} ${(((this.frequency as any).__set as number[]) || []).map((x) => Math.round(x)).join('>')}`;
      const now = performance.now();
      const s = window.__riddle?.getState();
      // The scene's first quack: a sawtooth from 416 Hz, once the losing move has finished.
      if (!q.sceneAt && s && s.status.kind === 'lost' && !s.busy && /^sawtooth 416/.test(sig)) {
        q.sceneAt = now;
        q.onScene?.();
      }
      q.tones.push({ at: now, sig });
    }
    return start.apply(this, a as any);
  };
  // The page's own timer, kept apart from anything a test might do to the clock.
  (q as any).later = window.setTimeout.bind(window);
}

/** Sets the position one move before a loss, at once, and returns the losing move. */
async function oneMoveFromLoss(page: Page) {
  const move = await page.evaluate(() => {
    const store = window.__riddle as any;
    const rules = store.getState().level.rules;
    // These levels are lost by running out of moves: a fixed walk that never wins, until a move would lose.
    let state = rules.initialState;
    const path: unknown[] = [];
    let seed = 11;
    const pick = (n: number) => ((seed = (seed * 48271) % 2147483647), seed % n);
    for (let i = 0; i < 2000; i++) {
      const moves = rules.legalMoves(state).map((m: unknown) => ({ m, after: rules.apply(state, m) }));
      const losing = moves.find((x: any) => rules.status(x.after).kind === 'lost');
      if (losing) {
        const history = [rules.initialState];
        for (const m of path) history.push(rules.apply(history[history.length - 1], m));
        store.setState({ history, moves: path, future: [], status: rules.status(state), hint: null });
        store.subscribe((now: any, was: any) => {
          if (now.moves.length < was.moves.length) (window as any).__hops.undoAt = performance.now();
        });
        return losing.m;
      }
      const going = moves.filter((x: any) => rules.status(x.after).kind === 'playing');
      const next = going[pick(going.length)];
      path.push(next.m);
      state = next.after;
    }
    return null;
  });
  expect(move, 'a move that loses the level').not.toBeNull();
  return move;
}

/** Starts listening afresh. `clickUndoAtMs`: the page itself clicks the bar's Undo this long after the scene's first quack. */
async function arm(page: Page, clickUndoAtMs?: number) {
  await page.evaluate((ms) => {
    const q = (window as any).__hops;
    q.tones = [];
    (window as any).__hopsBegun = [];
    q.sceneAt = 0;
    q.undoAt = 0;
    q.onScene =
      ms == null
        ? null
        : () =>
            q.later(() => {
              const undo = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Undo')!;
              undo.click();
            }, ms);
  }, clickUndoAtMs);
}

const sceneBegun = (page: Page) => page.waitForFunction(() => (window as any).__hops.sceneAt > 0, undefined, { polling: 50, timeout: 60_000 });

/** The boings of the loss scene, in ms from the undo (or from the scene's first quack, if there was no undo). */
async function boings(page: Page) {
  return page.evaluate(() => {
    const q = (window as any).__hops;
    const from = q.undoAt || q.sceneAt;
    const all = q.tones.filter((t: any) => t.sig === 'sine 180>720' && t.at >= q.sceneAt).map((t: any) => Math.round(t.at - from));
    return { undoMs: q.undoAt ? Math.round(q.undoAt - q.sceneAt) : null, before: all.filter((ms: number) => ms <= 0).length, after: all.filter((ms: number) => ms > 0) as number[], all: all as number[] };
  });
}

/**
 * Waits for the end of the loss scene: its sad trombone (a sawtooth from 392 Hz), and two frames more. The card
 * can come before it, and before the boing of a last hop that began just as "WHOOPS!" was drawn: React plays
 * that boing only after the long frame. Counted at the card, that boing would seem missing.
 */
async function sceneOver(page: Page) {
  await page.waitForFunction(
    () => {
      const q = (window as any).__hops;
      const t = q.tones.find((t: any) => t.at >= q.sceneAt && /^sawtooth 392>/.test(t.sig));
      return !!t && q.frames.filter((f: number) => f > t.at).length >= 2;
    },
    undefined,
    { polling: 100, timeout: 60_000 },
  );
}

/** How many frames the page drew during the hops of the last loss scene, and the longest wait for one. */
const framesInHops = (page: Page) =>
  page.evaluate(
    ([from, ms]) => {
      const q = (window as any).__hops;
      const a = q.sceneAt + from;
      const b = a + ms;
      const inside = q.frames.filter((t: number) => t >= a && t <= b) as number[];
      // The gaps at both ends count too: from the last frame before the hops, and from the last one in them to
      // their end. Not past it: the slip that follows draws "WHOOPS!" in one long frame (about a second here),
      // which holds back no hop, only the boing of one that began just before it.
      const edges = [q.frames.filter((t: number) => t < a).at(-1) ?? a, ...inside, b];
      const gap = Math.max(...edges.slice(1).map((t: number, i: number) => t - edges[i]));
      return { count: inside.length, gap: Math.round(gap) };
    },
    [HOPS_FROM_MS, HOPS_MS],
  );

/**
 * Waits until the page draws at least `fps` frames a second, two seconds on end: the game's own frames, not a
 * set time. Beside other browsers drawn in software, a page can draw nothing for seconds at a stretch, and a loss
 * played then has its hops pass with no frame. Waits up to three minutes, as long as the others take; returns
 * whether the page got there (a loss is still played if not, and judged as it comes).
 */
async function untilDrawing(page: Page, fps = ENOUGH_FRAMES) {
  return page
    .waitForFunction(
      (fps) => {
        const f = (window as any).__hops.frames as number[];
        const now = performance.now();
        return f.filter((t) => t > now - 1000).length >= fps && f.filter((t) => t > now - 2000 && t <= now - 1000).length >= fps;
      },
      fps,
      { polling: 250, timeout: 180_000 },
    )
    .then(
      () => true,
      () => false,
    );
}

/** How often a loss left alone is played again when no hop of it was drawn. */
const TRIES = 8;

/**
 * Plays a loss left alone (by `start`, which makes the losing move), and judges it: one boing for each hop that the
 * scene began (it tells the page of each, see `arm`), no more and no fewer. Every try is judged, so a boing that
 * goes missing only once fails at once. A loss is played again (up to TRIES times) only when no hop began at all:
 * on a busy machine the hops can go by without a frame, and there is then nothing to judge; before each try the
 * test waits until the page draws again. The count of hops begun is not held to the hops due: drawn slowly, the
 * scene leaves out a last hop that would come after the slip, and its boing with it. Returns the last try's
 * boings, its hops begun, and how its hops were drawn.
 */
async function lossLeftAlone(page: Page, start: () => Promise<unknown>, what: string) {
  let heard: Awaited<ReturnType<typeof boings>> | null = null;
  let begun = 0;
  const said: string[] = [];
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    if (attempt > 1) {
      await page.evaluate(() => (window.__riddle as any).getState().undo());
      await page.waitForTimeout(2000);
    }
    const drawing = await untilDrawing(page);
    await arm(page);
    await start();
    await sceneBegun(page);
    await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
    await sceneOver(page);
    heard = await boings(page);
    begun = await page.evaluate(() => ((window as any).__hopsBegun as number[]).length);
    const drawn = await framesInHops(page);
    said.push(`${begun} hops begun, ${heard.all.length} boings at [${heard.all}] ms, ${drawn.count} frames during the hops, the longest wait ${drawn.gap} ms${drawing ? '' : ', played after 3 min of slow drawing'}`);
    expect(heard.all.length, `${what}: a boing for each hop begun, try ${attempt} (${said.join('; ')})`).toBe(begun);
    expect(together(heard.all), `${what}: no two boings at once (${heard.all} ms)`).toBe(false);
    if (begun > 0) break;
  }
  expect(begun, `${what}: a hop was drawn, else this machine is too busy to judge them (${said.join('; ')})`).toBeGreaterThan(0);
  if (said.length > 1) test.info().annotations.push({ type: 'busy', description: `${what}: ${said.join('; ')}` });
  return { ...heard!, begun, said: said.join('; ') };
}

/**
 * The tests of this file take turns across workers, so that no two of them draw at once: on a machine that draws
 * in software, two browsers beside each other leave the hops without frames. A lock that a crashed run left is
 * taken after twenty minutes, longer than any test of this file may run.
 */
async function oneAtATime<T>(run: () => Promise<T>): Promise<T> {
  const lock = join(tmpdir(), 'riddle-games-undo-during-hops.lock');
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      try {
        if (Date.now() - statSync(lock).mtimeMs > 20 * 60_000) rmSync(lock, { recursive: true, force: true });
      } catch {
        // Gone in the meantime: try again.
      }
      await new Promise((done) => setTimeout(done, 500));
    }
  }
  try {
    return await run();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/** Two boings that start together are one fault: timers that fell due during one slow frame. */
const together = (times: number[]) => times.some((t, i) => i > 0 && t - times[i - 1] <= 5);

function undoDuringTheHops(level: (typeof LEVELS)[number]) {
  return async ({ page }: { page: Page }) => {
    await page.addInitScript(listen);
    // The game's effects alone: the music is tested in music.spec.ts.
    await musicOff(page);
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    // The camera's opening glide, and the scene's first frames.
    await page.waitForTimeout(3000);
    const losing = await oneMoveFromLoss(page);
    const lostAt = await page.evaluate((m) => {
      const s = (window.__riddle as any).getState();
      return s.level.rules.apply(s.history[s.history.length - 1], m).pos as number[];
    }, losing);
    const hops = await hopsDue(level, lostAt);
    expect(hops, 'the loss scene has at least one hop').toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(2500);

    // 1. A loss left alone: its boings, one a hop, and the loss card. This is what an undo must not cut short later.
    const whole = await lossLeftAlone(page, () => page.evaluate((m) => (window.__riddle as any).getState().play(m), losing), 'a loss left alone');
    expect(whole.begun, `no more hops begun than the ${hops} due (${whole.said})`).toBeLessThanOrEqual(hops);
    await page.evaluate(() => (window.__riddle as any).getState().undo());
    await page.waitForTimeout(2000);

    // 2. The loss again and again (Redo), each time undone at another moment of the hops.
    const share = HOPS_MS / hops;
    const moments: { ms: number; by: 'click' | 'key' }[] = [];
    // Just into the hops, before the first boing; then a little after each hop has begun, while a later one is due.
    for (const into of hops === 1 ? [40, 90, 140, 180] : [40, 140, share + 120, share + 250, 2 * share + 120, 2 * share + 250].filter((x) => x < HOPS_MS - share / 2)) {
      moments.push({ ms: HOPS_FROM_MS + Math.round(into), by: 'click' });
    }
    moments.push({ ms: HOPS_FROM_MS + 60, by: 'key' }, { ms: HOPS_FROM_MS + Math.round(hops === 1 ? 150 : share + 150), by: 'key' });

    const tries: { ms: number; by: string; undoMs: number | null; before: number; after: number[] }[] = [];
    for (const { ms, by } of moments) {
      await untilDrawing(page);
      await arm(page, by === 'click' ? ms : undefined);
      await page.evaluate(() => (window.__riddle as any).getState().redo());
      await sceneBegun(page);
      if (by === 'key') {
        const waited = await page.evaluate(() => performance.now() - (window as any).__hops.sceneAt);
        if (ms > waited) await page.waitForTimeout(ms - waited);
        await page.keyboard.press('z');
      }
      await page.waitForFunction(() => (window as any).__hops.undoAt > 0, undefined, { timeout: 60_000 });
      // Past the rest of the hops, and past a slow frame or two.
      await page.waitForTimeout(3500);
      const heard = await boings(page);
      expect(await page.evaluate(() => (window.__riddle as any).getState().status.kind), 'the loss is taken back').toBe('playing');
      tries.push({ ms, by, undoMs: heard.undoMs, before: heard.before, after: heard.after });
    }

    const said = tries.map((t) => `${t.by} at ${t.undoMs} ms, ${t.before} of ${hops} boings before it, after it: [${t.after}] ms`).join('\n');
    const stillDue = tries.filter((t) => t.before < hops);
    expect(stillDue.length, `tries where a hop was still due at the undo\n${said}`).toBeGreaterThanOrEqual(3);
    // Not one, not even in the undo's own instant: a frame drawn between a scripted undo and the scene's redraw
    // must not start a hop's boing either.
    const faults: string[] = [];
    for (const t of tries) {
      if (t.after.length) faults.push(`a boing ${t.after.join(' and ')} ms after the undo (${t.by} at ${t.undoMs} ms into the scene)`);
    }
    expect(faults, `no boing follows an undo\n${said}`).toEqual([]);

    // 3. The loss once more, left alone: it sounds whole again, and its card comes. Its first try is judged as it
    // is: a boing that an undo took from it, even this once, fails here.
    const again = await lossLeftAlone(page, () => page.evaluate(() => (window.__riddle as any).getState().redo()), 'a loss after the undos');
    expect(again.begun, `no more hops begun than the ${hops} due (${again.said})`).toBeLessThanOrEqual(hops);
  };
}

// Waiting for its turn counts against a test's time: up to five others before it, a minute or so each, and more
// on a busy machine, where each waits for the page to draw again.
test.describe.configure({ timeout: 1_140_000 });

for (const level of LEVELS) {
  const nn = String(level.number).padStart(2, '0');
  test(`level ${nn} ${level.id}: Undo during the hops leaves no boing to come`, ({ page }) => oneAtATime(() => undoDuringTheHops(level)({ page })));
}

test.describe('on a small page, which draws faster', () => {
  // No phone is this small. Drawn in software it gives about twenty frames a second instead of six, and a
  // cleanup that comes a frame late then shows as late and doubled boings, not as early ones.
  test.use({ viewport: { width: 200, height: 112 } });
  for (const level of LEVELS) {
    const nn = String(level.number).padStart(2, '0');
    test(`level ${nn} ${level.id}: Undo during the hops leaves no boing to come`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'iphone-landscape', 'one run at this size is enough');
      await oneAtATime(() => undoDuringTheHops(level)({ page }));
    });
  }
});
