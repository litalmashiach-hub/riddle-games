import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { READ_SCENE } from '../taps/harness';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { slot as islandSlot } from '../../levels/09-bridge-five/src/layout';
import { MINUTES, NAMES, TRAVELLERS } from '../../levels/09-bridge-five/src/rules';
import { slot as bankSlot } from '../../levels/11-family-crossing/src/layout';
import { PEOPLE } from '../../levels/11-family-crossing/src/rules';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Levels 9 (Bridge of Five) and 11 (Family Crossing): the name tags keep 6 pixels apart, and off the other people's
 * figures, at iPad and iPhone sizes held sideways, and at the largest text.
 *
 * Level 9's time badges kept only 3 pixels apart, which read as one crowded heap on both iPads (in the iPad app, at
 * every text size), and lay over the travellers standing behind. On a small iPhone level 11's eight labels lay over
 * most of the small figures on the bank, and took the taps meant for them. Both now space their tags as level 5's
 * name tags do: 6 pixels apart as drawn, 3 off every other figure, and never down over their own person's face.
 *
 * At each size (set in the test, on the `iphone-landscape` project only) the level's shortest win is played through
 * the debug hook, its riders picked first by pressing their labels as VoiceOver would. The tags are read where they
 * rest (two looks alike in a row: after a move a tag slides to its place) at the start, after every pick and after
 * every crossing. Every pair of tags must keep 6 pixels apart (to a tenth of a pixel: tags are drawn at fractions of
 * a pixel). Where nobody is picked, everyone stands at their own place, so each figure is known by where it stands;
 * there no tag may lie over another person's drawn figure (by more than 48 square pixels, a dozen points of the 2-pixel
 * grid it is read on: an elbow or a hat brim beyond the box that tags keep off; before, tags lay over 300 to 750). Mom's parasol in level 11 is a prop, not her figure, and is not counted.
 */

const SIZES = [
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 956, height: 440, name: 'iPhone Pro Max' },
  { width: 1133, height: 744, name: 'iPad mini' },
  { width: 1376, height: 1032, name: 'iPad Pro 13-inch' },
  { width: 667, height: 375, name: 'iPhone SE, largest text', largest: true },
  { width: 1133, height: 744, name: 'iPad mini, largest text', largest: true },
];
const MIN_GAP = 6;
/**
 * Square pixels (4 for each point of the 2-pixel grid) by which a tag may lie over another figure: an elbow or a hat
 * brim beyond the box the tags keep off. Before the fix tags lay over 300 to 750.
 */
const STRAY = 48;

type Vec3 = [number, number, number];
interface Case {
  number: number;
  /** Each one's own place on the screen's world, from the state, and what VoiceOver calls their label. */
  people: string[];
  place(id: string, state: any): Vec3;
  spoken(id: string): string;
  riders(move: any): string[];
}
const L11_SPOKEN: Record<string, string> = { father: 'Dad', mother: 'Mom', sonA: 'Son, the first', sonB: 'Son, the second', daughterA: 'Daughter, the first', daughterB: 'Daughter, the second', guard: 'Guard', thief: 'Thief' };
const CASES: Case[] = [
  {
    number: 9,
    people: [...TRAVELLERS],
    place: (t, s) => islandSlot(t as (typeof TRAVELLERS)[number], s.pos[t]),
    spoken: (t) => {
      const m = MINUTES[t as (typeof TRAVELLERS)[number]];
      return `${NAMES[t as (typeof TRAVELLERS)[number]]}, ${m} ${m === 1 ? 'minute' : 'minutes'}`;
    },
    riders: (m) => m.walkers,
  },
  {
    number: 11,
    people: [...PEOPLE],
    place: (p, s) => bankSlot(p as (typeof PEOPLE)[number], s[p]),
    spoken: (p) => L11_SPOKEN[p],
    riders: (m) => m.riders,
  },
];

