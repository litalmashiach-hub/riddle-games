import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, fmt, waitCameraStill, waitIdle, type Point, type Target } from '../harness';
import { slot } from '../../../levels/07-jealous-couples/src/places';
import { BIRDS, nameOf, type Bird, type Move, type State } from '../../../levels/07-jealous-couples/src/rules';

/**
 * Level 7: a tap on a gent's top hat picks him, at whichever moment of his sway the finger lands.
 *
 * The birds sway as they stand, and a gent's hat sways with his head, by about the width of its crown.
 * A finger put on the hat could find it gone a moment later: the tap then went to a neighbour whose
 * unseen padding lay nearer, or to nobody (Mr Coral's hat, above every padding). The hat now has a
 * still, unseen reach over every place its crown can be (HatReach in Bird.tsx).
 *
 * The scene's clock is stopped at one moment of the sway to find where a hat is drawn, then at the
 * other moments to see whom the game gives a tap there. A bird drawn on top at that spot still gets the
 * tap, as everywhere in the game, so the hat must win wherever nothing else of a bird is drawn. The
 * same for Mrs Coral, on what shows of her beside Mr Teal's hat: no moment of the sway takes her from her.
 * Then a real touch, at a moment when the hat has swayed off the spot, picks its wearer.
 *
 * At the start (the left island) and before move 10 (the right island, where only a little of Mrs Coral
 * shows): the second is reached through the debug hook; every tap of the test is a real touch or a ray
 * cast the way the game casts it.
 */

const level = LEVELS.find((l) => l.id === 'jealous-couples')!;
const GENTS = BIRDS.filter((b) => b.startsWith('g'));
/** One sway lasts 2π / 0.7 s (Bird.tsx): eight moments a little over a second apart cover it. */
const MOMENTS = Array.from({ length: 8 }, (_, i) => 0.3 + i * ((2 * Math.PI) / 0.7 / 8));

