import type { CDPSession, Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { ALLOW_FAKE_POINTER, FAKE_POINTER, READ_SCENE, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';
import { JAM, type Move, type State } from '../../../levels/18-log-jam/src/rules';

/**
 * Level 18's logs slide by drag. A drag that a phone cuts off before the finger lifts (a banner or Control
 * Center pulled down, a call, a second finger) must leave every log drawn where the level's state has it:
 * no log left hanging halfway, and no move made or lost behind the player's back. Each case below starts
 * from the level's opening position, drags the log of the first move of the shortest solution, cuts the
 * drag off, and then compares where each log is drawn with where the state puts it.
 */
const level = LEVELS.find((l) => l.id === 'log-jam')!;
const HALF = 3;
const FLOAT_Y = 0.1;
const cell = (k: number) => k - HALF + 0.5;
/** The middle of a log's top, in the world, with its leading end at `pos`. */
const centre = (i: number, pos: number): Vec3 => {
  const pc = JAM.pieces[i];
  const along = pos + pc.len / 2 - HALF;
  return pc.axis === 'h' ? [along, FLOAT_Y + 0.3, cell(pc.line)] : [cell(pc.line), FLOAT_Y + 0.3, along];
};

async function open(page: Page) {
  await page.addInitScript(READ_SCENE);
  await page.addInitScript(ALLOW_FAKE_POINTER, FAKE_POINTER);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
}

const screenOf = async (page: Page, w: Vec3): Promise<Point> => {
  const p = await page.evaluate((v) => window.__taps.project(v), w);
  return { x: p!.x, y: p!.y };
};
const state = (page: Page) => page.evaluate(() => {
  const s = window.__riddle!.getState();
  return { pos: (s.history[s.history.length - 1] as State).pos.slice(), moves: s.moves.length, busy: s.busy };
});

/** Each log's listening group, found by where it stands at the start; its drawn place is read by its id. */
async function logIds(page: Page, pos: number[]) {
  const all = (await page.evaluate(() => window.__taps.targets())).filter((t) => t.handlers.includes('onPointerDown'));
  return pos.map((p, i) => {
    const c = centre(i, p);
    let best = all[0];
    for (const t of all) if (Math.hypot(t.world[0] - c[0], t.world[2] - c[2]) < Math.hypot(best.world[0] - c[0], best.world[2] - c[2])) best = t;
    return best.uuid;
  });
}

/** Logs drawn away from where the state puts them, in world units on the water: none should be. */
async function misplaced(page: Page, ids: string[]) {
  const s = await state(page);
  const all = await page.evaluate(() => window.__taps.targets());
  const out: string[] = [];
  ids.forEach((id, i) => {
    const t = all.find((u) => u.uuid === id)!;
    const c = centre(i, s.pos[i]);
    const off = Math.hypot(t.world[0] - c[0], t.world[2] - c[2]);
    if (off > 0.05) out.push(`${i === 0 ? 'the raft' : `log ${i}`} drawn ${off.toFixed(2)} away from its place (${s.pos[i]})`);
  });
  return out;
}

class Fingers {
  private cdp: CDPSession | null = null;
  constructor(private page: Page) {}
  async send(type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: { p: Point; id: number }[] = []) {
    this.cdp ??= await this.page.context().newCDPSession(this.page);
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(({ p, id }) => ({ x: Math.round(p.x), y: Math.round(p.y), id })) });
  }
  /** Finger 1 slides from `a` to `b` in steps. */
  async slide(a: Point, b: Point, steps = 8) {
    for (let k = 1; k <= steps; k++) {
      await this.send('touchMove', [{ p: { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps }, id: 1 }]);
      await this.page.waitForTimeout(30);
    }
  }
  async close() {
    await this.cdp?.detach().catch(() => {});
  }
}

/** The first move's log, where it starts and where the drag aims, and another log for a second finger. */
async function plan(page: Page) {
  const move = level.moves[0] as Move;
  const s = await state(page);
  const from = await screenOf(page, centre(move.piece, s.pos[move.piece]));
  const half = await screenOf(page, centre(move.piece, s.pos[move.piece] + (move.to - s.pos[move.piece]) * 0.6));
  const to = await screenOf(page, centre(move.piece, move.to));
  const other = s.pos.findIndex((_, i) => i !== move.piece && i !== 0);
  const otherAt = await screenOf(page, centre(other, s.pos[other]));
  return { move, s, from, half, to, other, otherAt };
}