/** What the tags show now: the closest pair, and (with `places`) every tag that lies over another person's figure. */
async function look(page: Page, labels: Record<string, string>, places: Record<string, Vec3> | null) {
  return page.evaluate(
    ({ labels, places }) => {
      const tags = Object.entries(labels)
        .map(([id, spoken]) => {
          const button = document.querySelector(`button[aria-label="${spoken}"]`);
          const el = button?.querySelector('[data-touch-pad] + span > *');
          if (!button || !el || button.closest('[data-off]') || getComputedStyle(el).opacity === '0') return null;
          const r = el.getBoundingClientRect();
          return r.width > 1 ? { id, l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
        })
        .filter((t): t is NonNullable<typeof t> => !!t);
      let gap = Infinity;
      let pair = '';
      for (const [i, a] of tags.entries())
        for (const b of tags.slice(i + 1)) {
          const g = Math.max(Math.max(a.l, b.l) - Math.min(a.r, b.r), Math.max(a.t, b.t) - Math.min(a.b, b.b));
          if (g < gap) [gap, pair] = [g, `${a.id} and ${b.id}`];
        }
      const over: string[] = [];
      const figureOf: Record<string, string> = {};
      const meshes: any[] = [];
      const props = new Set<any>();
      if (places) {
        // Each person's figure: the listening object that stands at their own place.
        const all = window.__taps.targets().filter((t) => t.handlers.includes('onClick') && t.visible);
        for (const [id, p] of Object.entries(places)) {
          const near = all
            .map((t) => ({ t, d: Math.hypot(t.world[0] - p[0], t.world[2] - p[2]) }))
            .filter((x) => x.d < 0.2)
            .sort((a, b) => a.d - b.d)[0];
          if (near) figureOf[near.t.uuid] = id;
        }
        const st = window.__tagsScene();
        // Mom's parasol (level 11), the group that holds its canopy: a prop over her shoulder, not her figure.
        st.scene.traverse((m: any) => {
          const g = m.geometry;
          if (m.isMesh && g?.type === 'ConeGeometry' && g.parameters?.openEnded && Math.abs(g.parameters.radius - 0.36) < 1e-6) props.add(m.parent);
        });
        st.scene.traverse((o: any) => {
          const id = figureOf[o.uuid];
          if (!id) return;
          o.traverse((m: any) => {
            if (!m.isMesh) return;
            for (let n = m; n; n = n.parent) if (!n.visible || props.has(n)) return;
            m.userData.tagsOwner = id;
            meshes.push(m);
          });
        });
        const rect = st.gl.domElement.getBoundingClientRect();
        // The game's own raycaster, put back as it was afterwards.
        const rc = st.raycaster;
        const origin = rc.ray.origin.clone();
        const direction = rc.ray.direction.clone();
        for (const t of tags) {
          const hits: Record<string, number> = {};
          for (let y = t.t + 1; y < t.b; y += 2)
            for (let x = t.l + 1; x < t.r; x += 2) {
              rc.setFromCamera({ x: ((x - rect.left) / rect.width) * 2 - 1, y: -((y - rect.top) / rect.height) * 2 + 1 } as any, st.camera);
              const who = rc.intersectObjects(meshes, false)[0]?.object.userData.tagsOwner;
              if (who && who !== t.id) hits[who] = (hits[who] ?? 0) + 4;
            }
          for (const [who, px] of Object.entries(hits)) over.push(`${t.id}'s tag over ${who}'s figure (${px} square pixels)`);
        }
        rc.ray.origin.copy(origin);
        rc.ray.direction.copy(direction);
      }
      const found = places ? { figures: Object.keys(figureOf).length, meshes: meshes.length, props: props.size } : null;
      return { gap: Math.round(gap * 10) / 10, pair, over, found, key: tags.map((t) => `${t.id}${Math.round(t.l)},${Math.round(t.t)}`).join(';'), shown: tags.length };
    },
    { labels, places },
  );
}

/** The look once every tag is shown and they have come to rest (two looks alike in a row, 200 ms apart). */
async function atRest(page: Page, labels: Record<string, string>, places: Record<string, Vec3> | null) {
  let last = '';
  for (let i = 0; i < 40; i++) {
    const l = await look(page, labels, places);
    if (l.shown === Object.keys(labels).length && l.key === last) return l;
    last = l.key;
    await page.waitForTimeout(200);
  }
  throw new Error('the tags never came to rest');
}

for (const c of CASES) {
  const level = LEVELS.find((l) => l.number === c.number)!;
  test.describe(`level ${c.number}: tags apart`, () => {
    for (const size of SIZES) {
      test(`level ${c.number}: name tags keep 6 pixels apart and off the others' figures at ${size.width} by ${size.height} (${size.name})`, async ({ page }) => {
        test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.addInitScript(READ_SCENE);
        // The open level's 3D state, for the figures' meshes (read-only), as READ_SCENE finds it.
        await page.addInitScript(() => {
          const w = window as any;
          const roots: any[] = [];
          const hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
          const commit = hook.onCommitFiberRoot.bind(hook);
          hook.onCommitFiberRoot = (id: unknown, root: any) => {
            if (!roots.includes(root)) roots.push(root);
            commit(id, root);
          };
          w.__tagsScene = () => {
            let open = null;
            for (const r of roots) {
              const st = r.containerInfo?.getState?.();
              if (st?.scene && st.internal?.active !== false && st.gl?.domElement?.isConnected) open = st;
            }
            return open;
          };
        });
        if (size.largest) await setSystemBodySize(page, SYSTEM_BODY.ax5);
        await seedProgress(page, Object.fromEntries(LEVELS.slice(0, c.number - 1).map((l) => [l.id, 3])));
        await page.goto(`?debug&quality=low#/level/${level.id}`);
        await waitForSession(page, level.id);
        if (size.largest) await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
        await passRulesCard(page, level.title);
        const labels = Object.fromEntries(c.people.map((p) => [p, c.spoken(p)]));
        const places = async () => {
          const s = await page.evaluate(() => {
            const g = window.__riddle!.getState();
            return g.history[g.history.length - 1];
          });
          return Object.fromEntries(c.people.map((p) => [p, c.place(p, s)]));
        };
        const faults: string[] = [];
        let closest = Infinity;
        const judge = async (where: string, withFigures: boolean) => {
          const l = await atRest(page, labels, withFigures ? await places() : null);
          // Measured, not passed by default: every person's figure found and read, and at most the one parasol left out.
          if (l.found) {
            expect(l.found.figures, `${where}: every figure found`).toBe(c.people.length);
            expect(l.found.meshes, `${where}: the figures' meshes`).toBeGreaterThanOrEqual(c.people.length);
            expect(l.found.props, `${where}: only Mom's parasol left out`).toBe(c.number === 11 ? 1 : 0);
          }
          closest = Math.min(closest, l.gap);
          if (l.gap < MIN_GAP) faults.push(`${where}: ${l.pair}'s tags are ${l.gap} pixels apart`);
          for (const o of l.over) if (Number(/\((\d+) square/.exec(o)![1]) > STRAY) faults.push(`${where}: ${o}`);
          return l.shown;
        };

        let looked = 0;
        await page.waitForTimeout(1000);
        looked += await judge('at the start', true);
        for (const [i, move] of (level.moves as any[]).entries()) {
          for (const who of c.riders(move)) {
            // A press with no finger, as VoiceOver makes: picks that one.
            const label = page.getByRole('button', { name: c.spoken(who), exact: true });
            // After a crossing a label is drawn, but takes no press until it is switched on (level 9).
            await expect(label).toBeEnabled();
            await label.dispatchEvent('click');
            await expect(label).toHaveAttribute('aria-pressed', 'true');
            looked += await judge(`crossing ${i + 1}, ${who} picked`, false);
          }
          await page.evaluate((m) => window.__riddle!.getState().play(m), move);
          await page.waitForFunction(() => !window.__riddle!.getState().busy, null, { timeout: 60_000 });
          if (i < level.moves.length - 1) looked += await judge(`after crossing ${i + 1}`, true);
        }
        expect(await page.evaluate(() => window.__riddle!.getState().status.kind)).toBe('won');
        expect(looked, 'tags were read').toBeGreaterThan(level.moves.length * 2);
        console.log(`level ${c.number} at ${size.width} by ${size.height}${size.largest ? ', largest text' : ''}: closest two tags ${closest} pixels apart`);
        expect(faults, `tags at ${size.width} by ${size.height} (${size.name})`).toEqual([]);
      });
    }
  });
}

/**
 * Level 11: once a label is back after a crossing, it stays where it came back while the others come back.
 *
 * After a move the labels come back one at a time, a second or more on a small phone, and a quick player taps as they
 * do. Spaced 6 pixels apart and kept off the figures, each label that came back moved the ones already back on, and
 * the riders hopping home moved them again: a label slid from under the finger about one tap in five (it was one in
 * seventy before), and a tap once picked another person. Now the labels that are away keep their room, and every
 * label is placed where its person comes to rest. Here the spreader's own shift of each label shown (the `translate`
 * on its wrapper; the label also rides along with its person as they hop, which is no slide) is read at every frame
 * from the moment the game takes picks until a second after every label is back, at each crossing of the shortest win
 * but the last, on a small iPhone held sideways. No label may move by more than 3 pixels in all from where it came back.
 */
test('level 11: a name label that is back after a crossing stays put while the others come back', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  const level = LEVELS.find((l) => l.number === 11)!;
  await page.setViewportSize({ width: 667, height: 375 });
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 10).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  const spoken = PEOPLE.map((p) => L11_SPOKEN[p]);
  await expect(page.getByRole('button', { name: 'Dad', exact: true })).toBeEnabled();
  await page.waitForTimeout(1000);
  const faults: string[] = [];
  let partial = 0;
  for (const [i, move] of (level.moves as unknown[]).slice(0, -1).entries()) {
    const seen = await page.evaluate(
      ({ move, all }) =>
        new Promise<{ moved: Record<string, number>; partial: number; timedOut: boolean }>((done) => {
          const game = window.__riddle!;
          game.getState().play(move);
          const start = performance.now();
          let free = -1;
          let back = -1;
          let partial = 0;
          const last: Record<string, { dx: number; dy: number }> = {};
          const moved: Record<string, number> = {};
          const frame = () => {
            const now = performance.now();
            if (free < 0 && !game.getState().busy) free = now;
            if (free >= 0) {
              let shown = 0;
              for (const n of all) {
                const b = document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`);
                // Not back yet: gone, switched off, or not drawn (a rider's label while they hop home).
                if (!b || b.disabled || b.closest('[data-off]')) {
                  delete last[n];
                  continue;
                }
                shown++;
                const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(b.parentElement!.style.transform);
                const at = { dx: m ? Number(m[1]) : 0, dy: m ? Number(m[2]) : 0 };
                const was = last[n];
                if (was) moved[n] = (moved[n] ?? 0) + Math.hypot(at.dx - was.dx, at.dy - was.dy);
                last[n] = at;
              }
              if (shown < all.length) partial++;
              else if (back < 0) back = now;
            }
            if (back >= 0 && now - back > 1000) return done({ moved, partial, timedOut: false });
            if (now - start > 30_000) return done({ moved, partial, timedOut: true });
            requestAnimationFrame(frame);
          };
          frame();
        }),
      { move, all: spoken },
    );
    expect(seen.timedOut, `crossing ${i + 1}: every label came back`).toBe(false);
    partial += seen.partial;
    for (const [who, px] of Object.entries(seen.moved)) if (px > 3) faults.push(`crossing ${i + 1}: ${who}'s label slid ${px.toFixed(0)} pixels after it came back`);
  }
  // The labels did come back one at a time, so there was something to see.
  expect(partial, 'frames with some labels back and some still away').toBeGreaterThan(level.moves.length);
  expect(faults).toEqual([]);
});

test('level 11: a name label that comes back after a crossing is clear of the others, and where it stays, from the moment it is in the page', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  // Each label is built by its own root, between frames, and the label spreader places it on the next frame. A touch
  // can land in between: a label that stood for that moment at its own spot, over a label already back, took a tap
  // inside Mom's label and picked the Thief (on a small iPhone, after the sixth crossing). So each label is looked at
  // the moment it is put in the page, before any touch could reach it: it must not lie over a label that is on.
  const level = LEVELS.find((l) => l.number === 11)!;
  await page.setViewportSize({ width: 667, height: 375 });
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 10).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  const spoken = PEOPLE.map((p) => L11_SPOKEN[p]);
  await expect(page.getByRole('button', { name: 'Dad', exact: true })).toBeEnabled();
  await page.waitForTimeout(1000);
  await page.evaluate((all) => {
    const w = window as unknown as { __arrivals: { looked: number; over: string[]; at: Record<string, { x: number; y: number }> } };
    w.__arrivals = { looked: 0, over: [], at: {} };
    const pill = (b: Element) => b.querySelector<HTMLElement>(':scope > span:not([aria-hidden])');
    // On, and drawn: not switched off, not hidden (a rider's label while they hop home), not marked off.
    const on = (b: HTMLButtonElement) => !b.disabled && getComputedStyle(b).visibility !== 'hidden' && !b.closest('[data-off]');
    // Called right after the change that put the label in, in the same task: no touch can come between.
    new MutationObserver((records) => {
      for (const r of records)
        for (const node of r.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          for (const b of [node, ...node.querySelectorAll('*')]) {
            const name = b.getAttribute('aria-label');
            if (!(b instanceof HTMLButtonElement) || !name || !all.includes(name) || !on(b)) continue;
            w.__arrivals.looked++;
            const a = pill(b)!.getBoundingClientRect();
            w.__arrivals.at[name] = { x: a.left, y: a.top };
            for (const n of all) {
              const o = n === name ? null : document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`);
              if (!o || !on(o)) continue;
              const c = pill(o)!.getBoundingClientRect();
              const x = Math.min(a.right, c.right) - Math.max(a.left, c.left);
              const y = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
              if (x > 0 && y > 0) w.__arrivals.over.push(`${name}'s label came in over ${n}'s by ${x.toFixed(0)} x ${y.toFixed(0)} pixels`);
            }
          }
        }
    }).observe(document.body, { childList: true, subtree: true });
  }, spoken);
  const faults: string[] = [];
  for (const [i, move] of (level.moves as unknown[]).slice(0, -1).entries()) {
    await page.evaluate((move) => window.__riddle!.getState().play(move), move);
    await page.waitForFunction(
      (all) => !window.__riddle!.getState().busy && all.every((n) => document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`)?.disabled === false),
      spoken,
      { timeout: 30_000 },
    );
    await page.waitForTimeout(1000);
    // And each came in where it stays. Its place is worked out while it is away, so the moment it is in the page it is
    // where it will stand: one that came in at its place of before the crossing (Dad's, 11 to 64 pixels off, on most
    // crossings) stood there until the next frame, and where two came back before that frame, over another label.
    const { over, moved } = await page.evaluate((all) => {
      const w = window as unknown as { __arrivals: { over: string[]; at: Record<string, { x: number; y: number }> } };
      const moved: string[] = [];
      for (const [n, at] of Object.entries(w.__arrivals.at)) {
        const b = document.querySelector(`button[aria-label="${n}"] > span:not([aria-hidden])`);
        if (!b || !all.includes(n)) continue;
        const r = b.getBoundingClientRect();
        const d = Math.hypot(r.left - at.x, r.top - at.y);
        if (d > 3) moved.push(`${n}'s label came in ${d.toFixed(0)} pixels from where it stays`);
      }
      const out = { over: w.__arrivals.over, moved };
      w.__arrivals.over = [];
      w.__arrivals.at = {};
      return out;
    }, spoken);
    faults.push(...over.map((f) => `crossing ${i + 1}: ${f}`), ...moved.map((f) => `crossing ${i + 1}: ${f}`));
  }
  const { looked } = await page.evaluate(() => (window as unknown as { __arrivals: { looked: number } }).__arrivals);
  // After every crossing every label but the riders' (at most two, which come in hidden and are shown once they
  // land, in the same frame in which the spreader places them) was looked at as it came in.
  expect(looked, 'labels looked at as they came back').toBeGreaterThanOrEqual((level.moves.length - 1) * (spoken.length - 2));
  expect(faults).toEqual([]);
});

declare global {
  interface Window {
    __tagsScene(): any;
  }
}
