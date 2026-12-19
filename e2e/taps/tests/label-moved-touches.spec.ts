import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, waitCameraStill, waitIdle, type Point } from '../harness';

/**
 * Levels 5, 9 and 11, by real touches (docs/real-tap-tests.md): a touch that the browser moves onto a name label from
 * the scene beside it is handed on to the scene, and that hand-over leaves nothing behind for other fingers.
 *
 * Chromium moves a touch on open ground just outside a label's touch area onto the label ("touch adjustment"), and
 * the label hands it on to the scene (level-5-9-beside-labels.spec.ts, level-11-raft-middle.spec.ts). The first
 * hand-over sent on the lift of whichever finger lifted next on that label, or (level 5) only while no other label
 * was pressed, and kept one record for all of level 5's labels. So, in the test browser on a small iPhone held
 * sideways:
 * - a thumb held beside a label while the other thumb tapped a label (level 5: any label; levels 9 and 11: the same
 *   one) left the camera waiting for a finger that had lifted: every later one-finger drag zoomed instead of turning;
 * - a tap beside one label, then a quick tap on another, with clicks late (a busy phone), picked both (level 5);
 * - after a tap beside a label that the scene took, a screen reader's press on that label was lost once (level 5).
 */

const LABEL = 'button[aria-pressed]:has(> span[aria-hidden]:first-child + *)';
/** How late each name label's click is handed over in the late-click check. */
const LATE_MS = 400;

const INIT = () => {
  const w = window as any;
  w.__lateMs = 0;
  w.__downs = [] as string[];
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isTrusted) return;
      const b = (e.target as Element)?.closest?.('button[aria-pressed]');
      w.__downs.push(b ? `label:${b.getAttribute('aria-label')}` : (e.target as Element).tagName);
    },
    true,
  );
  // With __lateMs set, a real click on a name label is held back that long, then handed over with its own pointer's
  // number, as a busy phone does (late-click.spec.ts does the same).
  window.addEventListener(
    'click',
    (e) => {
      const c = e as PointerEvent;
      if (!e.isTrusted || !w.__lateMs) return;
      if (!(c.target as Element)?.closest?.('button[aria-pressed]')) return;
      c.stopImmediatePropagation();
      c.preventDefault();
      const t = c.target!;
      const init = { bubbles: true, cancelable: true, composed: true, view: window, detail: c.detail, clientX: c.clientX, clientY: c.clientY, screenX: c.screenX, screenY: c.screenY, button: c.button, pointerId: c.pointerId, pointerType: c.pointerType, isPrimary: c.isPrimary };
      setTimeout(() => t.dispatchEvent(new PointerEvent('click', init)), w.__lateMs);
    },
    true,
  );
};

