import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { READ_SCENE } from '../taps/harness';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import type { Move, Person } from '../../levels/11-family-crossing/src/rules';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 11 (Family Crossing): the name labels' last overlaps, left by the tag fix of levels 9 and 11 (#213).
 *
 * - On the move: a person picked onto the raft, or put back, hops there with their label, which crossed the labels
 *   standing still on the way (on a small iPhone the Guard's label, hopping aboard, lay 18 pixels over Dad's). Now it
 *   fades as it nears one, so that as drawn it never touches another.
 * - At rest: a label could stand over Mom's parasol (iPads, up to 480 square pixels) or over the raft's edge (small
 *   iPhone, about 400), and take a tap meant for them. Now the labels keep off both where they can, as off the people.
 *   Mom's own label may stand over her parasol, and a rider's over the raft they stand on.
 * - Riders: after a crossing the riders' labels came back only once they had hopped home, and on a slow phone they
 *   hopped late, so their labels came last. Now the ride keeps to the move's own clock: the riders stand at their
 *   places when the labels come back, and no rider's label is held back.
 *
 * Each test plays the level's shortest win through the debug hook, picking the riders by pressing their labels as
 * VoiceOver would, at the size it names (on the `iphone-landscape` project only).
 */

const level = LEVELS.find((l) => l.number === 11)!;
const SPOKEN: Record<Person, string> = { father: 'Dad', mother: 'Mom', sonA: 'Son, the first', sonB: 'Son, the second', daughterA: 'Daughter, the first', daughterB: 'Daughter, the second', guard: 'Guard', thief: 'Thief' };
/** Square pixels (4 for each point of the 2-pixel grid) by which a label may lie over the parasol or the raft, as tags-apart allows over a figure. */
const STRAY = 48;

async function open(page: Page, size: { width: number; height: number }, largest = false) {
  await page.setViewportSize(size);
  await page.addInitScript(READ_SCENE);
  // The open level's 3D state, for the parasol's and the raft's meshes (read-only), as READ_SCENE finds it.
  await page.addInitScript(() => {
    const w = window as any;
    const roots: any[] = [];
    const hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    const commit = hook.onCommitFiberRoot.bind(hook);
    hook.onCommitFiberRoot = (id: unknown, root: any) => {
      if (!roots.includes(root)) roots.push(root);
      commit(id, root);
    };
    w.__labelsScene = () => {
      let found = null;
      for (const r of roots) {
        const st = r.containerInfo?.getState?.();
        if (st?.scene && st.internal?.active !== false && st.gl?.domElement?.isConnected) found = st;
      }
      return found;
    };
  });
  if (largest) await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 10).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  if (largest) await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
  await passRulesCard(page, level.title);
  await expect(page.getByRole('button', { name: 'Dad', exact: true })).toBeEnabled();
}

/** Picks a rider by pressing their label with no finger (as VoiceOver does). */
async function pick(page: Page, who: Person) {
  const label = page.getByRole('button', { name: SPOKEN[who], exact: true });
  await expect(label).toBeEnabled();
  await label.dispatchEvent('click');
  await expect(label).toHaveAttribute('aria-pressed', 'true');
}

