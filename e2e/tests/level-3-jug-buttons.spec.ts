import type { Page } from '@playwright/test';
import { READ_SCENE } from '../taps/harness';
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
 *
 * Last in this file: around the buttons the scene takes its touches. The buttons' overlay has a root that only
 * carries them to their point above the jug; that root's own box, unseen and as large as the three buttons together,
 * lies down and to the right of the point, over the jugs. It used to take touches there (see "Touches around the buttons").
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

const isJugButton = (b: Box) => /^button "(Fill at pump|Pour into \d+ L, the \d+ litre jug|Empty in river)"$/.test(b.name);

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
      const [small, big] = said.match(/You have an? (\d+) litre jug and an? (\d+) litre jug/)!.slice(1).map(Number);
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

/**
 * Touches around the buttons.
 *
 * The buttons' overlay (levels/03-two-jugs/src/Overlay.tsx) has a root that only carries them to their point above
 * the held jug. The buttons are drawn up and left of that point; the root's own box, as large as the three buttons
 * together, lies down and to the right of it, where nothing of the menu is drawn: over the held jug, the other
 * jug and the pump. That box took every touch that fell in it, and it grew with the buttons. On an iPad, and on
 * a phone held upright, a tap on the middle of the held jug did not put it down.
 *
 * Now the root takes no touch and the menu takes its own: the three buttons, and the few points between them, so
 * that a finger that slips between two buttons does not work the pump that stands behind them.
 *
 * Played here with real taps of the touch screen, in level 3 and in a riddle of Endless Jugs, at the standard and at
 * the largest text size, in the window of a small iPhone, of the largest iPhone (each upright, as the website
 * allows, and sideways, as the app holds it) and of an iPad held sideways. Where a jug stands in the root's box is
 * asked of the scene's own picking (READ_SCENE), so the taps land on the very part of a jug that the box covered.
 *
 * 1. Small jug held: a tap on the part of it that lies in the root's box puts it down.
 * 2. Small jug held: a tap on the top edge of "Fill" fills it.
 * 3. Small jug held: a tap on the part of the other jug that lies in the root's box pours into that jug.
 * 4. Big jug held: a tap on the part of it that lies in the root's box puts it down.
 * 5. Big jug held: a tap on the bottom edge of "Pour" pours it back.
 * 6. Small jug held: a tap on the left end of "Empty" empties it.
 * Each time a jug is held, every point of the root's box is asked what a touch there would meet (nothing of the
 * overlay), every point of each button's drawing too (that button), and every point between the buttons (the menu).
 */
const WINDOWS = [
  { name: 'a small iPhone held upright', width: 375, height: 667 },
  { name: 'a small iPhone held sideways', width: 667, height: 375 },
  { name: 'the largest iPhone held upright', width: 430, height: 932 },
  { name: 'the largest iPhone held sideways', width: 932, height: 430 },
  { name: 'an iPad held sideways', width: 1024, height: 768 },
] as const;

type JugName = keyof typeof JUGS;

interface Around {
  /** The root's box, and the box of the three buttons together: left, top, width, height. */
  root: number[];
  menu: number[];
  /** Points of the root's box, outside the menu, where a touch would meet the overlay and not the scene. */
  lost: number;
  /** Points of the root's box, outside the menu, where the scene's own picking finds each jug; and the one deepest inside them. */
  jugs: Record<JugName, { points: number; lost: number; deepest: { x: number; y: number } | null }>;
  /** Points of a button's drawing where a touch would not meet that button. */
  buttonsLost: Record<string, number>;
  /** Points inside the menu and on no button where a touch would pass to the scene. */
  gapsOpen: number;
  /** Where to tap each button by its edge: the top of Fill, the bottom of Pour, the left end of Empty. */
  edges: Record<'fill' | 'pour' | 'empty', { x: number; y: number }>;
}

