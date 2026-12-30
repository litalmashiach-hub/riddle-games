import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 7's win: a heart pops up over each of the three ladies. The three stand close together on the far island,
 * so their hearts are stepped up over each other to keep apart. They used to come one at a time, while the two
 * last riders were still hopping home, and the stepping up was worked out again each frame: the hearts jumped
 * 20 to 60 pixels once as each one came, touching for a frame or two, then held still.
 *
 * Here the level is won (the last move played from one move short, set through the `?debug` hook), and every
 * frame from the first heart on is watched for three seconds. Each heart must keep the place where it was first
 * seen, and no two may ever touch, also while they pop in (the drawn heart, with its pop's scale, is measured).
 * On the phone sizes of the project, and on two iPad sizes set in the test on `iphone-landscape`.
 */

interface Seen {
  t: number;
  hearts: { id: number; place: [number, number]; drawn: [number, number, number, number] }[];
}
declare global {
  interface Window {
    __hearts: Seen[];
  }
}

/** Runs in the page before the game: notes each frame's hearts, where each stands and what it covers as drawn. */
function watchHearts() {
  window.__hearts = [];
  const ids = new WeakMap<Element, number>();
  let next = 0;
  const tick = () => {
    const hearts = [...document.querySelectorAll<HTMLElement>('[data-speech]')].filter((el) => {
      if (el.textContent !== '♥') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === 'visible';
    });
    if (hearts.length) {
      window.__hearts.push({
        t: performance.now(),
        hearts: hearts.map((el) => {
          if (!ids.has(el)) ids.set(el, ++next);
          // Where it stands: the box around the heart, which its pop does not scale.
          const p = el.parentElement!.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          return { id: ids.get(el)!, place: [p.left, p.top], drawn: [r.left, r.top, r.right, r.bottom] };
        }),
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const level = LEVELS.find((l) => l.number === 7)!;
const SIZES: { name: string; viewport?: { width: number; height: number }; project?: string }[] = [
  { name: 'at the size of the project' },
  { name: 'on an iPad mini', viewport: { width: 1133, height: 744 }, project: 'iphone-landscape' },
  { name: 'on a 13-inch iPad', viewport: { width: 1376, height: 1032 }, project: 'iphone-landscape' },
];

for (const size of SIZES) {
  test(`level 07 ${level.id}: the win's hearts keep their places and never touch, ${size.name}`, async ({ page }, testInfo) => {
    test.skip(!!size.project && testInfo.project.name !== size.project, `${size.name}: run on ${size.project} only`);
    if (size.viewport) await page.setViewportSize(size.viewport);
    await page.addInitScript(watchHearts);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, await page.evaluate(() => window.__riddle!.getState().level.title));

    await page.evaluate((moves) => {
      const store = window.__riddle as any;
      const rules = store.getState().level.rules;
      const history = [rules.initialState];
      for (const m of moves) history.push(rules.apply(history[history.length - 1], m));
      store.setState({ history, moves, future: [], status: rules.status(history[history.length - 1]), hint: null });
    }, level.moves.slice(0, -1));
    await page.waitForTimeout(1500);
    await playMove(page, level.moves[level.moves.length - 1], level.moves.length);

    await expect.poll(() => page.evaluate(() => window.__hearts.length), { message: 'the hearts come', timeout: 20_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath('hearts.png') });
    await page.waitForTimeout(2400);
    const frames = await page.evaluate(() => window.__hearts);

    const ids = new Set(frames.flatMap((f) => f.hearts.map((h) => h.id)));
    expect(ids.size, 'three hearts, one over each lady').toBe(3);
    expect(frames[frames.length - 1].hearts, 'all three still up at the end').toHaveLength(3);

    // Each keeps the place where it was first seen (a pixel of rounding is let pass).
    const first = new Map<number, [number, number]>();
    const moved: string[] = [];
    for (const f of frames) {
      for (const h of f.hearts) {
        const at = first.get(h.id);
        if (!at) first.set(h.id, h.place);
        else if (Math.abs(h.place[0] - at[0]) > 1 || Math.abs(h.place[1] - at[1]) > 1)
          moved.push(`heart ${h.id} at ${Math.round(f.t - frames[0].t)} ms: ${h.place.map(Math.round)} (first ${at.map(Math.round)})`);
      }
    }
    // No two touch, as drawn.
    const touching: string[] = [];
    for (const f of frames) {
      for (const [i, a] of f.hearts.entries()) {
        for (const b of f.hearts.slice(i + 1)) {
          const apart = Math.max(b.drawn[0] - a.drawn[2], a.drawn[0] - b.drawn[2], b.drawn[1] - a.drawn[3], a.drawn[1] - b.drawn[3]);
          if (apart < 1) touching.push(`hearts ${a.id} and ${b.id} at ${Math.round(f.t - frames[0].t)} ms: ${apart.toFixed(1)} px apart`);
        }
      }
    }
    await testInfo.attach('hearts', { body: JSON.stringify({ frames: frames.length, moved, touching }, null, 1), contentType: 'application/json' });
    expect.soft(moved, 'a heart moved after it was first seen').toEqual([]);
    expect.soft(touching, 'two hearts touched').toEqual([]);
  });
}
