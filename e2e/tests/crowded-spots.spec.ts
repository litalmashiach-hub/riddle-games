import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Spots where two things on the play screen crowded each other, found by the launch version's play on Apple's
 * simulators (iPhone SE and iPhone Pro Max, held sideways):
 *
 * - The hint's words keep a gap from the play screen's own controls in the bottom corners (Hint on the right; Undo,
 *   Redo and Restart on the left) in every level. On the Pro Max those controls stand in from the edges by the
 *   phone's safe area (the Dynamic Island's side), and a long hint that fit on one line ran into the Hint button
 *   (levels 21 and 29). The phone's safe area is played here as Safari gives it to the page.
 * - Level 26's sleeping toad: his "z Z z" never tuck under the red "!" over his head, the moonset pill or the top bar.
 * - Nothing laid over a labelled board (level 17's snore passed over row 5's number) meets a place number's disc.
 *
 * (The third, the bunny burrow that the hint leaps over, is checked by place-labels.spec.ts.)
 *
 * Runs at 667 by 375 (iPhone SE, no safe area), 852 by 393 and 956 by 440 (largest iPhone).
 */

/** The safe area that each iPhone size gives the page held sideways (Dynamic Island on the left), in points. */
const SAFE: Record<number, { left: number; right: number; bottom: number }> = {
  667: { left: 0, right: 0, bottom: 0 },
  852: { left: 59, right: 59, bottom: 21 },
  956: { left: 62, right: 62, bottom: 21 },
};

/** The least gap kept between the hint and a control beside it, in CSS pixels. */
const GAP = 6;

async function phoneSafeArea(page: Page) {
  const insets = SAFE[page.viewportSize()!.width] ?? SAFE[667];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, ...insets } });
  return insets;
}

async function openLevel(page: Page, number: number) {
  const level = LEVELS.find((l) => l.number === number)!;
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  return level;
}

interface Crowd {
  text: string;
  /** Each bottom control that the hint lies over or comes nearer than GAP to, with the gap (negative: overlap). */
  near: { name: string; gap: number }[];
}

/** The hint's words against each visible control of the bottom bar. */
async function hintAgainstControls(page: Page, gap: number): Promise<Crowd> {
  return page.evaluate((gap) => {
    const pill = document.querySelector('[data-testid="hint-toast"]')!;
    const p = pill.getBoundingClientRect();
    const near: { name: string; gap: number }[] = [];
    const bar = document.querySelector('button[aria-label="Undo"]')!.closest('.absolute')!;
    for (const b of bar.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || getComputedStyle(b).visibility === 'hidden') continue;
      // The gap between the two boxes: across, where their heights meet; down, where their widths meet.
      const dx = Math.max(r.left - p.right, p.left - r.right);
      const dy = Math.max(r.top - p.bottom, p.top - r.bottom);
      const apart = dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
      if (apart < gap) near.push({ name: b.getAttribute('aria-label') ?? '', gap: Math.round(apart * 10) / 10 });
    }
    return { text: pill.textContent ?? '', near };
  }, gap);
}

const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

/** Taps Hint and waits until its words have sprung in and the toast has taken its place. */
async function takeHint(page: Page) {
  await hintButton(page).tap();
  await expect(page.getByTestId('hint-toast')).toBeVisible();
  await page.waitForTimeout(700);
}

test.describe('the hint keeps clear of the bottom controls', () => {
  for (const level of LEVELS) {
    test(`level ${level.number} ${level.title}`, async ({ page }) => {
      const safe = await phoneSafeArea(page);
      await openLevel(page, level.number);
      await takeHint(page);
      const size = `${page.viewportSize()!.width} by ${page.viewportSize()!.height}, safe area ${safe.left}`;
      const seen = await hintAgainstControls(page, GAP);
      expect(seen.near, `"${seen.text}" against the bottom controls at ${size}`).toEqual([]);
      // The longest hint any level could give: the words wrap, and the gap holds.
      await page.getByTestId('hint-toast').evaluate((el) => {
        el.textContent = '💡 Leap the striped amber cricket from the back left toadstool to the second right one, then the green one back';
      });
      await page.waitForTimeout(300);
      const long = await hintAgainstControls(page, GAP);
      expect(long.near, `a longer hint against the bottom controls at ${size}`).toEqual([]);
    });
  }

  // Larger Text makes the Hint button and the words bigger: the long hints of levels 21 and 29 still keep the gap.
  for (const number of [21, 29]) {
    test(`level ${number} at the largest text size`, async ({ page }) => {
      await setSystemBodySize(page, SYSTEM_BODY.ax5);
      await phoneSafeArea(page);
      await openLevel(page, number);
      await takeHint(page);
      const seen = await hintAgainstControls(page, GAP);
      expect(seen.near, `"${seen.text}" against the bottom controls at the largest text size`).toEqual([]);
    });
  }
});

