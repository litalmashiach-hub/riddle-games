import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';
import { EMPTY_MS } from '../../../levels/08-three-jugs/src/gagTimes';
import type { Flask } from '../../../levels/08-three-jugs/src/rules';

/**
 * Level 8's gags, after an Undo or a Restart, and with Reduce Motion on.
 *
 * 1. A tap on an empty flask plays a gag: the flask tips over and shakes, "Nothing in it!", and 0.7 s later
 *    "plip…" as one sad drop falls; a moth flutters out. When the player taps Undo or Restart while it plays, the
 *    gag is over at once: no "plip…" comes up over the level taken back, the quip goes, no drop or moth comes out,
 *    and the next tap is taken at once (the flask no longer moves), with Reduce Motion on and off.
 * 2. With Reduce Motion on, nothing of a gag flies: the burp's potion is splats lying still round the flask, its
 *    smoke ring stands still and fades, the sad drop is a splat, and there is no moth. With it off, they fly.
 *
 * Real touches on the 3D scene and on the game's own Undo and Restart buttons. The setup move (8 L into 5 L) is
 * played through the debug hook; it is not what is tested. The scene's gag objects (GagFx in Gags.tsx) are read in
 * the page every drawn frame, known by their shapes.
 */

const TRIES = 3;
/** Where each flask stands: on its pedestal (as in e2e/taps/players/08-three-jugs.ts). */
const X: Record<Flask, number> = { 0: -1.95, 1: 0, 2: 1.95 };
const place = (f: Flask): Vec3 => [X[f], 0.36, 0];
const POUR_INTO = 'Pour into…';
const PLIP = 'plip…';
const QUIP = 'Nothing in it!';
/** "plip…" is planned this long after the tip gag's tap (Scene.tsx). The take-back must come before it. */
const PLIP_AT = 700;
/** How long the page is watched after a gag's tap. */
const WATCH_MS = 3200;

/**
 * After READ_SCENE: keeps the 3D roots too, and gives the open level's three.js scene as `__gagScene()`, for reading
 * the gag objects in the page (the same choice of root as READ_SCENE's own).
 */
const GAG_SCENE = () => {
  const w = window as any;
  const hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  const roots = new Set<any>();
  const commit = hook.onCommitFiberRoot;
  hook.onCommitFiberRoot = function (id: number, root: any) {
    roots.add(root);
    return commit.call(this, id, root);
  };
  w.__gagScene = () => {
    let open = null;
    for (const r of roots) {
      const c = r.containerInfo;
      if (!c || typeof c.getState !== 'function') continue;
      const st = c.getState();
      if (st.scene && st.internal?.active !== false && st.gl?.domElement?.isConnected) open = st.scene;
    }
    return open;
  };
};

async function open(page: Page, reduce: boolean) {
  const level = LEVELS.find((l) => l.id === 'three-jugs')!;
  await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await page.addInitScript(READ_SCENE);
  await page.addInitScript(GAG_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), 'Reduce Motion as asked').toBe(reduce);
  // The time of every finger lift on the page, in the page's own clock: a tap is acted on when the finger lifts.
  await page.evaluate(() => {
    const w = window as any;
    w.__lifts = [] as number[];
    document.addEventListener('pointerup', (e) => w.__lifts.push(e.timeStamp), true);
  });
  return { level, taps: new Taps(page, level, page.viewportSize()!) };
}

/** The screen point of each flask, read now (they stand still between moves). */
async function flaskPoints(taps: Taps): Promise<Record<Flask, Point>> {
  const out = {} as Record<Flask, Point>;
  for (const f of [0, 1, 2] as Flask[]) {
    const t = await taps.targetNear(place(f), { handler: 'onClick', within: 0.5 });
    expect(t, `flask ${f} listens on its pedestal`).toBeTruthy();
    out[f] = taps.middleOf(t!);
  }
  return out;
}

