import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, seedProgress, test } from './fixtures';

/**
 * Level 3's win celebration (the gold "4 L! 🎉" sign, the gold ring and the sparkles around the winning jug) comes once
 * the winning pour has played, never before it. Endless Jugs plays in level 3's scene, so its riddles are held to the same.
 *
 * It used to come for a moment at once: the scene's "settled" flag was still true from the move before, and only an
 * effect after the first drawing of the winning move set it false. So the first drawing of that move held the
 * celebration (its sparkles were built, and their buffers sent to the graphics card), the next took it away, and it
 * came back when the pour was over. A glimpse of it was a glitch on a phone; the built sparkles were work thrown away.
 *
 * The test reads the open level's 3D scene, from outside the page, after every React commit of any root (the 3D scene's
 * and the page's) and in every animation frame: the sparkle points and the gold ring in the scene, and the sign in
 * the page. So a celebration that is put in by one commit and taken out by the next is seen, whether or not a frame was
 * drawn between them. The moves are played from the moves list by the keyboard, a real input, and the winning move's
 * Enter key is timed in the page.
 */

interface Riddle {
  small: number;
  big: number;
  goal: number;
}
type Pos = [number, number];

/** Every move from a position, by its moves-list name. */
function steps({ small, big }: Riddle, [x, y]: Pos): { label: string; to: Pos }[] {
  const S = `the ${small} litre jug`;
  const B = `the ${big} litre jug`;
  const sb = Math.min(x, big - y);
  const bs = Math.min(y, small - x);
  return [
    { label: `Fill ${S}`, to: [small, y] as Pos },
    { label: `Empty ${S}`, to: [0, y] as Pos },
    { label: `Pour ${S} into ${B}`, to: [x - sb, y + sb] as Pos },
    { label: `Fill ${B}`, to: [x, big] as Pos },
    { label: `Empty ${B}`, to: [x, 0] as Pos },
    { label: `Pour ${B} into ${S}`, to: [x + bs, y - bs] as Pos },
  ].filter((s) => s.to[0] !== x || s.to[1] !== y);
}

/** The fewest moves from two empty jugs to the goal, by a breadth-first search of the test's own: the moves-list names. */
function shortest(r: Riddle): string[] {
  const key = (p: Pos) => p.join(',');
  const from = new Map<string, { prev: string; label: string } | null>([['0,0', null]]);
  let edge: Pos[] = [[0, 0]];
  while (edge.length) {
    const next: Pos[] = [];
    for (const p of edge) {
      for (const s of steps(r, p)) {
        if (from.has(key(s.to))) continue;
        from.set(key(s.to), { prev: key(p), label: s.label });
        if (s.to[0] === r.goal || s.to[1] === r.goal) {
          const path: string[] = [];
          for (let k = key(s.to); from.get(k); k = from.get(k)!.prev) path.unshift(from.get(k)!.label);
          return path;
        }
        next.push(s.to);
      }
    }
    edge = next;
  }
  throw new Error(`no way to measure ${r.goal} with ${r.small} and ${r.big}`);
}

/**
 * Injected before the page loads. Keeps `window.__win.log`: one entry each time what the celebration shows changes,
 * read after every React commit and in every animation frame. `window.__win.press` is the time of the last Enter key.
 */
function watchCelebration() {
  const w = window as any;
  const roots = new Set<any>();
  const log: { t: number; points: number; rings: number; sign: boolean; by: string }[] = [];
  const win = (w.__win = { log, press: -1 });
  /** The open level's 3D state: of the roots on a connected canvas that are still active, the newest. */
  const open = () => {
    let st: any = null;
    for (const r of roots) {
      const c = r.containerInfo;
      if (!c || typeof c.getState !== 'function') continue;
      const s = c.getState();
      if (s.scene && s.internal?.active !== false && s.gl?.domElement?.isConnected) st = s;
    }
    return st;
  };
  let last = '';
  const look = (by: string) => {
    const st = open();
    if (!st) return;
    let points = 0;
    let rings = 0;
    st.scene.traverse((o: any) => {
      if (o.isPoints) points++;
      if (o.isMesh && o.name === 'hint-mark') rings++;
    });
    const sign = /\d+ L! 🎉/.test(document.body.textContent ?? '');
    const now = `${points}|${rings}|${sign}`;
    if (now === last) return;
    last = now;
    log.push({ t: performance.now(), points, rings, sign, by });
  };
  w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers: new Map(),
    supportsFiber: true,
    isDisabled: false,
    inject(r: unknown) {
      const id = this.renderers.size + 1;
      this.renderers.set(id, r);
      return id;
    },
    onCommitFiberRoot(_id: number, root: unknown) {
      roots.add(root);
      look('commit');
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {
      look('after commit');
    },
    onScheduleFiberRoot() {},
    checkDCE() {},
  };
  const frame = () => {
    look('frame');
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.addEventListener('keydown', (e) => e.key === 'Enter' && (win.press = performance.now()), { capture: true });
}

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });

/** Presses a moves-list button as VoiceOver's double tap or a keyboard does, once the last move has played out. */
async function press(button: Locator) {
  await expect(button).toBeAttached({ timeout: 60_000 });
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });
  await button.focus();
  await button.press('Enter');
}

/**
 * Plays a riddle's shortest solution from the moves list, and holds the winning move's celebration to the pour:
 * nothing of it in any commit or frame until the move's time has nearly passed, then all of it, steadily.
 */
async function winAndWatch(page: Page, riddle: Riddle, where: string) {
  const path = shortest(riddle);
  const moveMs = await page.evaluate(() => window.__riddle!.getState().level.moveDurationMs as number);
  expect(moveMs, 'the move takes its time').toBeGreaterThan(1000);
  for (const label of path.slice(0, -1)) {
    await press(moves(page).getByRole('button', { name: label, exact: true }));
    await page.waitForFunction(() => !window.__riddle!.getState().busy, undefined, { timeout: 60_000 });
  }
  // At rest before the winning move: what the scene shows without a celebration.
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => (window as any).__win.log.at(-1) as { points: number; rings: number; sign: boolean });
  expect(before.sign, `${where}: no win sign before the winning move`).toBe(false);
  const from = await page.evaluate(() => (window as any).__win.log.length as number);

  await press(moves(page).getByRole('button', { name: path.at(-1)!, exact: true }));
  await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
  // The sign, as the player sees it once the pour has played.
  await expect.poll(() => page.evaluate(() => /\d+ L! 🎉/.test(document.body.textContent ?? '')), { message: `${where}: the win sign`, timeout: 30_000 }).toBe(true);
  await page.waitForTimeout(500);

  const { press: at, log } = await page.evaluate((n) => {
    const w = (window as any).__win;
    return { press: w.press as number, log: (w.log as { t: number; points: number; rings: number; sign: boolean; by: string }[]).slice(n) };
  }, from);
  const on = (e: { points: number; rings: number; sign: boolean }) => e.points > before.points || e.rings > before.rings || e.sign;
  const shown = log.map((e) => `${Math.round(e.t - at)} ms: ${e.points} points, ${e.rings} rings, sign ${e.sign} (${e.by})`).join('\n');
  const first = log.findIndex(on);
  expect(first, `${where}: the celebration came\n${shown}`).toBeGreaterThanOrEqual(0);
  // Not in the winning move's first drawings, nor at any time while the pour plays.
  expect(log[first].t - at, `${where}: the celebration's first appearance, in ms after the winning move's key\n${shown}`).toBeGreaterThanOrEqual(0.9 * moveMs);
  // Once it has come it stays, and is soon whole: the sign, the ring and the sparkles.
  expect(log.slice(first).every(on), `${where}: the celebration is never taken away once it has come\n${shown}`).toBe(true);
  const end = log.at(-1)!;
  expect(end.sign && end.rings > before.rings && end.points > before.points, `${where}: the sign, the ring and the sparkles are all there\n${shown}`).toBe(true);
}

test('level 3: the win sign, ring and sparkles come once the winning pour has played', async ({ page }) => {
  const level = LEVELS.find((l) => l.id === 'two-jugs')!;
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.addInitScript(watchCelebration);
  await page.goto('?debug&quality=low#/level/two-jugs');
  await expect(page.getByRole('heading', { name: 'Two Jugs', exact: true })).toBeVisible();
  await press(page.getByRole('button', { name: "Let's go!" }));
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
  await winAndWatch(page, { small: 3, big: 5, goal: 4 }, 'level 3');
});

/** Reads riddle number `n`'s rules card: its jugs and its goal. */
async function readRules(page: Page, n: number): Promise<Riddle> {
  const card = page.getByRole('dialog', { name: `Rules: riddle ${n}, Endless Jugs` });
  await expect(card).toBeVisible({ timeout: 60_000 });
  const text = await card.innerText();
  const goal = Number(text.match(/Get exactly (\d+) litres? of water into one jug\./)?.[1]);
  const jugs = text.match(/You have an? (\d+) litre jug and an? (\d+) litre jug/);
  expect(jugs, `riddle ${n}: the jugs on the rules card: ${text}`).not.toBeNull();
  return { small: Number(jugs![1]), big: Number(jugs![2]), goal };
}

test('Endless Jugs: in two riddles in a row, the celebration comes once the winning pour has played', async ({ page }) => {
  test.setTimeout(900_000);
  await page.addInitScript(watchCelebration);
  await page.goto('?seed=7&debug&quality=low#/endless');
  for (const n of [1, 2]) {
    const riddle = await readRules(page, n);
    await press(page.getByRole('button', { name: "Let's go!" }));
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
    await winAndWatch(page, riddle, `Endless Jugs riddle ${n} (${riddle.small} and ${riddle.big} litres, measure ${riddle.goal})`);
    if (n === 1) await press(page.getByRole('button', { name: 'Next riddle' }));
  }
});