interface SnoreLook {
  /** A visible snore letter's box that meets another box, and that box's name. */
  hits: string[];
  letters: number;
  /** The names of the boxes looked at. */
  marks: string[];
}

/** Each "z" of the toad's snore that is seen (not faded out) against the "!", the moonset pill and the top bar. */
async function snoreAgainstMarks(page: Page): Promise<SnoreLook> {
  return page.evaluate(() => {
    const boxes: { name: string; r: DOMRect }[] = [];
    for (const w of document.querySelectorAll('[data-turn-warning]')) boxes.push({ name: 'the red "!"', r: w.getBoundingClientRect() });
    // The pill drawn over the scene (the moves list for VoiceOver, off the screen, says the turns left in other words).
    for (const d of document.querySelectorAll('div')) {
      const r = d.getBoundingClientRect();
      if (d.children.length === 0 && r.width > 2 && /until moonset|moon has set/.test(d.textContent ?? '')) boxes.push({ name: 'the moonset pill', r });
    }
    const counter = document.querySelector('[role="img"][aria-label*="best"]');
    if (counter) boxes.push({ name: 'the counter', r: counter.getBoundingClientRect() });
    const hits: string[] = [];
    let letters = 0;
    for (const z of document.querySelectorAll('[data-testid="toad-snore"] span')) {
      if (Number(getComputedStyle(z).opacity) < 0.1) continue;
      letters++;
      const r = z.getBoundingClientRect();
      for (const b of boxes) {
        const w = Math.min(r.right, b.r.right) - Math.max(r.left, b.r.left);
        const h = Math.min(r.bottom, b.r.bottom) - Math.max(r.top, b.r.top);
        if (w > 0 && h > 0) hits.push(`"${z.textContent}" at (${Math.round(r.left)}, ${Math.round(r.top)}) under ${b.name}`);
      }
    }
    return { hits, letters, marks: boxes.map((b) => b.name) };
  });
}