/** Waits until no move plays and every label is back, on, and has held still for two looks in a row. */
async function atRest(page: Page) {
  let last = '';
  for (let i = 0; i < 60; i++) {
    const key = await page.evaluate((names) => {
      if (window.__riddle!.getState().busy) return null;
      const parts: string[] = [];
      for (const n of names) {
        const b = document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`);
        if (!b || b.disabled || b.closest('[data-off]')) return null;
        const r = b.getBoundingClientRect();
        parts.push(`${Math.round(r.left)},${Math.round(r.top)}`);
      }
      return parts.join(';');
    }, Object.values(SPOKEN));
    if (key && key === last) return;
    last = key ?? '';
    await page.waitForTimeout(150);
  }
  throw new Error('the labels never came to rest');
}

test('level 11: a label on the move never touches a label standing still, and riders’ labels come back with the others', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  // The small iPhone, where they touched most: 65 of about 400 frames of the picks.
  await open(page, { width: 667, height: 375 });
  // Every frame: the closest two labels that are drawn (a label faded right out is not), and when each label is put in
  // the page and when it is on and shown, for the riders' labels.
  await page.evaluate((spoken) => {
    const w = window as any;
    const rec = { frames: 0, touching: [] as string[], drawnFaded: 0, events: [] as { t: number; ev: string; who: string }[], free: 0 };
    w.__moving = rec;
    const seen = new WeakSet<Element>();
    const shown = new Set<string>();
    let busy = false;
    const frame = () => {
      const now = performance.now();
      const b = !!window.__riddle!.getState().busy;
      if (busy && !b) rec.free = now;
      busy = b;
      const tags: { who: string; l: number; t: number; r: number; b: number }[] = [];
      for (const [who, n] of Object.entries(spoken)) {
        const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`);
        if (button && !seen.has(button)) {
          seen.add(button);
          rec.events.push({ t: now, ev: 'in', who });
        }
        const on = !!button && !button.closest('[data-off]') && getComputedStyle(button).visibility !== 'hidden';
        if (on && !shown.has(who)) rec.events.push({ t: now, ev: 'shown', who });
        if (on) shown.add(who);
        else shown.delete(who);
        if (!on) continue;
        const opacity = Number(getComputedStyle(button!.parentElement!).opacity);
        if (opacity < 1) rec.drawnFaded++;
        if (opacity <= 0.01) continue;
        const pill = button!.querySelector<HTMLElement>(':scope > span:not([aria-hidden])');
        const r = pill?.getBoundingClientRect();
        if (r && r.width > 1) tags.push({ who, l: r.left, t: r.top, r: r.right, b: r.bottom });
      }
      rec.frames++;
      for (const [i, a] of tags.entries())
        for (const c of tags.slice(i + 1)) {
          const gap = Math.max(Math.max(a.l, c.l) - Math.min(a.r, c.r), Math.max(a.t, c.t) - Math.min(a.b, c.b));
          if (gap < 1) rec.touching.push(`${a.who}'s and ${c.who}'s labels ${gap < 0 ? `overlap by ${(-gap).toFixed(1)}` : 'touch'}`);
        }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, SPOKEN);

  const faults: string[] = [];
  let lateRiders = 0;
  const moves = level.moves as Move[];
  for (const [i, move] of moves.entries()) {
    for (const who of move.riders) {
      await pick(page, who);
      await atRest(page);
    }
    const touching: string[] = await page.evaluate(() => (window as any).__moving.touching.splice(0));
    faults.push(...touching.map((t) => `picking for crossing ${i + 1}: ${t}`));
    if (i === moves.length - 1) break;
    await page.evaluate(() => ((window as any).__moving.events = []));
    await page.evaluate((m) => window.__riddle!.getState().play(m), move);
    await atRest(page);
    const { events } = await page.evaluate(() => ({ events: (window as any).__moving.events as { t: number; ev: string; who: string }[] }));
    for (const who of move.riders) {
      const inAt = events.find((e) => e.ev === 'in' && e.who === who)?.t;
      const shownAt = events.find((e) => e.ev === 'shown' && e.who === who)?.t;
      expect(inAt, `crossing ${i + 1}: ${who}'s label came back`).toBeDefined();
      // Held back while its person still hopped home: more than a frame or two after it was in the page.
      if (shownAt! - inAt! > 150) {
        lateRiders++;
        faults.push(`crossing ${i + 1}: ${who}'s label was held back ${Math.round(shownAt! - inAt!)} ms while they hopped home`);
      }
    }
  }
  const { frames, drawnFaded } = await page.evaluate(() => (window as any).__moving);
  console.log(`level 11, small iPhone: ${frames} frames read, ${drawnFaded} label-frames faded, ${lateRiders} riders' labels held back`);
  expect(frames, 'frames read').toBeGreaterThan(300);
  // The fading was seen at work: some picks pass other labels.
  expect(drawnFaded, 'label-frames faded on the move').toBeGreaterThan(0);
  expect(faults).toEqual([]);
});

const AT_REST_SIZES = [
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 1133, height: 744, name: 'iPad mini' },
  { width: 1376, height: 1032, name: 'iPad Pro 13-inch', largest: true },
];
for (const size of AT_REST_SIZES)
  test(`level 11: labels at rest keep off Mom's parasol and the raft at ${size.width} by ${size.height} (${size.name}${size.largest ? ', largest text' : ''})`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    await open(page, size, size.largest);
    const faults: string[] = [];
    let looked = 0;
    const judge = async (where: string) => {
      await atRest(page);
      const seen = await page.evaluate((spoken) => {
        const st = (window as any).__labelsScene();
        const parasol: any[] = [];
        let raftRoot: any = null;
        st.scene.traverse((m: any) => {
          const g = m.geometry;
          // Mom's parasol: the group that holds its open canopy. The raft: the group that holds its wide unseen tap box.
          if (m.isMesh && g?.type === 'ConeGeometry' && g.parameters?.openEnded && Math.abs(g.parameters.radius - 0.36) < 1e-6) m.parent.traverse((x: any) => x.isMesh && parasol.push(x));
          if (m.isMesh && g?.type === 'BoxGeometry' && Math.abs(g.parameters.width - 2.3) < 1e-6 && Math.abs(g.parameters.depth - 1.8) < 1e-6) raftRoot = m.parent;
        });
        const drawn = (m: any) => {
          for (let n = m; n; n = n.parent) if (!n.visible) return false;
          return true;
        };
        const raft: any[] = [];
        raftRoot?.traverse((m: any) => m.isMesh && drawn(m) && raft.push(m));
        const canopy = parasol.filter(drawn);
        const rect = st.gl.domElement.getBoundingClientRect();
        const rc = st.raycaster;
        const origin = rc.ray.origin.clone();
        const direction = rc.ray.direction.clone();
        const over: string[] = [];
        for (const [who, n] of Object.entries(spoken) as [string, string][]) {
          const b = document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`)!;
          const r = b.querySelector<HTMLElement>(':scope > span:not([aria-hidden])')!.getBoundingClientRect();
          const rider = b.getAttribute('aria-pressed') === 'true';
          let onParasol = 0;
          let onRaft = 0;
          for (let y = r.top + 1; y < r.bottom; y += 2)
            for (let x = r.left + 1; x < r.right; x += 2) {
              rc.setFromCamera({ x: ((x - rect.left) / rect.width) * 2 - 1, y: -((y - rect.top) / rect.height) * 2 + 1 }, st.camera);
              if (who !== 'mother' && rc.intersectObjects(canopy, false).length) onParasol += 4;
              if (!rider && rc.intersectObjects(raft, false).length) onRaft += 4;
            }
          if (onParasol) over.push(`${who}'s label over Mom's parasol (${onParasol} square pixels)`);
          if (onRaft) over.push(`${who}'s label over the raft (${onRaft} square pixels)`);
        }
        rc.ray.origin.copy(origin);
        rc.ray.direction.copy(direction);
        return { over, parasol: canopy.length, raft: raft.length };
      }, SPOKEN);
      // Measured, not passed by default: the parasol and the raft were found and read.
      expect(seen.parasol, `${where}: the parasol's meshes`).toBeGreaterThan(0);
      expect(seen.raft, `${where}: the raft's meshes`).toBeGreaterThan(5);
      looked++;
      for (const o of seen.over) if (Number(/\((\d+) square/.exec(o)![1]) > STRAY) faults.push(`${where}: ${o}`);
    };
    await judge('at the start');
    const moves = level.moves as Move[];
    for (const [i, move] of moves.entries()) {
      for (const who of move.riders) {
        await pick(page, who);
        await judge(`crossing ${i + 1}, ${who} picked`);
      }
      if (i === moves.length - 1) break;
      await page.evaluate((m) => window.__riddle!.getState().play(m), move);
      await judge(`after crossing ${i + 1}`);
    }
    expect(looked, 'looks').toBeGreaterThan(moves.length * 2);
    expect(faults, `labels over the parasol or the raft at ${size.width} by ${size.height}`).toEqual([]);
  });