/** After a cut-off: the level not busy, the move count changed by at most one, and every log where it belongs. */
async function settled(page: Page, ids: string[], before: number) {
  await page.waitForTimeout(1200);
  await waitIdle(page);
  const s = await state(page);
  expect(s.moves - before, 'moves made by the cut-off drag (none, or the one it slid)').toBeGreaterThanOrEqual(0);
  expect(s.moves - before).toBeLessThanOrEqual(1);
  expect(await misplaced(page, ids), 'logs drawn away from their place').toEqual([]);
  return s;
}

/** Then the level still plays: a plain tap on a log, then on its ring, as the real-tap player does, takes a move. */
async function stillPlays(page: Page, f: Fingers) {
  const s = await state(page);
  // Undo through the screen's button if the cut-off made a move, so the planned move fits again.
  if (s.moves > 0) {
    await page.getByRole('button', { name: /^Undo/ }).first().tap();
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
    await waitIdle(page);
    await page.waitForTimeout(600);
  }
  const p = await plan(page);
  await f.send('touchStart', [{ p: p.from, id: 1 }]);
  await page.waitForTimeout(120);
  await f.slide(p.from, p.to, 10);
  await page.waitForTimeout(120);
  await f.send('touchEnd');
  await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1, undefined, { timeout: 10_000 });
}

