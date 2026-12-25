import type { CDPSession, Locator, Page } from '@playwright/test';
import { LEVELS, type LevelCase } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, TapFault, Taps, waitCameraStill, waitIdle, type Point, type TapRecord } from '../harness';
import { PLAYERS } from '../players';

/**
 * A fast double tap on a figure that boards (levels 1, 2, 6, 7 and 11). The first tap seats the figure; the second,
 * 80 or 200 ms later, used to land on it while it hopped in and take it straight back out, so the tap looked
 * ignored, and now and then went through to the figure behind, which boarded in its place. Now the second touch
 * of a fast double tap, by the time the finger made it, is let go (packages/fx/src/seatTaps.ts), and the move ends
 * as two calm taps would: the figure meant aboard, and the rest of the move made as the solution makes it.
 *
 * Each probe makes one move of the solution with the level's real-tap player, with one of its touches on a figure
 * sent twice as raw touch events on a fixed schedule, each stamped with the moment it is made, as a phone makes
 * them. The player's own checks (the figure is aboard, the go button names it) stand, and the move made must be
 * the solution's. States between probes are set through the debug hook; every probe itself is touches.
 */

const GAPS = [80, 200];

/** Level, the move (from 0) and which of its touches is doubled: the figures QA saw hop straight back out. */
const CASES: { level: number; step: number; touch: number }[] = [
  { level: 1, step: 0, touch: 0 },
  { level: 2, step: 0, touch: 0 },
  { level: 6, step: 0, touch: 0 },
  { level: 6, step: 0, touch: 1 },
  { level: 7, step: 0, touch: 0 },
  { level: 7, step: 0, touch: 1 },
  { level: 7, step: 5, touch: 0 },
  { level: 11, step: 0, touch: 0 },
  { level: 11, step: 0, touch: 1 },
  { level: 11, step: 8, touch: 1 },
];

/** Two touches at one point, `gap` ms from finger down to finger down, each held 40 to 60 ms. */
async function doubleAt(cdp: CDPSession, p: Point, gap: number) {
  const hold = gap <= 80 ? 40 : 60;
  const pt = [{ x: Math.round(p.x), y: Math.round(p.y), id: 1 }];
  const t0 = Date.now() + 20;
  const plan: [number, 'touchStart' | 'touchEnd'][] = [
    [0, 'touchStart'],
    [hold, 'touchEnd'],
    [gap, 'touchStart'],
    [gap + hold, 'touchEnd'],
  ];
  const sent: Promise<unknown>[] = [];
  for (const [at, type] of plan) {
    const wait = t0 + at - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    sent.push(cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? pt : [], timestamp: (t0 + at) / 1000 }));
  }
  await Promise.all(sent);
}

/** A Taps whose n-th touch of a move is made twice, fast. */
class DoubleTaps extends Taps {
  cdp!: CDPSession;
  touchInStep = 0;
  double: { index: number; gap: number } | null = null;
  doubled: string | null = null;

  /** Whether the next touch of this move is the one to make twice; counts it either way. */
  private next(): boolean {
    return !!this.double && this.double.index === this.touchInStep++;
  }

  private async twice(at: Point, what: string) {
    this.doubled = what;
    await doubleAt(this.cdp, at, this.double!.gap);
    // A second tap the page takes late must still have had its say before the player looks.
    await this.page.waitForTimeout(600);
  }

  override async tapAt(at: Point, what: string): Promise<TapRecord> {
    if (!this.next()) return super.tapAt(at, what);
    // As Taps.tapAt: a finger on a page element over the scene would press that, not the scene.
    const seen = await (this as any).look(at, what);
    const rec: TapRecord = { step: this.step, what, kind: 'tap', at, ...seen };
    this.log.push(rec);
    if (seen.onTop !== 'CANVAS') throw new TapFault('covered', this.step, `${what} lies under ${seen.onTop}`);
    await this.twice(at, what);
    return rec;
  }