/**
 * Holds still: with nobody moving, no label moves either, for 20 seconds, at the start and after the fourth crossing.
 * The first parasol rule took the parasol where it was drawn, and it sways with Mom's idle motion: the Second son's
 * label (on the small iPhone the Second daughter's too) slid a pixel or two to and fro for as long as the level was open.
 */
const STILL_SIZES = [
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 667, height: 375, name: 'iPhone SE', largest: true },
  { width: 1366, height: 1024, name: 'iPad Pro 12.9-inch' },
  { width: 1366, height: 1024, name: 'iPad Pro 12.9-inch', largest: true },
];
const STILL_MS = 20_000;
for (const size of STILL_SIZES)
  test(`level 11: labels hold still while nobody moves at ${size.width} by ${size.height} (${size.name}${size.largest ? ', largest text' : ''})`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    test.setTimeout(600_000);
    await open(page, size, size.largest);
    const watch = async (where: string) => {
      await atRest(page);
      // Every frame for 20 seconds: where each label is drawn, to a tenth of a pixel, and whether it is faded.
      const seen = await page.evaluate(
        ([spoken, ms]) =>
          new Promise<{ frames: number; moves: string[]; faded: number }>((done) => {
            const last = new Map<string, string>();
            const moves: string[] = [];
            let frames = 0;
            let faded = 0;
            const end = performance.now() + ms;
            const frame = () => {
              frames++;
              for (const [who, n] of Object.entries(spoken)) {
                const b = document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`);
                const r = b?.querySelector<HTMLElement>(':scope > span:not([aria-hidden])')?.getBoundingClientRect();
                if (!b || !r) continue;
                if (b.closest('[data-faded]') || Number(getComputedStyle(b.parentElement!).opacity) < 1) faded++;
                const at = `${r.left.toFixed(1)},${r.top.toFixed(1)}`;
                const was = last.get(who);
                if (was !== undefined && was !== at) moves.push(`${who}'s label from ${was} to ${at}`);
                last.set(who, at);
              }
              if (performance.now() < end) requestAnimationFrame(frame);
              else done({ frames, moves, faded });
            };
            requestAnimationFrame(frame);
          }),
        [SPOKEN, STILL_MS] as const,
      );
      console.log(`level 11, ${size.width} by ${size.height}${size.largest ? ' largest text' : ''}, ${where}: ${seen.frames} frames in ${STILL_MS / 1000} s, ${seen.moves.length} label moves`);
      expect(seen.frames, `${where}: frames read`).toBeGreaterThan(20);
      expect(seen.faded, `${where}: label-frames faded while nobody moves`).toBe(0);
      expect(seen.moves.slice(0, 5), `${where}: labels moved while nobody moved (${seen.moves.length} times)`).toEqual([]);
    };
    await watch('at the start');
    const moves = level.moves as Move[];
    for (const move of moves.slice(0, 4)) {
      for (const who of move.riders) {
        await pick(page, who);
        await atRest(page);
      }
      await page.evaluate((m) => window.__riddle!.getState().play(m), move);
    }
    await watch('after the fourth crossing');
  });

declare global {
  interface Window {
    __labelsScene(): any;
  }
}