/** Asks every second point around and on the menu what a touch there would meet. A jug must be held. */
function around(page: Page): Promise<Around> {
  return page.evaluate((JUGS) => {
    const canvas = document.querySelector('canvas')!;
    const buttons = [...document.querySelectorAll<HTMLElement>('#root button.jugs-act')];
    // The overlay's root: the element beside the canvas that holds the buttons.
    let root: Element = buttons[0];
    while (root.parentElement && root.parentElement !== canvas.parentElement) root = root.parentElement;
    const box = root.getBoundingClientRect();
    const rects = buttons.map((b) => b.getBoundingClientRect());
    const menu = {
      left: Math.min(...rects.map((r) => r.left)),
      top: Math.min(...rects.map((r) => r.top)),
      right: Math.max(...rects.map((r) => r.right)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    const inside = (r: { left: number; top: number; right: number; bottom: number }, x: number, y: number, by = 0) => x >= r.left + by && x <= r.right - by && y >= r.top + by && y <= r.bottom - by;
    /** Inside a button's drawing: a pill, its ends half circles. */
    const onPill = (r: DOMRect, x: number, y: number, by: number) => {
      if (!inside(r, x, y, by)) return false;
      const rad = Math.min(r.width, r.height) / 2;
      const cx = Math.min(Math.max(x, r.left + rad), r.right - rad);
      const cy = Math.min(Math.max(y, r.top + rad), r.bottom - rad);
      return Math.hypot(x - cx, y - cy) <= rad - by;
    };
    const jugAt = (x: number, y: number) => {
      const hit = window.__taps.firstHit(x, y);
      if (!hit) return null;
      for (const [name, at] of Object.entries(JUGS)) if (Math.hypot(hit.world[0] - at[0], hit.world[2] - at[2]) < 0.5 && Math.abs(hit.world[1] - at[1]) < 0.8) return name as 'small' | 'big';
      return null;
    };
    const STEP = 2;
    const out = {
      root: [box.left, box.top, box.width, box.height].map((n) => Math.round(n * 10) / 10),
      menu: [menu.left, menu.top, menu.right - menu.left, menu.bottom - menu.top].map((n) => Math.round(n * 10) / 10),
      lost: 0,
      jugs: { small: { points: 0, lost: 0, deepest: null as { x: number; y: number } | null }, big: { points: 0, lost: 0, deepest: null as { x: number; y: number } | null } },
      buttonsLost: {} as Record<string, number>,
      gapsOpen: 0,
      edges: {} as Record<'fill' | 'pour' | 'empty', { x: number; y: number }>,
    };

    // 1. The root's box, outside the menu and inside the window.
    const cells: Record<'small' | 'big', Set<string>> = { small: new Set(), big: new Set() };
    const x0 = Math.max(Math.ceil(box.left) + 1, 1);
    const y0 = Math.max(Math.ceil(box.top) + 1, 1);
    for (let j = 0, y = y0; y < Math.min(box.bottom, innerHeight) - 1; j++, y += STEP)
      for (let i = 0, x = x0; x < Math.min(box.right, innerWidth) - 1; i++, x += STEP) {
        if (inside(menu, x, y, -1)) continue;
        const top = document.elementFromPoint(x, y);
        const taken = !!top && root.contains(top);
        // Under a bar or a button of the page, the scene gets no touch anyway.
        if (!taken && top !== canvas) continue;
        if (taken) out.lost++;
        const jug = jugAt(x, y);
        if (!jug) continue;
        out.jugs[jug].points++;
        if (taken) out.jugs[jug].lost++;
        cells[jug].add(`${i},${j}`);
      }
    // The point deepest inside each jug's part: peel the part's rim off until nothing is left.
    for (const jug of ['small', 'big'] as const) {
      let left = cells[jug];
      let last = [...left];
      while (left.size) {
        last = [...left];
        const next = new Set<string>();
        for (const c of left) {
          const [i, j] = c.split(',').map(Number);
          if ([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].every(([a, b]) => left.has(`${i + a},${j + b}`))) next.add(c);
        }
        left = next;
      }
      if (last.length) {
        // Of the innermost points, the middle one.
        const pts = last.map((c) => c.split(',').map(Number));
        const mi = pts.reduce((n, p) => n + p[0], 0) / pts.length;
        const mj = pts.reduce((n, p) => n + p[1], 0) / pts.length;
        const [i, j] = pts.reduce((best, p) => (Math.hypot(p[0] - mi, p[1] - mj) < Math.hypot(best[0] - mi, best[1] - mj) ? p : best));
        out.jugs[jug].deepest = { x: x0 + i * STEP, y: y0 + j * STEP };
      }
    }

    // 2. Each button's drawing is that button's, and what lies between the buttons is the menu's.
    for (const [n, b] of buttons.entries()) {
      const r = rects[n];
      let lost = 0;
      for (let y = r.top + 1; y < r.bottom; y += STEP)
        for (let x = r.left + 1; x < r.right; x += STEP) {
          if (!onPill(r, x, y, 1.5)) continue;
          if (document.elementFromPoint(x, y)?.closest('button') !== b) lost++;
        }
      out.buttonsLost[b.getAttribute('aria-label')!] = lost;
    }
    for (let y = menu.top + 1; y < menu.bottom; y += STEP)
      for (let x = menu.left + 1; x < menu.right; x += STEP) {
        if (rects.some((r) => onPill(r, x, y, -1.5))) continue;
        const top = document.elementFromPoint(x, y);
        if (!top || !root.contains(top)) out.gapsOpen++;
      }

    const [fill, pour, empty] = rects;
    out.edges = {
      fill: { x: (fill.left + fill.right) / 2, y: fill.top + 3 },
      pour: { x: (pour.left + pour.right) / 2, y: pour.bottom - 3 },
      empty: { x: empty.left + 5, y: (empty.top + empty.bottom) / 2 },
    };
    return out;
  }, JUGS);
}

/** What the session holds: the moves counted, what is in each jug, and whether the game takes a touch. */
const session = (page: Page) =>
  page.evaluate(() => {
    const s = window.__riddle!.getState();
    const now = s.history[s.history.length - 1];
    return { moves: s.moves.length as number, small: now.small as number, big: now.big as number, playing: s.status.kind === 'playing', busy: !!s.busy };
  });

for (const place of PLACES) {
  for (const size of [SIZES[0], SIZES[3]]) {
    for (const view of WINDOWS) {
      test.describe(() => {
        test.use({ viewport: { width: view.width, height: view.height } });

        test(`${place.name}: around the buttons over a held jug the scene takes its touches, and each button its own, on ${view.name} (${view.width} by ${view.height}), at ${size.name}`, async ({ page }, testInfo) => {
          test.skip(testInfo.project.name !== 'iphone-landscape', 'each of these sets its own window: one project runs them');
          const where = `${place.name}, ${view.width} by ${view.height}, at ${size.name}`;
          const fill = page.getByRole('button', { name: 'Fill at pump', exact: true });
          await page.addInitScript(READ_SCENE);
          await open(page, place.url, size);
          await page.waitForFunction(() => window.__taps.ready());

          /** Picks a jug up by a real tap and asks every point around and on its buttons. */
          const hold = async (jug: JugName, step: string) => {
            await expect.poll(async () => (await session(page)).busy, { message: `${step}: the game takes a touch again`, timeout: 30_000 }).toBe(false);
            await tapJug(page, jug);
            await expect(fill, `${step}: the ${jug} jug is held`).toBeVisible();
            await atRest(page);
            // The held jug has floated up to its place.
            await page.waitForTimeout(700);
            const a = await around(page);
            testInfo.annotations.push({
              type: 'measured',
              description: `${where}, ${step}: root's box ${a.root.join(', ')}; menu ${a.menu.join(', ')}; in the root's box the small jug has ${a.jugs.small.points} points and the big jug ${a.jugs.big.points}; ${a.lost} points of the box take the touch themselves`,
            });
            // Softly, so that the taps below still show what a finger meets.
            expect.soft(a.lost, `${where}, ${step}: points of the root's unseen box where a touch meets the overlay and not the scene (${a.jugs.small.lost} of them on the small jug, ${a.jugs.big.lost} on the big jug)`).toBe(0);
            expect.soft(Object.keys(a.buttonsLost), `${where}, ${step}: the three buttons`).toHaveLength(3);
            expect.soft(Object.entries(a.buttonsLost).filter(([, lost]) => lost > 0), `${where}, ${step}: buttons with points of their drawing where a touch does not meet them`).toEqual([]);
            expect.soft(a.gapsOpen, `${where}, ${step}: points between the buttons where a touch would pass to the scene`).toBe(0);
            return a;
          };
          /** The part of `jug` that lies in the root's box, at its deepest point. */
          const partOf = (a: Around, jug: JugName, step: string) => {
            const at = a.jugs[jug].deepest;
            expect(at, `${where}, ${step}: some part of the ${jug} jug lies in the root's box`).not.toBeNull();
            return at!;
          };

          // 1. The held jug, tapped where the root's box lies over it, is put down.
          let a = await hold('small', 'step 1');
          let at = partOf(a, 'small', 'step 1');
          await page.touchscreen.tap(at.x, at.y);
          await expect(fill, `${where}, step 1: a tap at ${at.x}, ${at.y}, on the held small jug where the root's box lies over it, puts the jug down`).toHaveCount(0, { timeout: 5000 });
          expect(await session(page), `${where}, step 1: no move is counted`).toMatchObject({ moves: 0, small: 0, big: 0 });

          // 2. "Fill", tapped by its top edge.
          a = await hold('small', 'step 2');
          await page.touchscreen.tap(a.edges.fill.x, a.edges.fill.y);
          await expect.poll(() => session(page), { message: `${where}, step 2: a tap on the top edge of "Fill" fills the small jug`, timeout: 30_000 }).toMatchObject({ moves: 1, big: 0, playing: true });
          expect((await session(page)).small, `${where}, step 2: the small jug holds water`).toBeGreaterThan(0);

          // 3. The other jug, tapped where the root's box lies over it, is poured into.
          a = await hold('small', 'step 3');
          at = partOf(a, 'big', 'step 3');
          await page.touchscreen.tap(at.x, at.y);
          await expect.poll(() => session(page), { message: `${where}, step 3: a tap at ${at.x}, ${at.y}, on the big jug where the root's box lies over it, pours the small jug into it`, timeout: 30_000 }).toMatchObject({ moves: 2, small: 0, playing: true });

          // 4. The big jug, held and tapped where the root's box lies over it, is put down.
          a = await hold('big', 'step 4');
          at = partOf(a, 'big', 'step 4');
          await page.touchscreen.tap(at.x, at.y);
          await expect(fill, `${where}, step 4: a tap at ${at.x}, ${at.y}, on the held big jug where the root's box lies over it, puts the jug down`).toHaveCount(0, { timeout: 5000 });
          expect(await session(page), `${where}, step 4: no move is counted`).toMatchObject({ moves: 2, small: 0 });

          // 5. "Pour", tapped by its bottom edge.
          a = await hold('big', 'step 5');
          await page.touchscreen.tap(a.edges.pour.x, a.edges.pour.y);
          await expect.poll(() => session(page), { message: `${where}, step 5: a tap on the bottom edge of "Pour" pours the big jug back`, timeout: 30_000 }).toMatchObject({ moves: 3, big: 0, playing: true });

          // 6. "Empty", tapped by its left end.
          a = await hold('small', 'step 6');
          await page.touchscreen.tap(a.edges.empty.x, a.edges.empty.y);
          await expect.poll(() => session(page), { message: `${where}, step 6: a tap on the left end of "Empty" empties the small jug`, timeout: 30_000 }).toMatchObject({ moves: 4, small: 0, big: 0, playing: true });
        });
      });
    }
  }
}