for (const number of [26, 17]) {
  test(`level ${number}: the sleeping toad's snore keeps clear of the "!" and the moonset pill`, async ({ page }) => {
    await openLevel(page, number);
    // The pill and the snore come a moment after the scene; the camera lands.
    await expect(page.getByText(/until moonset/)).toBeVisible();
    await expect(page.locator('[data-turn-warning]')).toHaveCount(1);
    await page.waitForTimeout(1500);
    const size = `${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;
    let letters = 0;
    // A whole round of the three letters (2.7 seconds), and more.
    for (let i = 0; i < 32; i++) {
      const look = await snoreAgainstMarks(page);
      expect(look.marks, 'the "!", the moonset pill and the counter are on the screen').toEqual(['the red "!"', 'the moonset pill', 'the counter']);
      expect(look.hits, `the snore at ${size}, ${i * 100} ms on`).toEqual([]);
      letters += look.letters;
      await page.waitForTimeout(100);
    }
    expect(letters, 'the snore was seen').toBeGreaterThan(30);
  });
}

/*
 * Nothing that floats over a board drifts over one of its painted numbers or letters (PlaceLabels): the toad's
 * snore in levels 17 and 26 passed over row 5's number at the right edge on the iPhone SE (level 17), and the
 * hint and the moves list name places by those numbers. Every page element laid over the scene (drei's <Html>:
 * the snore, the red "!", the moonset pill, Dottie's grumpy note, the bubbles and comic words) is looked at while
 * it can be seen, against the disc of every label, at the start and after each move of the shortest win.
 */

/** The boards that paint place names (as place-labels.spec.ts lists them). */
const LABELLED = [13, 15, 16, 17, 18, 23, 24, 25, 26, 27, 32, 33, 34];

interface FloatLook {
  /** A seen floating thing whose box meets a label's disc: what it says, where, and which label. */
  hits: string[];
  /** How many floating things were seen, and how many labels. */
  floats: number;
  labels: number;
}

/** Hooks the renderer so the level's own scene (the biggest one drawn) can be read. */
async function watchScene(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    const gl = w.__stage.gl;
    if (gl.__floatWatched) return;
    gl.__floatWatched = true;
    const render = gl.render;
    w.__floatScenes = new Set();
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__floatScenes.add(scene);
      return render.call(this, scene, camera);
    };
  });
  await page.waitForFunction(() => (window as any).__floatScenes.size > 0, null, { timeout: 20_000 });
}

/** Each seen element laid over the scene against each label's disc on the page. */
async function floatsAgainstLabels(page: Page): Promise<FloatLook> {
  return page.evaluate(() => {
    const w = window as any;
    const { camera } = w.__camera;
    camera.updateMatrixWorld();
    const canvas = document.querySelector('canvas')!;
    const cr = canvas.getBoundingClientRect();
    const count = (sc: any) => {
      let n = 0;
      sc.traverse(() => n++);
      return n;
    };
    const scene = ([...w.__floatScenes] as any[]).reduce((a, b) => (count(b) > count(a) ? b : a));
    scene.updateMatrixWorld();
    const V = camera.position.constructor;
    const toPage = (o: any, x: number, y: number) => {
      const v = new V(x, y, 0).applyMatrix4(o.matrixWorld).project(camera);
      return [cr.left + ((v.x + 1) / 2) * cr.width, cr.top + ((1 - v.y) / 2) * cr.height] as [number, number];
    };
    // Each label's painted disc (0.47 of the card each way from its middle), as the box it fills on the page.
    const discs: { text: string; left: number; right: number; top: number; bottom: number }[] = [];
    scene.traverse((o: any) => {
      if (!o.isMesh || o.name !== 'place-label' || !o.visible) return;
      const pts = Array.from({ length: 24 }, (_, i) => toPage(o, Math.cos((i / 24) * Math.PI * 2) * 0.47, Math.sin((i / 24) * Math.PI * 2) * 0.47));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      discs.push({ text: o.userData.text, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) });
    });
    // drei's <Html> puts each of its roots beside the canvas's own holder.
    const holder = canvas.parentElement!;
    const roots = [...holder.parentElement!.children].filter((e) => e !== holder);
    const seen = (el: Element, root: Element) => {
      let o = 1;
      for (let e: Element | null = el; e && e !== root.parentElement; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.display === 'none' || s.visibility === 'hidden') return 0;
        o *= Number(s.opacity);
      }
      return o;
    };
    const hits: string[] = [];
    let floats = 0;
    for (const root of roots) {
      for (const el of root.querySelectorAll('*')) {
        if (el.tagName === 'STYLE') continue;
        const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim());
        if (!own || seen(el, root) < 0.1) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        floats++;
        for (const d of discs) {
          const across = Math.min(r.right, d.right) - Math.max(r.left, d.left);
          const down = Math.min(r.bottom, d.bottom) - Math.max(r.top, d.top);
          if (across > 0 && down > 0) {
            hits.push(`"${(el.textContent ?? '').trim().slice(0, 30)}" at (${Math.round(r.left)}, ${Math.round(r.top)}) over label "${d.text}"`);
          }
        }
      }
    }
    return { hits, floats, labels: discs.length };
  });
}

test.describe('nothing floats over a board number', () => {
  for (const number of LABELLED) {
    const level = LEVELS.find((l) => l.number === number)!;
    test(`level ${number} ${level.title}`, async ({ page }) => {
      await phoneSafeArea(page);
      await openLevel(page, number);
      // The camera lands; the snore and the moonset pill come a moment after the scene.
      await page.waitForTimeout(2500);
      await watchScene(page);
      const size = `${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;
      let floats = 0;
      const look = async (when: string, times: number) => {
        for (let i = 0; i < times; i++) {
          const seen = await floatsAgainstLabels(page);
          expect(seen.labels, `the board's labels are read at ${size}`).toBeGreaterThan(0);
          expect(seen.hits, `at ${size}, ${when}, ${i * 100} ms on`).toEqual([]);
          floats += seen.floats;
          await page.waitForTimeout(100);
        }
      };
      // A whole round of the snore's three letters (2.7 seconds), and more.
      await look('at the start', 32);
      // The moonbeam ponds: the snore, the "!" and the moonset pill were among what was looked at.
      if (number === 17 || number === 26) expect(floats, 'things floating over the pond were seen').toBeGreaterThan(64);
      // After each move of the shortest win but the last (the win card's own words come then).
      for (let m = 0; m < level.moves.length - 1; m++) {
        await playMove(page, level.moves[m], m + 1);
        await look(`after move ${m + 1}`, 6);
      }
    });
  }
});
