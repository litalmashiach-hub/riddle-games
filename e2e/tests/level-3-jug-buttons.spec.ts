import type { Page } from '@playwright/test';
import { SYSTEM_BODY, setSystemBodySize } from '../textFit';
import { expect, playMove, test } from './fixtures';

/**
 * Level 3's buttons over a held jug (Fill, Pour, Empty), which Endless Jugs shows too, as it plays in level 3's scene.
 *
 * They were drawn 40.5 points high, with an unseen pad to take touches over 44, and kept their size whatever
 * text size the player had set. Now each is drawn at least 44 by 44 points and its words grow with that setting,
 * to twice their size at the accessibility sizes, where each button keeps one word of its label so that the
 * three still stand in a row above the jugs (levels/03-two-jugs/src/Scene.tsx).
 *
 * Measured here on the drawing itself, as Apple's audit does, for each jug, at five text sizes, in level 3 and in
 * two riddles of Endless Jugs (run 3's first has one-figure jugs, run 62's two-figure ones): the size of each button,
 * that its words have grown, and that the three buttons lie apart from each other, from what each jug holds
 * ("0 / 5 L"), from the move counter and from every other button, inside the screen and inside the safe areas of
 * an iPhone held sideways. Then a button is pressed by a real tap and the move is counted.
 */

/** Where the jugs stand. From levels/03-two-jugs/src/layout.ts (HOME). */
const JUGS = { small: [4.15, 0.6, 0.7], big: [5.45, 0.6, 0.7] } as const;

/**
 * The safe area of an iPhone with a notch or an island, held sideways, in points: the sensor housing on one side
 * (59 on the largest phones) and the home indicator below. Chromium has no such insets, so they are held to here.
 */
const SAFE = { side: 59, bottom: 21 };

interface Box {
  name: string;
  x: number;
  y: number;
  right: number;
  bottom: number;
  /** The size of its words, in points. 0 for what is no jug button. */
  font: number;
  /** The words drawn on it. */
  words: string;
}

const isJugButton = (b: Box) => /^button "(Fill at pump|Pour into the \d+ litre jug|Empty in river)"$/.test(b.name);

/** Every button in view, the move counter and what each jug holds, each with its place. */
function boxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const seen = (e: Element) => {
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      for (let p: Element | null = e; p; p = p.parentElement) {
        const c = getComputedStyle(p);
        if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) return false;
      }
      return true;
    };
    const out: Box[] = [];
    const add = (e: Element, name: string, font = 0) => {
      if (!seen(e)) return;
      const r = e.getBoundingClientRect();
      out.push({ name, x: r.left, y: r.top, right: r.right, bottom: r.bottom, font, words: (e.textContent ?? '').trim() });
    };
    for (const b of document.querySelectorAll('#root button')) {
      // The moves list is VoiceOver's and the keyboard's: a 1 by 1 box, not drawn.
      if (b.closest('.sr-only')) continue;
      add(b, `button "${(b.getAttribute('aria-label') || b.textContent || '').trim()}"`, b.classList.contains('jugs-act') ? parseFloat(getComputedStyle(b).fontSize) : 0);
    }
    const counter = document.querySelector('#root .tabular-nums')?.parentElement;
    if (counter) add(counter, 'move counter');
    for (const e of document.querySelectorAll('#root div')) {
      if (/^\d+ \/ \d+ L$/.test(e.textContent!.trim()) && !e.querySelector('div')) add(e, `jug label "${e.textContent!.trim()}"`);
    }
    return out;
  });
}

/** Waits until the jug buttons have popped in and stand still. */
async function atRest(page: Page) {
  const places = async () => JSON.stringify((await boxes(page)).filter(isJugButton).map((b) => [b.x, b.y, b.right, b.bottom].map((n) => n.toFixed(1))));
  let last = '';
  await expect
    .poll(
      async () => {
        await page.waitForTimeout(300);
        const now = await places();
        const still = now === last && now !== '[]';
        last = now;
        return still;
      },
      { message: 'the jug buttons come to rest', timeout: 20_000 },
    )
    .toBe(true);
}