test.describe('level 18: a log drag cut off before the lift', () => {
  test('a touch on a log that the system cancels picks nothing: the next tap picks it', async ({ page }) => {
    await open(page);
    const f = new Fingers(page);
    const p = await plan(page);
    // Glowing rings listen for taps (onClick) only while a log is picked.
    const rings = async () => (await page.evaluate(() => window.__taps.targets())).filter((t) => t.handlers.includes('onClick') && t.world[1] < 0.5).length;
    const none = await rings();
    await f.send('touchStart', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(160);
    await f.send('touchCancel');
    await page.waitForTimeout(800);
    expect(await rings(), 'rings lit by a cancelled touch').toBe(none);
    // The player's own tap now picks the log (it would drop it, had the cancelled touch picked it).
    await f.send('touchStart', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(80);
    await f.send('touchEnd');
    await expect.poll(rings, { message: 'rings lit by the tap after it', timeout: 5000 }).toBeGreaterThan(none);
    await f.close();
  });

  test('a touch that a second finger joins picks no log and drops none', async ({ page }) => {
    await open(page);
    const f = new Fingers(page);
    const p = await plan(page);
    const rings = async () => (await page.evaluate(() => window.__taps.targets())).filter((t) => t.handlers.includes('onClick') && t.world[1] < 0.5).length;
    const none = await rings();
    const water = await screenOf(page, [HALF + 0.6, 0, HALF + 0.6]);
    // A finger on the log, a second one on the water; the second lifts first, then the first: no pick.
    await f.send('touchStart', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(100);
    await f.send('touchStart', [{ p: p.from, id: 1 }, { p: water, id: 2 }]);
    await page.waitForTimeout(100);
    await f.send('touchEnd', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(100);
    await f.send('touchEnd');
    await page.waitForTimeout(800);
    expect(await rings(), 'rings lit by a two-finger touch on the log').toBe(none);
    // The log picked by a plain tap.
    await f.send('touchStart', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(80);
    await f.send('touchEnd');
    await expect.poll(rings, { timeout: 5000 }).toBeGreaterThan(none);
    const lit = await rings();
    // A finger on the water, a second one on the picked log; both lift: the log stays picked.
    await f.send('touchStart', [{ p: water, id: 1 }]);
    await page.waitForTimeout(100);
    await f.send('touchStart', [{ p: water, id: 1 }, { p: p.from, id: 2 }]);
    await page.waitForTimeout(100);
    await f.send('touchEnd', [{ p: water, id: 1 }]);
    await page.waitForTimeout(100);
    await f.send('touchEnd');
    await page.waitForTimeout(800);
    expect(await rings(), 'rings still lit after a second finger touched the picked log').toBe(lit);
    expect((await state(page)).moves).toBe(0);
    await f.close();
  });

  test('a short drag cancelled by the system snaps back, and nothing moves', async ({ page }) => {
    await open(page);
    const f = new Fingers(page);
    const p = await plan(page);
    const ids = await logIds(page, p.s.pos);
    const q = { x: p.from.x + (p.half.x - p.from.x) * 0.5, y: p.from.y + (p.half.y - p.from.y) * 0.5 };
    await f.send('touchStart', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(120);
    await f.slide(p.from, q, 6);
    await f.send('touchCancel');
    const s = await settled(page, ids, 0);
    expect(s.moves).toBe(0);
    await stillPlays(page, f);
    await f.close();
  });

  test('a long drag cancelled by the system: the log lands where the state says', async ({ page }) => {
    await open(page);
    const f = new Fingers(page);
    const p = await plan(page);
    const ids = await logIds(page, p.s.pos);
    await f.send('touchStart', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(120);
    await f.slide(p.from, p.to, 10);
    await f.send('touchCancel');
    await settled(page, ids, 0);
    await stillPlays(page, f);
    await f.close();
  });

  test('a second finger lands on another log mid-drag, then the first lifts', async ({ page }) => {
    await open(page);
    const f = new Fingers(page);
    const p = await plan(page);
    const ids = await logIds(page, p.s.pos);
    await f.send('touchStart', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(120);
    await f.slide(p.from, p.half, 8);
    await f.send('touchStart', [{ p: p.half, id: 1 }, { p: p.otherAt, id: 2 }]);
    await page.waitForTimeout(150);
    await f.send('touchEnd', [{ p: p.otherAt, id: 2 }]);
    await page.waitForTimeout(150);
    await f.send('touchEnd');
    await settled(page, ids, 0);
    await stillPlays(page, f);
    await f.close();
  });

  test('a second finger lands on the water mid-drag and lifts first', async ({ page }) => {
    await open(page);
    const f = new Fingers(page);
    const p = await plan(page);
    const ids = await logIds(page, p.s.pos);
    const water = await screenOf(page, [HALF + 0.6, 0, HALF + 0.6]);
    await f.send('touchStart', [{ p: p.from, id: 1 }]);
    await page.waitForTimeout(120);
    await f.slide(p.from, p.half, 8);
    await f.send('touchStart', [{ p: p.half, id: 1 }, { p: water, id: 2 }]);
    await page.waitForTimeout(150);
    await f.send('touchEnd', [{ p: p.half, id: 1 }]);
    await page.waitForTimeout(150);
    await f.send('touchEnd');
    await settled(page, ids, 0);
    await stillPlays(page, f);
    await f.close();
  });

  test('the lift of a drag never comes; the next touch is a tap on another log', async ({ page }) => {
    await open(page);
    const f = new Fingers(page);
    const p = await plan(page);
    const ids = await logIds(page, p.s.pos);
    // A press and a slide, made by hand with a pointer the browser does not know, and no lift.
    await page.evaluate(
      ([a, b, id]) => {
        const el = document.elementFromPoint(a.x, a.y)!;
        const ev = (t: string, p: { x: number; y: number }) => new PointerEvent(t, { bubbles: true, cancelable: true, composed: true, clientX: p.x, clientY: p.y, pointerId: id, pointerType: 'touch', isPrimary: true, button: t === 'pointerdown' ? 0 : -1, buttons: 1 });
        el.dispatchEvent(ev('pointerdown', a));
        for (let k = 1; k <= 8; k++) window.dispatchEvent(ev('pointermove', { x: a.x + ((b.x - a.x) * k) / 8, y: a.y + ((b.y - a.y) * k) / 8 }));
      },
      [p.from, p.half, FAKE_POINTER] as const,
    );
    await page.waitForTimeout(300);
    await f.send('touchStart', [{ p: p.otherAt, id: 1 }]);
    await page.waitForTimeout(100);
    await f.send('touchEnd');
    await settled(page, ids, 0);
    await f.close();
  });
});
