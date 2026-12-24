import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CDPSession, Locator, Page } from '@playwright/test';
import { KNOWN_FAULTS } from '../../known-faults';
import { LEVELS, type LevelCase } from '../../levels';
import { expect, expectClean, expectCounter, passRulesCard, savedStars, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { ALLOW_FAKE_POINTER, FAKE_POINTER, READ_SCENE, TapFault, Taps, waitCameraStill, waitIdle, type Point, type TapRecord } from '../harness';
import { PLAYERS } from '../players';

/**
 * Touches cut off before they end, the way a phone does it: a notification banner or Control Center pulled
 * down, a call coming in, the app sent to the background, a second finger. WKWebView then sends
 * pointercancel and touchcancel, or hides the page, or blurs the window, and now and then no lift at all.
 *
 * Each level below is won by taps on its 3D scene (its real-tap player, as in levels-by-taps), but before
 * every touch of the player a cut-off touch is made at the same point, one kind after another. A cut-off
 * that ends without a lift must do nothing: no move, no change of the level's state, the game not left
 * busy. Two kinds end with a real lift after the page was hidden or blurred meanwhile: those take the
 * player's tap's place, and must count as exactly that one tap. The run then checks, as levels-by-taps
 * does, that each move the player aimed at is the one the game played, once. Halfway through, the page is
 * reloaded, and the level must come back with the same moves and counter. At the end: three stars, saved.
 *
 * Touches are sent through the browser's own touch input (Chrome DevTools Protocol), so the browser makes
 * the pointer and touch events, cancel included, with their own time stamps. Only the lost lift is made by
 * hand, as a pointerdown with no pointerup (no browser input can lose a lift on purpose).
 */

/** The kinds of cut-off, in the order they are dealt out to the touches of a level. */
const CUTS = ['cancel', 'cancel-moved', 'hidden-cancel', 'hidden-lift', 'blur-cancel', 'blur-lift', 'second-finger', 'no-up'] as const;
type Cut = (typeof CUTS)[number];
/** These end with a real lift, so they are the player's tap itself. The rest must do nothing. */
const LIFTS: ReadonlySet<Cut> = new Set(['hidden-lift', 'blur-lift']);

/**
 * One level of each way of playing: the boat levels (figures and a row button: 1, 2, 6, 7, 11), jugs by
 * buttons (3), lift-and-drop stacks (4, 22), the bridge with its name labels (5), coins (12), jumps (13),
 * the ice with its arrows (15), mirrors (17), logs (18, whose taps go through its drag code), tiles that
 * swap (19), crickets (21), and the last five's kinds (31 to 35). E2E_CUT_LEVELS narrows it: "1,18".
 */
const CUT_LEVELS = (process.env.E2E_CUT_LEVELS ?? '1,2,3,4,5,6,7,11,12,13,15,17,18,19,21,22,31,32,33,34,35').split(',').map(Number);

/** Every pointer, touch, click and page event the page sees, with its own time stamp, for the record. */
const EVENT_LOG = () => {
  const w = window as any;
  w.__cutLog = [] as string[];
  const keep = (e: Event) => {
    const p = e as PointerEvent;
    const id = typeof p.pointerId === 'number' ? ` #${p.pointerId}` : '';
    const at = 'clientX' in p ? ` (${Math.round(p.clientX)}, ${Math.round(p.clientY)})` : '';
    w.__cutLog.push(`${e.timeStamp.toFixed(1)} ${e.type}${id}${at}`);
    if (w.__cutLog.length > 4000) w.__cutLog.splice(0, 1000);
  };
  for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'click', 'blur', 'focus']) window.addEventListener(t, keep, true);
  document.addEventListener('visibilitychange', keep, true);
};