/** A tap on the scene where a jug is drawn, by the camera that `?debug` shows. */
async function tapJug(page: Page, jug: keyof typeof JUGS) {
  const at = await page.evaluate((w) => {
    const { camera } = window.__camera!;
    camera.updateMatrixWorld();
    const v = camera.position.clone().set(w[0], w[1] + 0.3, w[2]).project(camera);
    const r = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, JUGS[jug]);
  await page.touchscreen.tap(at.x, at.y);
}

const SIZES = [
  { name: 'the standard text size', body: SYSTEM_BODY.standard, grow: 1, whole: true },
  { name: 'the largest text size short of the accessibility sizes', body: SYSTEM_BODY.xxxLarge, grow: 1.353, whole: true },
  { name: 'the first accessibility text size', body: SYSTEM_BODY.ax1, grow: 1.647, whole: false },
  { name: 'the largest text size', body: SYSTEM_BODY.ax5, grow: 2, whole: false },
] as const;

type Size = (typeof SIZES)[number];

/** Opens a level or a run with the text size set, taps through the rules card and waits for the camera. */
async function open(page: Page, url: string, size: Size) {
  await setSystemBodySize(page, size.body);
  await page.goto(url);
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', String(size.grow));
  await start(page);
}

async function start(page: Page) {
  const go = page.getByRole('button', { name: "Let's go!" });
  await expect(go).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
  await page.waitForTimeout(800);
  await go.tap();
  await expect(go).toBeHidden();
  // The camera lands.
  await page.waitForTimeout(3000);
}

/** Holds each jug in turn and measures the three buttons over it. */
async function checkButtons(page: Page, size: Size, where: string) {
  const view = page.viewportSize()!;
  for (const jug of ['small', 'big'] as const) {
    const when = `${where}, the ${jug} jug held, at ${size.name}, ${view.width} by ${view.height}`;
    await tapJug(page, jug);
    await expect(page.getByRole('button', { name: 'Fill at pump', exact: true }), when).toBeVisible();
    await atRest(page);
    const all = await boxes(page);
    const menu = all.filter(isJugButton);
    expect(menu.map((b) => b.name), when).toHaveLength(3);
    expect(all.filter((b) => /^jug label/.test(b.name)), `${when}: what each jug holds`).toHaveLength(2);

    const faults: string[] = [];
    for (const b of menu) {
      const [w, h] = [b.right - b.x, b.bottom - b.y];
      // The drawing itself, not a pad around it.
      if (w < 44 || h < 44) faults.push(`${b.name} is drawn ${w.toFixed(1)} by ${h.toFixed(1)}`);
      if (Math.abs(b.font - 15 * size.grow) > 0.1) faults.push(`${b.name}: its words are ${b.font} points, not ${15 * size.grow}`);
      if (b.x < SAFE.side || b.right > view.width - SAFE.side) {
        // A 667 by 375 iPhone has no notch: there the whole width is safe.
        if (view.width > 700 || b.x < 0 || b.right > view.width) faults.push(`${b.name} leaves the safe area sideways: ${b.x.toFixed(1)} to ${b.right.toFixed(1)}`);
      }
      if (b.y < 0 || b.bottom > view.height - SAFE.bottom) faults.push(`${b.name} leaves the safe area: ${b.y.toFixed(1)} to ${b.bottom.toFixed(1)}`);
      // The middle of the button is the button's own: nothing lies over it.
      const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? 'no button', [(b.x + b.right) / 2, (b.y + b.bottom) / 2]);
      if (`button "${top}"` !== b.name) faults.push(`${b.name}: a touch on its middle goes to ${top}`);
    }
    // No jug button lies over another, over what a jug holds, over the counter or over any other button.
    for (const a of menu) {
      for (const b of all) {
        if (a === b || (isJugButton(b) && all.indexOf(b) < all.indexOf(a))) continue;
        const w = Math.min(a.right, b.right) - Math.max(a.x, b.x);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
        if (w > 1 && h > 1) faults.push(`${a.name} and ${b.name} overlap by ${w.toFixed(1)} by ${h.toFixed(1)}`);
      }
    }
    expect(faults, when).toEqual([]);

    // Whole words up to the largest ordinary size, one word each beyond it. VoiceOver's names never change.
    const words = menu.map((b) => b.words.replace(/[^A-Za-z0-9 ]/g, '').trim());
    if (size.whole) expect(words, when).toEqual(['Fill at pump', expect.stringMatching(/^Pour into \d+ L$/), 'Empty in river']);
    else expect(words, when).toEqual(['Fill', 'Pour', 'Empty']);

    test.info().annotations.push({ type: 'measured', description: `${when}: ${menu.map((b) => `${b.words} ${(b.right - b.x).toFixed(1)} by ${(b.bottom - b.y).toFixed(1)} at ${b.x.toFixed(0)},${b.y.toFixed(0)}`).join('; ')}` });
    // Put down again: a second tap on the held jug.
    await tapJug(page, jug);
    await expect(page.getByRole('button', { name: 'Fill at pump', exact: true }), `${when}: put down`).toHaveCount(0);
  }
}