for (const id of ['bridge-and-torch', 'bridge-five', 'family-crossing']) {
  const level = LEVELS.find((l) => l.id === id)!;
  test(`level ${level.number}: a touch moved onto a name label leaves no finger, pick or record behind`, async ({ page }) => {
    test.setTimeout(600_000);
    const size = page.viewportSize()!;
    await page.addInitScript(READ_SCENE);
    await page.addInitScript(INIT);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${id}`);
    await waitForSession(page, id);
    await passRulesCard(page, level.title);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    await waitIdle(page);
    await page.waitForTimeout(1500);

    const picked = () => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('aria-label')!).sort(), LABEL);
    const downs = () => page.evaluate(() => (window as any).__downs.slice() as string[]);
    const moves = () => page.evaluate(() => window.__riddle!.getState().moves.length as number);
    const reset = async () => {
      await page.evaluate(() => ((window as any).__lateMs = 0));
      // Level 5 lets a second toggle of one explorer within 450 ms be (a double tap): give the last one time.
      await page.waitForTimeout(700);
      if ((await moves()) > 0) await page.evaluate(() => (window as any).__riddle.restart?.());
      await page.evaluate((sel) => document.querySelectorAll<HTMLButtonElement>(sel).forEach((b) => b.getAttribute('aria-pressed') === 'true' && b.click()), LABEL);
      await waitIdle(page);
      await expect.poll(picked, { timeout: 5_000 }).toEqual([]);
      await page.waitForTimeout(900);
    };
    const drawingMiddle = (name: string) =>
      page.evaluate(([sel, name]) => {
        const b = [...document.querySelectorAll(sel)].find((b) => b.getAttribute('aria-label') === name)!;
        const r = b.children[1].getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }, [LABEL, name] as const);
    const names = await page.evaluate((sel) => [...document.querySelectorAll<HTMLButtonElement>(sel)].filter((b) => !b.disabled).map((b) => b.getAttribute('aria-label')!), LABEL);
    expect(names.length, 'name labels that take taps').toBeGreaterThanOrEqual(4);

    /**
     * Spots 5 points outside a label's touch area, where the scene is on top, whose real press Chromium moves onto
     * that label: `listening` says whether something in the scene listens there. Each is tapped once to find out.
     */
    const movedSpots = async (listening: boolean, want: number) => {
      const pads = await page.evaluate((sel) =>
        [...document.querySelectorAll<HTMLButtonElement>(sel)].filter((b) => !b.disabled).map((b) => {
          const r = b.children[0].getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        }), LABEL);
      const found: { at: Point; label: string }[] = [];
      for (const b of pads) {
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2, hw = b.w / 2, hh = b.h / 2;
        for (const dx of [-(hw + 5), 0, hw + 5])
          for (const dy of [-(hh + 5), 0, hh + 5]) {
            if ((dx === 0 && dy === 0) || found.length >= want) continue;
            const at = { x: Math.round(cx + dx), y: Math.round(cy + dy) };
            if (at.x < 3 || at.y < 3 || at.x > size.width - 3 || at.y > size.height - 3) continue;
            const ok = await page.evaluate(([x, y, l]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS' && !!window.__taps.firstHit(x, y) === l, [at.x, at.y, listening] as const);
            if (!ok) continue;
            const n0 = (await downs()).length;
            await page.touchscreen.tap(at.x, at.y);
            await page.waitForTimeout(900);
            await waitIdle(page);
            const label = (await downs()).slice(n0).find((d) => d.startsWith('label:'))?.slice('label:'.length);
            await reset();
            if (label) found.push({ at, label });
          }
      }
      return found;
    };

    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, points: (Point & { id: number })[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points } as any);
    const dragTurns = async (what: string) => {
      await waitCameraStill(page);
      const cam0 = (await page.evaluate(() => window.__taps.camera()))!;
      const f = { x: Math.round(size.width * 0.84), y: Math.round(size.height * 0.8) };
      const drag = async (by: number) => {
        await touch('touchStart', [{ ...f, id: 5 }]);
        for (let i = 1; i <= 15; i++) {
          await touch('touchMove', [{ x: f.x + (i * by) / 15, y: f.y, id: 5 }]);
          await page.waitForTimeout(16);
        }
        await touch('touchEnd', []);
        await page.waitForTimeout(1500);
      };
      await drag(-150);
      const cam1 = (await page.evaluate(() => window.__taps.camera()))!;
      // And back, so the next look starts where this one did (the view turns only so far).
      await drag(150);
      const dist = (c: number[]) => Math.hypot(c[0], c[1], c[2]);
      const turned = Math.hypot(cam1[0] - cam0[0], cam1[1] - cam0[1], cam1[2] - cam0[2]);
      // A one-finger drag turns the view round its target: the camera moves, at about the same distance.
      expect(turned, `${what}: a one-finger drag moves the view`).toBeGreaterThan(0.5);
      expect(Math.abs(dist(cam1) - dist(cam0)), `${what}: a one-finger drag turns the view and doesn't zoom`).toBeLessThan(1);
    };

    // 1. A tap beside one label, then a quick tap on another label's drawing, both clicks handed over late: only the
    // second label's owner is picked.
    {
      await reset();
      let done = false;
      for (const open of await movedSpots(false, 4)) {
        await reset();
        const other = names.find((n) => n !== open.label)!;
        const otherAt = await drawingMiddle(other);
        const n0 = (await downs()).length;
        await page.evaluate((ms) => ((window as any).__lateMs = ms), LATE_MS);
        await page.touchscreen.tap(open.at.x, open.at.y);
        await page.waitForTimeout(150);
        await page.touchscreen.tap(otherAt.x, otherAt.y);
        await page.waitForTimeout(LATE_MS + 1500);
        await waitIdle(page);
        // The browser doesn't move every press at a spot the same way: a spot counts once its press came to the label.
        if ((await downs()).slice(n0)[0] !== `label:${open.label}`) continue;
        expect(await picked(), `a tap beside ${open.label}'s label, then one on ${other}'s, clicks ${LATE_MS} ms late`).toEqual([other]);
        done = true;
        break;
      }
      expect(done, 'a tap beside a label whose press came to that label').toBe(true);
    }

    // 2. A thumb held just beside a label (its press moved onto the label), while the other thumb taps a label, the
    // same one or another; then the first thumb lifts. A one-finger drag still turns the view.
    for (const same of [true, false]) {
      // The browser doesn't move every press at a spot the same way: a spot counts once the held thumb's press came
      // to the label.
      await reset();
      const spots = await movedSpots(false, 4);
      let held: (typeof spots)[number] | undefined;
      let second = '';
      for (const open of spots) {
        await reset();
        second = same ? open.label : names.find((n) => n !== open.label)!;
        const at = await drawingMiddle(second);
        const n0 = (await downs()).length;
        await touch('touchStart', [{ ...open.at, id: 1 }]);
        await page.waitForTimeout(80);
        await touch('touchStart', [{ ...open.at, id: 1 }, { ...at, id: 2 }]);
        await page.waitForTimeout(80);
        await touch('touchEnd', [{ ...at, id: 2 }]);
        await page.waitForTimeout(80);
        await touch('touchEnd', []);
        await page.waitForTimeout(900);
        await waitIdle(page);
        const d = (await downs()).slice(n0);
        expect(d[1], 'the other thumb came to its label').toBe(`label:${second}`);
        if (d[0] === `label:${open.label}`) {
          held = open;
          break;
        }
      }
      expect(held, 'a thumb held beside a label whose press came to that label').toBeTruthy();
      await reset();
      await dragTurns(`after a thumb held beside ${held!.label}'s label while the other tapped ${same ? 'the same label' : `${second}'s`}`);
    }
    await reset();
    await dragTurns('a one-finger drag by itself');

    // 3. Level 5: after a tap beside a label that something in the scene took, a press on that label with no finger
    // behind it but a click count of 1 (as a screen reader may send) picks the label's owner. (Levels 9 and 11 let
    // such a press be, as a tap's click with no finger down on the label, as they always have; a key or a screen
    // reader's press with a click count of 0 picks there.)
    if (id !== 'bridge-and-torch') return;
    const listening = await movedSpots(true, 2);
    expect(listening.length, 'spots on something that listens whose press is moved onto a label').toBeGreaterThan(0);
    for (const s of listening) {
      await reset();
      await page.touchscreen.tap(s.at.x, s.at.y);
      await page.waitForTimeout(900);
      await waitIdle(page);
      await reset();
      await page.evaluate(([sel, name]) => {
        const b = [...document.querySelectorAll(sel)].find((b) => b.getAttribute('aria-label') === name)!;
        b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 1 }));
      }, [LABEL, s.label] as const);
      await expect.poll(picked, { message: `a no-finger press on ${s.label}'s label after a tap at (${s.at.x}, ${s.at.y})`, timeout: 3_000 }).toEqual([s.label]);
    }
  });
}