/** The page hidden or shown, as when the app goes to the background and comes back. */
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((h) => {
    if (h) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    } else {
      delete (document as any).visibilityState;
      delete (document as any).hidden;
    }
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** The window losing focus or getting it back, as when Control Center or a banner is pulled down. */
async function setBlurred(page: Page, blurred: boolean) {
  await page.evaluate((b) => window.dispatchEvent(new FocusEvent(b ? 'blur' : 'focus')), blurred);
}

/** The level's state, by its own rules' key, its move count, and whether it is busy. */
async function where(page: Page) {
  return page.evaluate(() => {
    const s = window.__riddle!.getState();
    return { key: s.level.rules.key(s.history[s.history.length - 1]), moves: s.moves.length, busy: s.busy, kind: s.status.kind };
  });
}

/** A second point for a second finger: `d` pixels to the side, kept on the screen. */
function beside(at: Point, size: { width: number; height: number }, d = 70): Point {
  const x = at.x + d < size.width - 4 ? at.x + d : at.x - d;
  return { x, y: Math.min(size.height - 4, Math.max(4, at.y + 20)) };
}

/** One record of a cut-off touch: what it was, where, what the page saw, and what it changed. */
interface CutRecord {
  step: number;
  cut: Cut;
  what: string;
  at: Point;
  events: string[];
  changed: string | null;
}

/** The player's touches, each with a cut-off touch made first (or in its place). */
class CutTaps extends Taps {
  dealt = 0;
  readonly cuts: CutRecord[] = [];
  private cdp: CDPSession | null = null;

  private async touch(type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Point[] = []) {
    this.cdp ??= await this.page.context().newCDPSession(this.page);
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), id: i + 1 })) });
  }

  async close() {
    await this.cdp?.detach().catch(() => {});
    this.cdp = null;
  }

  /**
   * True after a lost lift, until the next cut-off. The lost lift's pointer is then ended (pointercancel), after
   * the player's next tap was made with it still down: the camera's controls would otherwise count it as a
   * finger for good, and take every later one-finger slide for a pinch (camera-after-lost-lift.spec.ts checks
   * that apart), which would move the camera under the player's aim.
   */
  private ghost = false;

  /** Makes one cut-off touch of this kind at `at`. For a lift kind, this is the tap itself. */
  async cutOff(cut: Cut, at: Point) {
    const page = this.page;
    if (this.ghost) {
      this.ghost = false;
      await page.evaluate((id) => {
        const c = document.querySelector('canvas');
        (c ?? document.body).dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, cancelable: true, composed: true, pointerId: id, pointerType: 'touch', isPrimary: true }));
      }, FAKE_POINTER);
      await waitCameraStill(page);
    }
    switch (cut) {
      case 'cancel':
        await this.touch('touchStart', [at]);
        await page.waitForTimeout(160);
        await this.touch('touchCancel');
        break;
      case 'cancel-moved':
        // The finger slid away and back (a camera turn begun, and undone) before the system took the touch.
        // Away and back, so that the camera ends where it was and the player's aim still holds.
        await this.touch('touchStart', [at]);
        await page.waitForTimeout(80);
        for (const dx of [6, 12, 18, 24, 18, 12, 6, 0]) {
          await this.touch('touchMove', [{ x: at.x + dx, y: at.y }]);
          await page.waitForTimeout(30);
        }
        await this.touch('touchCancel');
        await waitCameraStill(page);
        break;
      case 'hidden-cancel':
        // Sent to the background mid-touch: the page is hidden, the touch is cancelled, and the app comes back.
        await this.touch('touchStart', [at]);
        await page.waitForTimeout(100);
        await setHidden(page, true);
        await this.touch('touchCancel');
        await page.waitForTimeout(400);
        await setHidden(page, false);
        break;
      case 'hidden-lift':
        // Hidden and shown again while the finger stayed down; then it lifts: one tap.
        await this.touch('touchStart', [at]);
        await page.waitForTimeout(80);
        await setHidden(page, true);
        await page.waitForTimeout(300);
        await setHidden(page, false);
        await this.touch('touchEnd');
        break;
      case 'blur-cancel':
        await this.touch('touchStart', [at]);
        await page.waitForTimeout(100);
        await setBlurred(page, true);
        await this.touch('touchCancel');
        await page.waitForTimeout(300);
        await setBlurred(page, false);
        break;
      case 'blur-lift':
        await this.touch('touchStart', [at]);
        await page.waitForTimeout(80);
        await setBlurred(page, true);
        await page.waitForTimeout(200);
        await setBlurred(page, false);
        await this.touch('touchEnd');
        break;
      case 'second-finger': {
        // A second finger lands, the first lifts, then the second: a two-finger gesture, no tap.
        const other = beside(at, this.size);
        await this.touch('touchStart', [at]);
        await page.waitForTimeout(100);
        await this.touch('touchStart', [at, other]);
        await page.waitForTimeout(100);
        // The first finger lifts: only the second is left, and CDP numbers points by their place, so it
        // is sent with the second's number by keeping an empty first slot out (dispatch by id below).
        await this.cdp!.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: Math.round(other.x), y: Math.round(other.y), id: 2 }] });
        await page.waitForTimeout(100);
        await this.touch('touchEnd');
        break;
      }
      case 'no-up':
        // A press whose lift never comes: a pointerdown alone (the browser cannot be made to lose one).
        await page.evaluate(
          ([x, y, id]) => {
            const el = document.elementFromPoint(x, y) ?? document.body;
            el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: id, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 }));
          },
          [at.x, at.y, FAKE_POINTER] as const,
        );
        this.ghost = true;
        break;
    }
  }

  /** The next kind of cut-off, dealt in turn. */
  private deal(): Cut {
    return CUTS[this.dealt++ % CUTS.length];
  }

  /** A cut-off that must do nothing: made, then the level checked to be just as it was. */
  private async idleCut(cut: Cut, at: Point, what: string) {
    const page = this.page;
    const before = await where(page);
    const mark = await page.evaluate(() => (window as any).__cutLog.length as number);
    await this.cutOff(cut, at);
    // Long enough for a move to start, and for anything that was going to answer to have answered.
    await page.waitForTimeout(500);
    const after = await where(page);
    const events = await page.evaluate((m) => (window as any).__cutLog.slice(m) as string[], mark);
    const changed =
      after.moves !== before.moves || after.key !== before.key
        ? `moves ${before.moves} -> ${after.moves}, state ${after.key === before.key ? 'same' : 'changed'}`
        : after.busy && !before.busy
          ? 'the level was left busy'
          : null;
    this.cuts.push({ step: this.step, cut, what, at, events, changed });
    if (changed) throw new TapFault('wrong-move', this.step, `a touch cut off by "${cut}" on ${what} at (${Math.round(at.x)}, ${Math.round(at.y)}) changed the level: ${changed}. Events: ${events.join(', ')}`);
    await waitIdle(page);
  }

  /**
   * One touch of the player, with a cut-off touch dealt to it: made first and checked to do nothing, or, for a
   * lift kind, made in place of the touch screen's tap and checked by the move that follows.
   */
  private async withCut<T>(at: Point, what: string, real: () => Promise<T>): Promise<T> {
    const cut = this.deal();
    if (!LIFTS.has(cut)) {
      await this.idleCut(cut, at, what);
      return real();
    }
    const mark = await this.page.evaluate(() => (window as any).__cutLog.length as number);
    const screen = this.page.touchscreen;
    const tap = screen.tap;
    screen.tap = async () => this.cutOff(cut, at);
    try {
      return await real();
    } finally {
      screen.tap = tap;
      const events = await this.page.evaluate((m) => (window as any).__cutLog.slice(m) as string[], mark);
      this.cuts.push({ step: this.step, cut, what, at, events, changed: 'taken as the tap (checked by the move that follows)' });
    }
  }

  async tapAt(at: Point, what: string): Promise<TapRecord> {
    const onCanvas = await this.page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', [at.x, at.y] as const);
    if (!onCanvas) return super.tapAt(at, what);
    return this.withCut(at, what, () => super.tapAt(at, what));
  }

  async tapButton(button: Locator, what: string, timeout = 15_000): Promise<void> {
    // A page button (a level's "Row across", a name label) gets its cut-off too, at its middle.
    const box = await button
      .waitFor({ state: 'visible', timeout })
      .then(() => button.boundingBox())
      .catch(() => null);
    if (!box) return super.tapButton(button, what, timeout);
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    return this.withCut(at, what, () => super.tapButton(button, what, timeout));
  }
}