const PLACES = [
  { name: 'level 3', url: '?all&debug&quality=low#/level/two-jugs' },
  // `?seed=3` fixes the run: its first riddle has a 7 and an 8 litre jug.
  { name: 'Endless Jugs, run 3, riddle 1', url: '?seed=3&debug&quality=low#/endless' },
] as const;

for (const place of PLACES) {
  for (const size of SIZES) {
    test(`${place.name}: the buttons over a held jug are 44 points or more and keep clear, at ${size.name}`, async ({ page }) => {
      await open(page, place.url, size);
      await checkButtons(page, size, place.name);

      // A real tap on a button still plays its move.
      await tapJug(page, 'small');
      const fill = page.getByRole('button', { name: 'Fill at pump', exact: true });
      await expect(fill).toBeVisible();
      await atRest(page);
      await fill.tap();
      await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length), { message: 'the fill is counted', timeout: 30_000 }).toBe(1);
    });
  }
}

type Move = { kind: 'fill' | 'empty' | 'pour'; jug: 'small' | 'big' };

/** The fewest moves from two empty jugs to `goal` litres in one of them: a search of the test's own. */
function shortest(small: number, big: number, goal: number): Move[] {
  const cap = { small, big };
  const seen = new Map<string, Move[]>([['0,0', []]]);
  const queue: [number, number][] = [[0, 0]];
  for (const at of queue) {
    const path = seen.get(at.join())!;
    if (at.includes(goal)) return path;
    for (const jug of ['small', 'big'] as const) {
      const [mine, other] = jug === 'small' ? [at[0], at[1]] : [at[1], at[0]];
      const otherCap = jug === 'small' ? cap.big : cap.small;
      const moved = Math.min(mine, otherCap - other);
      const nexts: [Move['kind'], number, number][] = [['fill', cap[jug], other], ['empty', 0, other], ['pour', mine - moved, other + moved]];
      for (const [kind, a, b] of nexts) {
        const to: [number, number] = jug === 'small' ? [a, b] : [b, a];
        if (seen.has(to.join())) continue;
        seen.set(to.join(), [...path, { kind, jug }]);
        queue.push(to);
      }
    }
  }
  throw new Error(`no way to ${goal} litres with ${small} and ${big}`);
}

/**
 * Two-figure jugs make the widest Pour button ("Pour into 11 L"). A run's first three riddles have jugs of 9 litres
 * or fewer, so the fourth riddle of run 3 (10 and 11 litres) is reached by winning the first three, through the
 * `?debug` hook: this test measures the buttons, not the play.
 */
for (const size of [SIZES[1], SIZES[3]]) {
  test(`Endless Jugs, a riddle with two-figure jugs: the buttons are 44 points or more and keep clear, at ${size.name}`, async ({ page }) => {
    test.setTimeout(900_000);
    await open(page, '?seed=3&debug&quality=low#/endless', size);
    for (let n = 1; n <= 4; n++) {
      // The riddle's numbers, as its rules card says them.
      const said = (await page.evaluate(() => window.__riddle!.getState().level.instructions.join(' '))) as string;
      const [small, big] = said.match(/You have a (\d+) L jug and a (\d+) L jug/)!.slice(1).map(Number);
      const goal = Number(said.match(/Get exactly (\d+) litres?/)![1]);
      if (n === 4) {
        expect([small, big], 'the fourth riddle of run 3').toEqual([10, 11]);
        break;
      }
      for (const [i, move] of shortest(small, big, goal).entries()) await playMove(page, move, i + 1);
      await page.getByRole('button', { name: 'Next riddle' }).tap({ timeout: 60_000 });
      await start(page);
    }
    await checkButtons(page, size, 'Endless Jugs, run 3, riddle 4');
  });
}
