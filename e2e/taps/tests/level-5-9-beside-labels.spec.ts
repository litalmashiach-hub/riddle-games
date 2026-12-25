import { writeFileSync } from 'node:fs';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, waitCameraStill, waitIdle, type Point } from '../harness';

/**
 * Levels 5 and 9, by real touches (docs/real-tap-tests.md): a touch on the scene next to a name label is the scene's.
 *
 * Chromium moves a touch that lands on the scene just outside a name label's touch area onto that label ("touch
 * adjustment": the press as well as the click), and the label then picked its owner: on a small iPhone held sideways,
 * 8 times in 8 such touches on level 5 and 13 in 13 on level 9, on open ground where the scene has nothing. Level 11
 * had the same, where it boarded the Son in place of the empty raft's warning. A label now hands a press that lies on
 * no label's drawing and no label's touch area on to the scene, as level 11's does.
 *
 * Checked: at every spot just outside a name label's touch area where the scene is on top, a tap does exactly what
 * the same tap does with the labels taking no touches at all (who is picked, any move, any refusal note). Then each
 * name label still picks its owner by a tap on its drawing, by a mouse click, by Enter, by Space and by a press with
 * no finger (a screen reader's), and a second tap puts them back.
 */

/** How long a tap's answer may take to show: the pick, the note, or a move. */
const ANSWER_MS = 900;
/** A name label's button: its unseen touch pad first, then its drawing. (Other buttons, such as the bar's toggles, are not.) */
const LABEL = 'button[aria-pressed]:has(> span[aria-hidden]:first-child + *)';