async function openLevel(page: Page, level: LevelCase, onStart?: () => void) {
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title, onStart);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
}

for (const level of LEVELS.filter((l) => CUT_LEVELS.includes(l.number))) {
  const nn = String(level.number).padStart(2, '0');
  test(`level ${nn} ${level.id}: won by taps with every touch cut off once first`, async ({ page, faults }, testInfo) => {
    const player = PLAYERS[level.id];
    expect(player, `a real-tap player for ${level.id}`).toBeTruthy();
    const pageFault = KNOWN_FAULTS[level.id];
    if (pageFault?.when === 'start') faults.knownPattern = pageFault.pageError;
    const size = page.viewportSize()!;
    const taps = new CutTaps(page, level, size);
    // Each level starts the round of kinds at another place, so short levels share them out between them.
    taps.dealt = level.number + (size.width < 700 ? 3 : 0);
    const half = Math.floor(level.moves.length / 2);
    const out = { level: level.number, id: level.id, size: `${size.width}x${size.height}`, moves: level.moves.length, won: false, reload: null as null | string, fault: null as null | string };
    const keep = () => {
      const dir = join(testInfo.project.outputDir, 'cut-off', testInfo.project.name);
      mkdirSync(dir, { recursive: true });
      const byCut = Object.fromEntries(CUTS.map((c) => [c, taps.cuts.filter((r) => r.cut === c).length]));
      writeFileSync(join(dir, `${nn}-${level.id}.json`), JSON.stringify({ ...out, byCut, cuts: taps.cuts, touches: taps.log }, null, 1));
    };

    await page.addInitScript(READ_SCENE);
    await page.addInitScript(ALLOW_FAKE_POINTER, FAKE_POINTER);
    await page.addInitScript(EVENT_LOG);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await openLevel(page, level, () => {
      if (pageFault?.when === 'start') faults.knownOpen = true;
    });

    try {
      await player.setup?.(taps);
      for (const [i, move] of level.moves.entries()) {
        taps.step = i + 1;
        if (i === half && half > 0) {
          // Reload in the middle of the level: it must come back with the moves made, cut-offs and all.
          const was = await where(page);
          await page.reload();
          await openLevel(page, level);
          const now = await where(page);
          out.reload = `before: ${was.moves} moves; after: ${now.moves} moves, state ${now.key === was.key ? 'the same' : 'changed'}`;
          expect(now.moves, 'moves kept through the reload').toBe(was.moves);
          expect(now.key, 'state kept through the reload').toBe(was.key);
          await expectCounter(page, was.moves, level.moves.length);
          await player.setup?.(taps);
        }
        const before = await taps.snapshot();
        expect(before.moves.length, 'moves made before this step').toBe(i);
        await player.move(taps, move, before.state, i);
        try {
          await page.waitForFunction((n) => window.__riddle!.getState().moves.length >= n, i + 1, { timeout: 12_000 });
        } catch {
          throw new TapFault('no-move', i + 1, `no move followed the touches for ${JSON.stringify(move)}. Last touch: ${taps.lastTouch()}`);
        }
        await page.waitForTimeout(300);
        const after = await page.evaluate(
          ([prev, want]) => {
            const s = window.__riddle!.getState();
            const r = s.level.rules;
            return { count: s.moves.length, played: s.moves[s.moves.length - 1], same: r.key(s.history[s.history.length - 1]) === r.key(r.apply(prev, want)) };
          },
          [before.state, move] as const,
        );
        if (after.count !== i + 1 || !after.same) {
          throw new TapFault('wrong-move', i + 1, `aimed at ${JSON.stringify(move)}, the game played ${JSON.stringify(after.played)} (${after.count} moves). Last touch: ${taps.lastTouch()}`);
        }
        if (i === 0 && pageFault?.when === 'start') faults.knownOpen = false;
        await waitIdle(page);
      }
      await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
      const end = await taps.snapshot();
      expect(end.moves.length, 'won in the shortest number of moves: no move lost or doubled').toBe(level.moves.length);
      expect((await savedStars(page))[level.id], 'stars saved on the device').toBe(3);
      out.won = true;
    } catch (e) {
      out.fault = e instanceof Error ? e.message : String(e);
      const dir = join(testInfo.project.outputDir, 'cut-off', testInfo.project.name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${nn}-${level.id}-fault.png`), await page.screenshot());
      throw e;
    } finally {
      keep();
      await taps.close();
    }
    expectClean(faults);
  });
}