/** In the page: stops and restarts the scene's clock, and tells what is drawn at a point and whom a tap there picks. */
const HAT_PROBE = () => {
  const w = window as any;
  const roots = new Set<any>();
  const hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  const prev = hook.onCommitFiberRoot.bind(hook);
  hook.onCommitFiberRoot = (id: number, root: any) => {
    roots.add(root);
    prev(id, root);
  };
  const st = () => {
    let open: any = null;
    for (const r of roots) {
      const c = r.containerInfo;
      if (!c || typeof c.getState !== 'function') continue;
      const s = c.getState();
      if (s.scene && s.internal?.active !== false && s.gl?.domElement?.isConnected) open = s;
    }
    return open;
  };
  const shown = (o: any) => {
    for (let n = o; n; n = n.parent) if (!n.visible) return false;
    return true;
  };
  const listener = (o: any) => {
    for (let n = o; n; n = n.parent) if (n.__r3f?.handlers?.onClick) return n;
    return null;
  };
  /** The crown of a top hat and its coloured band (Bird.tsx); not the brim, which has a rule of its own (brim.ts). */
  const isCrown = (m: any) => m.geometry?.type === 'CylinderGeometry' && [0.09, 0.102].includes(m.geometry.parameters.radiusTop);
  const isBrim = (m: any) => m.geometry?.type === 'CylinderGeometry' && m.geometry.parameters.radiusTop === 0.15;
  const ray = (x: number, y: number) => {
    const s = st();
    const rect = s.gl.domElement.getBoundingClientRect();
    const rc = new s.raycaster.constructor();
    rc.setFromCamera({ x: ((x - rect.left) / rect.width) * 2 - 1, y: -((y - rect.top) / rect.height) * 2 + 1 }, s.camera);
    return rc;
  };
  const drawnMeshes = () => {
    const out: any[] = [];
    st().scene.traverse((o: any) => {
      if (!o.isMesh || !shown(o)) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && (m.visible === false || (m.transparent && m.opacity < 0.05))) return;
      out.push(o);
    });
    return out;
  };
  /** The mesh drawn on top at a point, by three.js's own test, past any picking rule. */
  const topAt = (x: number, y: number, meshes = drawnMeshes()) => {
    const rc = ray(x, y);
    let best = Infinity;
    let top: any = null;
    for (const m of meshes) {
      const hits: any[] = [];
      Object.getPrototypeOf(m).raycast.call(m, rc, hits);
      for (const h of hits)
        if (h.distance < best) {
          best = h.distance;
          top = m;
        }
    }
    return top;
  };
  w.__hat = {
    freeze: (t: number) => {
      const s = st();
      s.clock.autoStart = false;
      s.clock.running = false;
      s.clock.elapsedTime = t;
      s.invalidate();
    },
    unfreeze: () => {
      const s = st();
      s.clock.autoStart = true;
      s.clock.start();
      s.invalidate();
    },
    /** Whom the game's own picking gives a tap at this point: the listening object of the first hit, as r3f orders them. */
    pick: (x: number, y: number) => {
      for (const h of ray(x, y).intersectObjects(st().internal.interaction, true)) {
        const o = listener(h.object);
        if (o) return o.uuid as string;
      }
      return null;
    },
    /** What is drawn on top at this point: whose it is, and whether it is a crown or a brim. */
    drawn: (x: number, y: number) => {
      const m = topAt(x, y);
      if (!m) return null;
      return { owner: (listener(m)?.uuid ?? null) as string | null, crown: isCrown(m), brim: isBrim(m) };
    },
    /** The deepest point of the part of a gent's crown that shows: where a finger aims at his hat. */
    crownAim: (uuid: string, step: number) => {
      let root: any = null;
      st().scene.traverse((o: any) => {
        if (o.uuid === uuid) root = o;
      });
      if (!root) return null;
      const crowns: any[] = [];
      root.traverse((o: any) => {
        if (o.isMesh && shown(o) && isCrown(o)) crowns.push(o);
      });
      const s = st();
      const rect = s.gl.domElement.getBoundingClientRect();
      // The crown's screen box, from its meshes' corners.
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const m of crowns) {
        m.updateWorldMatrix(true, false);
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox;
        for (const X of [bb.min.x, bb.max.x])
          for (const Y of [bb.min.y, bb.max.y])
            for (const Z of [bb.min.z, bb.max.z]) {
              const v = new m.position.constructor(X, Y, Z).applyMatrix4(m.matrixWorld).project(s.camera);
              const px = rect.left + ((v.x + 1) / 2) * rect.width;
              const py = rect.top + ((1 - v.y) / 2) * rect.height;
              x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
            }
      }
      if (x0 === Infinity) return null;
      const meshes = drawnMeshes();
      const nx = Math.floor((x1 - x0) / step) + 3;
      const ny = Math.floor((y1 - y0) / step) + 3;
      const at = (i: number, j: number) => ({ x: x0 + (i - 1) * step, y: y0 + (j - 1) * step });
      const inn: [number, number][] = [];
      const out: [number, number][] = [];
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const p = at(i, j);
          const top = i > 0 && j > 0 && i < nx - 1 && j < ny - 1 ? topAt(p.x, p.y, meshes) : null;
          (top && crowns.includes(top) ? inn : out).push([i, j]);
        }
      if (!inn.length) return null;
      let best = inn[0];
      let bestD = -1;
      for (const [i, j] of inn) {
        let d = Infinity;
        for (const [oi, oj] of out) d = Math.min(d, (oi - i) ** 2 + (oj - j) ** 2);
        if (d > bestD) {
          best = [i, j];
          bestD = d;
        }
      }
      return { ...at(best[0], best[1]), across: 2 * Math.sqrt(bestD) * step };
    },
  };
};