/** The middle of one of the play screen's buttons. */
async function buttonPoint(page: Page, label: string): Promise<Point> {
  const box = await page.locator(`button[aria-label="${label}"]`).boundingBox();
  expect(box, `the ${label} button is on screen`).toBeTruthy();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

/** Touches these points one straight after the other, never waiting for the scene. Returns the lift times. */
async function tapRun(page: Page, points: Point[]): Promise<number[]> {
  const before = await page.evaluate(() => (window as any).__lifts.length as number);
  for (const p of points) await page.touchscreen.tap(p.x, p.y);
  await page.waitForFunction((n) => (window as any).__lifts.length >= n, before + points.length);
  return page.evaluate((n) => ((window as any).__lifts as number[]).slice(n), before);
}

/** What one drawn frame showed of the gags. */
interface Frame {
  t: number;
  moves: number;
  resets: number;
  plip: boolean;
  quip: boolean;
  /** Each gag object shown in this frame, by name (drops and puffs by name and number): its place, turn and size. */
  shown: Record<string, number[]>;
}

/** Starts reading every drawn frame: the words on the page, the game's moves and the gag objects in the scene. */
async function watch(page: Page) {
  await page.evaluate(
    ([plip, quip]) => {
      const w = window as any;
      w.__frames = [] as Frame[];
      w.__watching = true;
      const r = (n: number) => Math.round(n * 1e4) / 1e4;
      const seen = (o: any) => {
        for (let n = o; n; n = n.parent) if (!n.visible) return false;
        return true;
      };
      const look = () => {
        if (!w.__watching) return;
        const s = w.__riddle.getState();
        const text = document.body.innerText;
        const shown: Record<string, number[]> = {};
        const scene = w.__gagScene();
        if (scene) {
          // The gag objects (GagFx in Gags.tsx), known by their shapes: no other object of the level has these.
          const found: Record<string, any> = {};
          scene.traverse((o: any) => {
            const g = o.geometry;
            const p = g?.parameters ?? {};
            if (o.isInstancedMesh && g.type === 'IcosahedronGeometry' && p.radius === 0.045) found['gag-drops'] = o;
            else if (o.isInstancedMesh && g.type === 'IcosahedronGeometry' && p.radius === 0.14) found['gag-puffs'] = o;
            else if (o.isMesh && g.type === 'TorusGeometry' && p.radius === 0.18 && p.tube === 0.06) found['gag-ring'] = o;
            else if (o.isMesh && g.type === 'CapsuleGeometry' && p.radius === 0.025 && p.height === 0.09) found['gag-moth'] = o.parent;
          });
          w.__gagObjects = Object.keys(found).sort();
          for (const name of ['gag-moth', 'gag-ring']) {
            const o = found[name];
            if (o && seen(o)) shown[name] = [...o.position.toArray(), ...o.rotation.toArray().slice(0, 3), ...o.scale.toArray()].map(r);
          }
          for (const name of ['gag-drops', 'gag-puffs']) {
            const o = found[name];
            if (!o || !seen(o)) continue;
            const a = o.instanceMatrix.array as Float32Array;
            for (let i = 0; i < o.count; i++) {
              const m = Array.from(a.subarray(i * 16, i * 16 + 16)).map(r);
              // A hidden instance is put far under the floor at size 0.
              if (m[13] < -40 || (m[0] === 0 && m[5] === 0 && m[10] === 0)) continue;
              shown[`${name}#${i}`] = m;
            }
          }
        }
        w.__frames.push({ t: performance.now(), moves: s.moves.length, resets: s.resetCount, plip: text.includes(plip), quip: text.includes(quip), shown });
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    },
    [PLIP, QUIP] as const,
  );
}

async function stopWatching(page: Page): Promise<Frame[]> {
  const { frames, objects } = await page.evaluate(() => {
    const w = window as any;
    w.__watching = false;
    return { frames: w.__frames as Frame[], objects: w.__gagObjects as string[] };
  });
  // The test reads what it means to: every gag object is found in the scene.
  expect(objects, 'gag objects found in the scene').toEqual(['gag-drops', 'gag-moth', 'gag-puffs', 'gag-ring']);
  return frames;
}

/** Every gag object that moved, or changed its size, from one drawn frame to the next while shown in both. */
function motions(frames: Frame[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1].shown;
    const b = frames[i].shown;
    for (const k of Object.keys(b)) if (a[k] && a[k].some((v, j) => Math.abs(v - b[k][j]) > 1e-3)) out.push(`${k} at ${Math.round(frames[i].t)}`);
  }
  return out;
}

for (const action of ['Undo', 'Restart'] as const) {
  for (const reduce of [false, true]) {
    test(`level 8, Reduce Motion ${reduce ? 'on' : 'off'}: ${action} during the tip gag ends it, with no "plip…" after, and the next tap is taken`, async ({ page, faults }) => {
      const { taps } = await open(page, reduce);
      // 8 L into 5 L, so that there is a move to take back; the 3 L flask stays empty.
      await playMove(page, { from: 0, to: 1 }, 1);
      await waitIdle(page);
      const at = await flaskPoints(taps);
      const button = await buttonPoint(page, action);
      const late: string[] = [];
      for (let tri = 1; ; tri++) {
        const resets = await page.evaluate(() => window.__riddle!.getState().resetCount);
        await watch(page);
        // The empty 3 L flask tapped (it tips over), the button straight away, and the 8 L flask straight after:
        // after the take-back the flask that tipped no longer moves, so nothing holds that tap.
        const [gagAt, backAt, pickAt] = await tapRun(page, [at[2], button, at[0]]);
        // Taken back: no move left (and, for Restart, a new run).
        await page.waitForFunction(
          ([r, restart]) => {
            const s = window.__riddle!.getState();
            return s.moves.length === 0 && (!restart || s.resetCount !== r);
          },
          [resets, action === 'Restart'] as const,
          { timeout: 10_000 },
        );
        await page.waitForFunction((until) => performance.now() > until, gagAt + WATCH_MS, { timeout: WATCH_MS + 10_000 });
        const frames = await stopWatching(page);
        const gap = backAt - gagAt;
        const pickGap = pickAt - gagAt;
        // The gag was on screen before the take-back: the alchemist said so. On a slow test machine its words can
        // come too late; such a try proves nothing.
        const before = frames.filter((f) => f.t < backAt);
        const shown = before.some((f) => f.quip);
        // The case: the take-back before "plip…" was due, and the pick while the gag, left alone, would still play.
        if (shown && gap < PLIP_AT - 100 && pickGap < EMPTY_MS - 100) {
          const timing = `${action} ${Math.round(gap)} ms after the gag; pick ${Math.round(pickGap)} ms after it (the gag lasts ${EMPTY_MS} ms)`;
          test.info().annotations.push({ type: 'timing', description: timing });
          await expect(page.getByText(POUR_INTO), `the tap ${Math.round(pickGap)} ms after the gag, after the ${action}, picked the flask`).toBeVisible({ timeout: 1_000 });
          expect(before.some((f) => f.plip), '"plip…" had not come up before the take-back').toBe(false);
          const k = frames.findIndex((f) => f.t >= backAt && f.moves === 0 && (action === 'Undo' || f.resets !== resets));
          expect(k, `the ${action} was seen`).toBeGreaterThan(0);
          const after = frames.slice(k);
          expect(after.filter((f) => f.plip).map((f) => Math.round(f.t - backAt)), `ms after the ${action} at which "plip…" showed`).toEqual([]);
          // A frame or two for the scene to draw the take-back.
          const settled = frames.slice(k + 3);
          expect(settled.filter((f) => f.quip).map((f) => Math.round(f.t - backAt)), `ms after the ${action} at which the gag's quip still showed`).toEqual([]);
          const leftovers = [...new Set(settled.flatMap((f) => Object.keys(f.shown).map((n) => n.replace(/#\d+$/, ''))))];
          expect(leftovers, `gag objects drawn after the ${action}`).toEqual([]);
          break;
        }
        late.push(`${shown ? '' : 'the gag not yet on screen; '}${action} ${Math.round(gap)} ms, pick ${Math.round(pickGap)} ms`);
        if (tri === TRIES)
          expect(late, `the gag on screen, the ${action} within ${PLIP_AT - 100} ms of it and the pick within ${EMPTY_MS - 100} ms, in ${TRIES} tries`).toEqual([]);
        // Back to where the try started.
        await page.waitForTimeout(EMPTY_MS + 1500);
        await page.evaluate(() => window.__riddle!.getState().restart());
        await waitIdle(page);
        await playMove(page, { from: 0, to: 1 }, 1);
        await waitIdle(page);
      }
      if (late.length) test.info().annotations.push({ type: 'tries that came too late', description: late.join('; ') });
      expectClean(faults);
    });
  }
}

interface Gag {
  name: string;
  /** Debug-hook moves that set the board up. */
  setup: { from: Flask; to: Flask }[];
  /** The touches that make the gag. */
  gag: Flask[];
  quip: string;
}

const GAGS: Gag[] = [
  { name: 'the burp of a full flask', setup: [{ from: 0, to: 1 }], gag: [0, 1], quip: "It's full!" },
  { name: 'the tip of an empty flask', setup: [], gag: [2], quip: QUIP },
];

for (const g of GAGS) {
  test(`level 8, Reduce Motion on: nothing of ${g.name} flies; a still sign shows`, async ({ page, faults }) => {
    const { taps } = await open(page, true);
    for (const [i, m] of g.setup.entries()) await playMove(page, m, i + 1);
    await waitIdle(page);
    const at = await flaskPoints(taps);
    await watch(page);
    const lifts = await tapRun(page, g.gag.map((f) => at[f]));
    await expect(page.getByText(g.quip), 'the gag played').toBeVisible();
    await page.waitForFunction((until) => performance.now() > until, lifts[lifts.length - 1] + WATCH_MS, { timeout: WATCH_MS + 10_000 });
    const frames = (await stopWatching(page)).filter((f) => f.t >= lifts[0]);
    expect(frames.length, 'frames drawn while watched').toBeGreaterThan(10);
    const names = new Set(frames.flatMap((f) => Object.keys(f.shown).map((n) => n.replace(/#\d+$/, ''))));
    expect(motions(frames), 'gag objects that moved or changed size from one frame to the next').toEqual([]);
    expect(names.has('gag-moth'), 'no moth (it only flies)').toBe(false);
    // The still sign: splats of potion (the burp's, or the sad drop's), and for a burp the smoke ring.
    expect(names.has('gag-drops'), 'splats show').toBe(true);
    if (g.gag.length === 2) expect(names.has('gag-ring'), 'the smoke ring shows').toBe(true);
    expectClean(faults);
  });

  test(`level 8, Reduce Motion off: ${g.name} throws its drops${g.gag.length === 1 ? ' and moth' : ' and smoke ring'} as before`, async ({ page, faults }) => {
    const { taps } = await open(page, false);
    for (const [i, m] of g.setup.entries()) await playMove(page, m, i + 1);
    await waitIdle(page);
    const at = await flaskPoints(taps);
    await watch(page);
    const lifts = await tapRun(page, g.gag.map((f) => at[f]));
    await expect(page.getByText(g.quip), 'the gag played').toBeVisible();
    await page.waitForFunction((until) => performance.now() > until, lifts[lifts.length - 1] + WATCH_MS, { timeout: WATCH_MS + 10_000 });
    const frames = (await stopWatching(page)).filter((f) => f.t >= lifts[0]);
    const moved = new Set(motions(frames).map((m) => m.replace(/#\d+ at .*$| at .*$/, '')));
    // This also shows that the frames above are read: with Reduce Motion off the same objects are seen moving.
    expect([...moved].sort(), 'gag objects seen moving').toEqual(g.gag.length === 1 ? ['gag-drops', 'gag-moth', 'gag-puffs'] : ['gag-drops', 'gag-ring']);
    expectClean(faults);
  });
}