for (const id of ['bridge-and-torch', 'bridge-five']) {
  const level = LEVELS.find((l) => l.id === id)!;
  test(`level ${level.number}: taps beside the name labels are the scene's, and the labels still pick`, async ({ page }) => {
    test.setTimeout(1_500_000);
    const size = page.viewportSize()!;
    await page.addInitScript(READ_SCENE);
    await page.addInitScript(() => {
      const w = window as any;
      // Where each real press landed: a label, or the page element under it.
      w.__downs = [] as string[];
      window.addEventListener(
        'pointerdown',
        (e) => {
          if (!e.isTrusted) return;
          const b = (e.target as Element)?.closest?.('button[aria-pressed]:has(> span[aria-hidden]:first-child + *)');
          w.__downs.push(b ? `label:${b.getAttribute('aria-label')}` : (e.target as Element).tagName);
        },
        true,
      );
      // Every refusal note the scene speaks (RefusalMark's live region).
      w.__said = [] as string[];
      new MutationObserver(() => {
        for (const r of document.querySelectorAll('[data-refusal-spoken]')) {
          const t = (r.textContent ?? '').trim();
          if (t && (r as any).__last !== t) w.__said.push(t);
          (r as any).__last = t;
        }
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${id}`);
    await waitForSession(page, id);
    await passRulesCard(page, level.title);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    await waitIdle(page);
    /** Waits, up to 5 seconds, until no name label has moved for 300 ms (level 5's pads carry no `data-touch-pad`). */
    const labelsAtRest = async () => {
      let last = '';
      for (const end = Date.now() + 5000; Date.now() < end; await page.waitForTimeout(150)) {
        const now = await page.evaluate((sel) =>
          [...document.querySelectorAll(sel)]
            .map((b) => {
              const r = b.getBoundingClientRect();
              return `${Math.round(r.x)},${Math.round(r.y)}`;
            })
            .join(';'),
          LABEL,
        );
        if (now === last) {
          await page.waitForTimeout(150);
          return;
        }
        last = now;
      }
    };
    await labelsAtRest();

    const moves = () => page.evaluate(() => window.__riddle!.getState().moves.length as number);
    const picked = () => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('aria-label')!).sort(), LABEL);
    const counts = () => page.evaluate(() => ({ downs: (window as any).__downs.length as number, said: (window as any).__said.length as number }));
    /** Nobody picked, no move made, labels at rest; long enough after for a new pick of the same person to count. */
    const reset = async () => {
      if ((await moves()) > 0) await page.evaluate(() => (window as any).__riddle.restart?.());
      await page.evaluate((sel) => document.querySelectorAll<HTMLButtonElement>(sel).forEach((b) => b.getAttribute('aria-pressed') === 'true' && b.click()), LABEL);
      await waitIdle(page);
      await expect.poll(picked, { timeout: 5_000 }).toEqual([]);
      await page.waitForTimeout(700);
      await labelsAtRest();
    };
    /** With `off`, no name label takes a touch: what the scene alone does with a tap. */
    const labelsOff = (off: boolean) =>
      page.evaluate(([off, sel]) => {
        let s = document.getElementById('qa-labels-off');
        if (off && !s) {
          s = document.createElement('style');
          s.id = 'qa-labels-off';
          s.textContent = `${sel} { pointer-events: none !important; }`;
          document.head.appendChild(s);
        } else if (!off) s?.remove();
      }, [off, LABEL] as const);
    type Box = { x: number; y: number; w: number; h: number };
    const labelBoxes = () =>
      page.evaluate((sel) =>
        // Each label's button holds its unseen touch pad first, then its drawing.
        [...document.querySelectorAll<HTMLButtonElement>(sel)].map((button) => {
          const pad = button.children[0] as HTMLElement;
          const drawing = button.children[1] as HTMLElement;
          const box = (e: Element) => {
            const r = e.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height };
          };
          return { name: button.getAttribute('aria-label')!, live: !button.disabled && getComputedStyle(button).pointerEvents !== 'none', drawing: box(drawing), pad: box(pad) };
        }),
      LABEL);
    const inside = (p: Point, b: Box) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    /** What the scene has on top at a point, three looks running: its first listening object, or '' for nothing; null where the scene isn't on top or the look changes. */
    const steadyHit = async (at: Point): Promise<string | null> => {
      let seen: string | undefined;
      for (let k = 0; k < 3; k++) {
        const { top, hit } = await page.evaluate(([x, y]) => ({ top: document.elementFromPoint(x, y)?.tagName === 'CANVAS', hit: window.__taps.firstHit(x, y)?.uuid ?? '' }), [at.x, at.y] as const);
        if (!top || (seen !== undefined && seen !== hit)) return null;
        seen = hit;
        await page.waitForTimeout(100);
      }
      return seen!;
    };
    /** One real tap at a point, and what it did. */
    const tapOnce = async (at: Point) => {
      const c0 = await counts();
      const m0 = await moves();
      await page.touchscreen.tap(at.x, at.y);
      await page.waitForTimeout(ANSWER_MS);
      await waitIdle(page);
      const { downs, said } = await page.evaluate(([d, s]) => ({ downs: (window as any).__downs.slice(d), said: (window as any).__said.slice(s) }), [c0.downs, c0.said] as const);
      return { downs: downs as string[], picked: await picked(), moved: (await moves()) - m0, said: said as string[] };
    };
    const same = (a: Awaited<ReturnType<typeof tapOnce>>, b: Awaited<ReturnType<typeof tapOnce>>) =>
      a.moved === b.moved && a.picked.join('|') === b.picked.join('|') && a.said.join('|') === b.said.join('|');

    // 1. Spots 5 and 12 points outside each name label's 44-point touch area, where the scene is on top.
    const boxes = await labelBoxes();
    expect(boxes.filter((b) => b.live).length, 'name labels that take taps').toBeGreaterThanOrEqual(4);
    const spots: Point[] = [];
    const seen = new Set<string>();
    for (const b of boxes.filter((b) => b.live)) {
      const cx = b.pad.x + b.pad.w / 2;
      const cy = b.pad.y + b.pad.h / 2;
      const hw = b.pad.w / 2;
      const hh = b.pad.h / 2;
      for (const dx of [-(hw + 12), -(hw + 5), 0, hw + 5, hw + 12])
        for (const dy of [-(hh + 12), -(hh + 5), 0, hh + 5, hh + 12]) {
          if (dx === 0 && dy === 0) continue;
          const p = { x: Math.round(cx + dx), y: Math.round(cy + dy) };
          const k = `${p.x},${p.y}`;
          if (p.x < 3 || p.y < 3 || p.x > size.width - 3 || p.y > size.height - 3 || seen.has(k)) continue;
          seen.add(k);
          spots.push(p);
        }
    }
    const rows: { at: Point; hit: string; scene: Awaited<ReturnType<typeof tapOnce>>; live: Awaited<ReturnType<typeof tapOnce>> }[] = [];
    let unclear = 0;
    for (const at of spots) {
      await reset();
      if ((await labelBoxes()).some((o) => inside(at, o.drawing))) continue;
      const hit = await steadyHit(at);
      if (hit === null) continue;
      // What the scene alone does here.
      await labelsOff(true);
      const scene = await tapOnce(at);
      await labelsOff(false);
      await reset();
      // The same spot must still be the scene's, with the same thing under it.
      if ((await labelBoxes()).some((o) => inside(at, o.drawing)) || (await steadyHit(at)) !== hit || scene.downs.some((d) => d !== 'CANVAS')) {
        unclear++;
        continue;
      }
      const live = await tapOnce(at);
      rows.push({ at, hit, scene, live });
    }
    await reset();
    if (process.env.QA_OUT_DIR) writeFileSync(`${process.env.QA_OUT_DIR}/beside-${id}-${size.width}x${size.height}.json`, JSON.stringify({ unclear, rows }, null, 1));
    const movedOn = rows.filter((r) => r.live.downs.some((d) => d.startsWith('label:')));
    const wrong = rows.filter((r) => !same(r.scene, r.live));
    const fmt = (r: (typeof rows)[number]) =>
      `(${r.at.x}, ${r.at.y}) on ${r.hit ? 'a listening object' : 'nothing'}, press on ${r.live.downs.join('+')}: scene alone picked [${r.scene.picked}] said [${r.scene.said}] moves ${r.scene.moved}; with labels picked [${r.live.picked}] said [${r.live.said}] moves ${r.live.moved}`;
    test.info().annotations.push({
      type: 'beside labels',
      description: `${rows.length} spots (${rows.filter((r) => r.hit).length} on something that listens); ${movedOn.length} presses moved onto a label; ${wrong.length} did other than the scene alone; ${unclear} spots unclear (skipped)`,
    });
    for (const r of wrong) test.info().annotations.push({ type: 'wrong', description: fmt(r) });
    expect(rows.length, 'spots just outside the name labels\' touch areas').toBeGreaterThanOrEqual(20);
    expect(wrong.map(fmt), 'taps beside the labels do what the scene alone does').toEqual([]);

    // 2. Each name label picks its owner, and only them, by a tap on its drawing, a mouse click, Enter, Space and a
    // press with no finger; the same again puts them back.
    const names = boxes.filter((b) => b.live).map((b) => b.name);
    for (const name of names) {
      const button = page.getByRole('button', { name, exact: true });
      const drawingMiddle = async () => {
        await labelsAtRest();
        const b = (await button.locator(':scope > :nth-child(2)').boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };
      const ways: [string, () => Promise<void>][] = [
        ['a tap on its drawing', async () => {
          const at = await drawingMiddle();
          await page.touchscreen.tap(at.x, at.y);
        }],
        ['a mouse click', async () => {
          const at = await drawingMiddle();
          await page.mouse.click(at.x, at.y);
        }],
        ['Enter', async () => {
          await button.focus();
          await page.keyboard.press('Enter');
        }],
        ['Space', async () => {
          await button.focus();
          await page.keyboard.press('Space');
        }],
        ['a press with no finger', () => button.evaluate((b) => (b as HTMLButtonElement).click())],
      ];
      for (const [how, press] of ways) {
        await reset();
        await press();
        await expect.poll(picked, { message: `${how} on the label of ${name} picks them alone`, timeout: 3_000 }).toEqual([name]);
        await page.waitForTimeout(700);
        await press();
        await expect.poll(picked, { message: `${how} on the label of ${name} again puts them back`, timeout: 3_000 }).toEqual([]);
      }
    }
    expect(await moves()).toBe(0);
  });
}