  override async tapButton(button: Locator, what: string, timeout = 15_000): Promise<void> {
    if (!this.next()) return super.tapButton(button, what, timeout);
    // A name label (level 11) slides aside for a moment: as Taps.tapButton, aim once it stands still.
    await button.waitFor({ state: 'visible', timeout });
    let at: Point | null = null;
    for (let last: Point | null = null, end = Date.now() + timeout; !at && Date.now() < end; await this.page.waitForTimeout(80)) {
      const b = await button.boundingBox();
      const mid = b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
      if (mid && last && Math.abs(mid.x - last.x) < 0.5 && Math.abs(mid.y - last.y) < 0.5) at = mid;
      last = mid;
    }
    if (!at) throw new TapFault('no-response', this.step, `${what} did not stand still`);
    this.log.push({ step: this.step, what, kind: 'button', at, onTop: 'button', firstHit: null });
    await this.twice(at, what);
  }
}

/** Through the debug hook, to the state after the solution's first n moves (a restore between probes, not a probe). */
async function restoreTo(page: Page, level: LevelCase, n: number) {
  await page.evaluate(() => window.__riddle!.getState().restart());
  await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
  for (let c = 0; c < n; c++) {
    await page.evaluate((m) => window.__riddle!.getState().play(m), level.moves[c]);
    await page.waitForFunction((k) => window.__riddle!.getState().moves.length === k, c + 1, { timeout: 30_000 });
    await waitIdle(page);
  }
  // Figures that walk back after a restart come to rest.
  await page.waitForTimeout(1200);
}

/** The session's moves are exactly the solution's first `n`. */
async function movesMade(page: Page, level: LevelCase, n: number) {
  return page.evaluate(
    ([want, k]) => {
      const s = window.__riddle!.getState();
      return { count: s.moves.length, same: JSON.stringify(s.moves) === JSON.stringify((want as unknown[]).slice(0, k as number)) };
    },
    [level.moves, n] as const,
  );
}

for (const number of [...new Set(CASES.map((c) => c.level))]) {
  const level = LEVELS.find((l) => l.number === number)!;
  test(`${level.id}: a fast double tap on a boarding figure ends as two calm taps`, async ({ page, faults }) => {
    test.setTimeout(15 * 60_000);
    await page.addInitScript(READ_SCENE);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    await waitIdle(page);
    const cdp = await page.context().newCDPSession(page);
    const taps = new DoubleTaps(page, level, page.viewportSize()!);
    taps.cdp = cdp;
    const player = PLAYERS[level.id];
    await player.setup?.(taps);
    for (const c of CASES.filter((k) => k.level === number)) {
      for (const gap of GAPS) {
        await restoreTo(page, level, c.step);
        taps.step = c.step + 1;
        taps.touchInStep = 0;
        taps.double = { index: c.touch, gap };
        taps.doubled = null;
        await player.move(taps, level.moves[c.step], (await taps.snapshot()).state, c.step);
        taps.double = null;
        expect(taps.doubled, `move ${c.step + 1} has a touch number ${c.touch + 1}`).not.toBeNull();
        // The touch made twice is a figure (or its name label), never the go button.
        expect(taps.doubled, `move ${c.step + 1}: touch number ${c.touch + 1} is a figure`).not.toMatch(/Row|Sail|Fly|Cast off|button/);
        await page.waitForFunction((k) => window.__riddle!.getState().moves.length >= k, c.step + 1, { timeout: 30_000 });
        await waitIdle(page);
        await page.waitForTimeout(800);
        const made = await movesMade(page, level, c.step + 1);
        const where = `move ${c.step + 1}, ${taps.doubled} tapped twice ${gap} ms apart`;
        expect(made.count, `${where}: one move`).toBe(c.step + 1);
        expect(made.same, `${where}: the move made is the one meant, with the figure aboard`).toBe(true);
      }
    }
    expectClean(faults);
  });
}