interface Drawn {
  owner: string | null;
  crown: boolean;
  brim: boolean;
}
type Probe = {
  freeze(t: number): void;
  unfreeze(): void;
  pick(x: number, y: number): string | null;
  drawn(x: number, y: number): Drawn | null;
  crownAim(uuid: string, step: number): (Point & { across: number }) | null;
};
const probe = (page: Page) => ({
  freeze: async (t: number) => {
    await page.evaluate((x) => (window as unknown as { __hat: Probe }).__hat.freeze(x), t);
    // Let the scene draw that moment: its useFrame callbacks pose the birds for the stopped clock.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
  },
  unfreeze: () => page.evaluate(() => (window as unknown as { __hat: Probe }).__hat.unfreeze()),
  pick: (p: Point) => page.evaluate(([x, y]) => (window as unknown as { __hat: Probe }).__hat.pick(x, y), [p.x, p.y] as const),
  drawn: (p: Point) => page.evaluate(([x, y]) => (window as unknown as { __hat: Probe }).__hat.drawn(x, y), [p.x, p.y] as const),
  crownAim: (uuid: string) => page.evaluate((u) => (window as unknown as { __hat: Probe }).__hat.crownAim(u, 1), uuid),
});

async function open(page: Page) {
  await page.addInitScript(READ_SCENE);
  await page.addInitScript(HAT_PROBE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  return new Taps(page, level, page.viewportSize()!);
}

const flyLabel = async (page: Page) => (await page.getByRole('button', { name: /Fly/ }).textContent()) ?? '';
const state = (page: Page) => page.evaluate(() => window.__riddle!.getState().history.at(-1) as State);

/** Each standing bird's listening object, found by where it stands. */
async function figures(page: Page, taps: Taps): Promise<Map<Bird, Target>> {
  const s = await state(page);
  const out = new Map<Bird, Target>();
  for (const b of BIRDS) {
    let t: Target | null = null;
    for (let k = 0; k < 40 && !t; k++) {
      t = await taps.targetNear(slot(b, s.at[b]), { handler: 'onClick', within: 0.1 });
      if (!t) await page.waitForTimeout(150);
    }
    if (!t) throw new Error(`no bird stands at the place of ${nameOf(b)}`);
    out.set(b, t);
  }
  return out;
}

interface Miss {
  bird: string;
  aimedAt: number;
  tappedAt: number;
  at: string;
  drawn: string;
  picked: string;
}

/**
 * For each gent: where his crown is drawn at each moment, and whom a tap there picks at every other moment.
 * For Mrs Coral: the same on the middle of what shows of her. Returns every tap that picked the wrong bird,
 * and for each gent one aim and moment at which his hat has swayed off the spot and nothing else is drawn there.
 */
async function sweep(page: Page, taps: Taps, figs: Map<Bird, Target>) {
  const p = probe(page);
  const nameBy = new Map([...figs].map(([b, t]) => [t.uuid, nameOf(b)]));
  const who = (uuid: string | null) => (uuid ? (nameBy.get(uuid) ?? 'something else') : 'nobody');
  const misses: Miss[] = [];
  const swayedOff = new Map<Bird, { at: Point; moment: number }>();
  let checked = 0;
  for (const b of [...GENTS, 'l0' as Bird]) {
    const fig = figs.get(b)!;
    for (const a of MOMENTS) {
      await p.freeze(a);
      const aim = b === 'l0' ? await taps.visibleMiddleOf(fig, nameOf(b), 2) : await p.crownAim(fig.uuid);
      expect(aim, `${nameOf(b)}'s hat shows at moment ${a.toFixed(2)} s`).not.toBeNull();
      const at = { x: aim!.x, y: aim!.y };
      for (const t of MOMENTS) {
        if (t !== a) await p.freeze(t);
        const drawn = await p.drawn(at);
        const picked = await p.pick(at);
        checked++;
        // Another bird drawn on top there (not its brim, which gives way by its own rule) keeps the tap: the finger is on it.
        const other = drawn && drawn.owner && drawn.owner !== fig.uuid && !drawn.brim ? drawn.owner : null;
        const want = other ?? fig.uuid;
        if (picked !== want)
          misses.push({ bird: nameOf(b), aimedAt: a, tappedAt: t, at: fmt(at), drawn: drawn ? `${who(drawn.owner)}${drawn.crown ? ' crown' : drawn.brim ? ' brim' : ''}` : 'nothing', picked: who(picked) });
        if (b !== 'l0' && !swayedOff.has(b) && (!drawn || drawn.owner === null)) swayedOff.set(b, { at, moment: t });
      }
    }
  }
  return { misses, swayedOff, checked };
}

/** A real touch at a point while the clock stands still; the Fly button must then name `b`. Puts the bird back after. */
async function touchPicks(page: Page, taps: Taps, figs: Map<Bird, Target>, b: Bird, at: Point, moment: number) {
  const p = probe(page);
  await p.freeze(moment);
  expect(await flyLabel(page), 'the basket is empty before the touch').toContain('tap birds');
  await taps.tapAt(at, `${nameOf(b)}'s hat`);
  await expect.poll(() => flyLabel(page), { message: `a touch at ${fmt(at)}, moment ${moment.toFixed(2)} s, picks ${nameOf(b)}: ${taps.lastTouch()}` }).toContain(nameOf(b));
  // Back out of the basket: a tap on the bird where it now sits.
  await p.unfreeze();
  await waitIdle(page);
  await page.waitForTimeout(900);
  await taps.tapVisible((await taps.targets()).find((t) => t.uuid === figs.get(b)!.uuid)!, nameOf(b));
  await expect.poll(() => flyLabel(page), { message: `${nameOf(b)} back out of the basket` }).toContain('tap birds');
  await page.waitForTimeout(900);
}

async function hatsHold(page: Page, taps: Taps, where: string) {
  const figs = await figures(page, taps);
  const { misses, swayedOff, checked } = await sweep(page, taps, figs);
  test.info().annotations.push({ type: 'taps', description: `${where}: ${checked - misses.length} of ${checked} picks right` });
  const told = misses.slice(0, 6).map((m) => `${m.bird} aimed at ${m.aimedAt.toFixed(1)} s, tapped at ${m.tappedAt.toFixed(1)} s at ${m.at}: drawn there ${m.drawn}, picked ${m.picked}`);
  expect(misses.length, `${where}: taps aimed at one moment of the sway and made at another that picked another bird or nobody, of ${checked}:\n${told.join('\n')}`).toBe(0);
  // The old fault itself, by real touches: each gent's hat has swayed off the spot, and nothing is drawn there.
  // Only a gent on the balloon's island can board: a tap on one across the gap only says so.
  const s = await state(page);
  const touched: string[] = [];
  for (const b of GENTS) {
    const off = swayedOff.get(b);
    if (off && s.at[b] === s.balloon) {
      await touchPicks(page, taps, figs, b, off.at, off.moment);
      touched.push(nameOf(b));
    }
  }
  test.info().annotations.push({ type: 'touches', description: `${where}: a real touch where the hat had swayed off picked ${touched.join(', ') || 'no gent (none on the balloon side)'}` });
  // Every gent's hat sways off its spot at some moment (else the touches above would test nothing new).
  expect([...swayedOff.keys()].sort(), `${where}: moments when a hat has swayed off its spot`).toEqual([...GENTS].sort());
  await probe(page).unfreeze();
}

test.describe('level 7: a tap on a hat', () => {
  test('picks its wearer at every moment of the sway, at the start', async ({ page }) => {
    test.setTimeout(600_000);
    const taps = await open(page);
    await hatsHold(page, taps, 'the left island, at the start');
  });

  test('picks its wearer at every moment of the sway, before move 10 on the right island', async ({ page }) => {
    test.setTimeout(600_000);
    const taps = await open(page);
    for (const [i, m] of (level.moves as Move[]).slice(0, 9).entries()) {
      await playMove(page, m, i + 1);
      await waitIdle(page);
    }
    await page.waitForTimeout(1200);
    const s = await state(page);
    expect(Object.values(s.at).filter((x) => x === 'R').length, 'most birds stand on the right island').toBeGreaterThanOrEqual(4);
    await hatsHold(page, taps, 'before move 10');
  });
});
