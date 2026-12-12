import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Level 11's raft, by real touches on the 3D scene (docs/real-tap-tests.md). Two faults, both judged by what the
 * game does after each touch, in order, never by how long it took:
 *
 * - The front paddle wheel turns even while the raft waits, low on the screen next to the Cast off button. A touch on
 *   it that landed between two blades did nothing at all. Every touch on the wheel must now give the raft's answer.
 * - Beside a rider's knees, as they stand on the raft, the finger sees the deck. That touch went to the raft: no
 *   rider stood up, and with a crew that may sail the raft cast off. It must now stand that rider up.
 *
 * Also checked: the raft still casts off from its own deck, the riders still answer on their figures, and the Cast
 * off button still answers all over.
 */

const level = LEVELS.find((l) => l.id === 'family-crossing')!;

// Copied from levels/11-family-crossing/src (layout.ts, Raft.tsx, Scene.tsx, People.tsx), as the level's own player does.
type Side = 'L' | 'R';
const sign = (s: Side) => (s === 'L' ? -1 : 1);
const QUAY_Y = 0.4;
const DECK_Y = 0.26;
const RAFT_X = 2.5 - 1.22;
const SLOTS: Record<string, { x: number; z: number }> = { guard: { x: 3.25, z: -1.55 }, thief: { x: 4.5, z: -1.7 }, sonA: { x: 3.2, z: 0.75 } };
const HEIGHT: Record<string, number> = { guard: 1.38, thief: 1.08, sonA: 0.82 };
const SPOKEN: Record<string, string> = { guard: 'Guard', thief: 'Thief', sonA: 'Son, the first' };
const NAME: Record<string, string> = { guard: 'Guard', thief: 'Thief', sonA: 'Son' };
const slot = (p: string, side: Side): Vec3 => [sign(side) * SLOTS[p].x, QUAY_Y, SLOTS[p].z];
const seat = (side: Side, i: number): Vec3 => [sign(side) * RAFT_X + sign(side) * (i === 0 ? 0.5 : -0.38), DECK_Y, 0.12];
/** The front paddle wheel: its hub, and its blades' reach (Raft.tsx). */
const WHEEL = { y: 0.12, z: 0.76, reach: 0.31, depth: 0.08 };

/**
 * What lies under screen points, read from the live scene by three.js's own mesh test, past every picking rule of the
 * level's: is the raft drawn there, is a given rider drawn there, does the rider's own padding lie under it, and is the
 * page element on top the scene. Nothing here touches the game.
 */
const LOOK = () => {
  const w = window as any;
  const hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  const roots = new Set<any>();
  const prev = hook.onCommitFiberRoot.bind(hook);
  hook.onCommitFiberRoot = (id: number, root: any) => {
    roots.add(root);
    prev(id, root);
  };
  const three = () => {
    let open: any = null;
    for (const r of roots) {
      const c = r.containerInfo;
      if (!c || typeof c.getState !== 'function') continue;
      const st = c.getState();
      if (st.scene && st.internal?.active !== false && st.gl?.domElement?.isConnected) open = st;
    }
    return open;
  };
  const shown = (o: any) => {
    for (let n = o; n; n = n.parent) if (!n.visible) return false;
    return true;
  };
  w.__look = (pts: [number, number][], raftU: string, riderU: string | null) => {
    const st = three();
    const find = (u: string | null) => {
      let f: any = null;
      if (u) st.scene.traverse((o: any) => o.uuid === u && (f = o));
      return f;
    };
    const meshes = (root: any, seen: boolean) => {
      const out: any[] = [];
      root?.traverse((o: any) => o.isMesh && shown(o) === seen && out.push(o));
      return out;
    };
    const raft = meshes(find(raftU), true);
    const riderRoot = find(riderU);
    const rider = meshes(riderRoot, true);
    const pad = meshes(riderRoot, false);
    const rect = st.gl.domElement.getBoundingClientRect();
    const rc = st.raycaster;
    const o0 = rc.ray.origin.clone();
    const d0 = rc.ray.direction.clone();
    const meets = (ms: any[]) =>
      ms.some((m) => {
        const h: any[] = [];
        Object.getPrototypeOf(m).raycast.call(m, rc, h);
        return h.length > 0;
      });
    const out = pts.map(([x, y]) => {
      rc.setFromCamera({ x: ((x - rect.left) / rect.width) * 2 - 1, y: -((y - rect.top) / rect.height) * 2 + 1 }, st.camera);
      return { raft: meets(raft), rider: meets(rider), pad: meets(pad), scene: document.elementFromPoint(x, y) === st.gl.domElement };
    });
    rc.ray.origin.copy(o0);
    rc.ray.direction.copy(d0);
    return out;
  };
};
type Look = { raft: boolean; rider: boolean; pad: boolean; scene: boolean };

test('level 11: the raft takes every touch on its paddle wheel, and a rider every touch beside their knees', async ({ page }) => {
  test.setTimeout(600_000);
  const size = page.viewportSize()!;
  await page.addInitScript(READ_SCENE);
  await page.addInitScript(LOOK);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  const taps = new Taps(page, level, size);
  const side: Side = 'L';
  const castOff = page.getByRole('button', { name: /Cast off/ });
  const moves = () => page.evaluate(() => window.__riddle!.getState().moves.length as number);
  const crew = async () => ((await castOff.locator('div').textContent()) ?? '').trim();
  const bubble = page.getByText(/^(Someone has to steer the raft\.|Only Dad, Mom or the guard can steer\.)$/);
  const raftU = async () => (await taps.targetNear([sign(side) * RAFT_X, 0, 0], { handler: 'onClick', within: 0.3 }))!.uuid;
  const look = async (pts: Point[], rider: string | null, times = 3): Promise<Look[][]> => {
    const raft = await raftU();
    const out: Look[][] = [];
    for (let k = 0; k < times; k++) {
      out.push(await page.evaluate(([p, a, b]) => (window as any).__look(p, a, b), [pts.map((q) => [q.x, q.y]), raft, rider] as const));
      await page.waitForTimeout(150);
    }
    return pts.map((_, i) => out.map((l) => l[i]));
  };

  /** A tap the raft must answer with its warning: the warning shows, and then clears before the next touch. */
  const raftAnswers = async (at: Point, what: string) => {
    await expect(bubble).toBeHidden({ timeout: 10_000 });
    const before = await crew();
    const m0 = await moves();
    await taps.tapAt(at, what);
    await expect(bubble, `${what} at (${Math.round(at.x)}, ${Math.round(at.y)}) gives the raft's warning`).toBeVisible({ timeout: 3_000 });
    expect(await moves()).toBe(m0);
    expect(await crew()).toBe(before);
  };

  const onQuay = async (p: string) => {
    let fig = null as Awaited<ReturnType<typeof taps.targetNear>>;
    await expect.poll(async () => (fig = await taps.targetNear(slot(p, side), { handler: 'onClick', within: 0.1 })) !== null, { timeout: 10_000 }).toBe(true);
    return fig!;
  };
  /** Puts `p` on the raft by a tap on their figure on the quay; they take seat `i`. */
  const board = async (p: string, i: number) => {
    const fig = await onQuay(p);
    await taps.tapSeenOrLabel(fig, p, page.getByRole('button', { name: SPOKEN[p], exact: true }));
    await expect
      .poll(async () => {
        const now = (await taps.targets()).find((t) => t.uuid === fig.uuid);
        const s = seat(side, i);
        return now ? Math.hypot(now.world[0] - s[0], now.world[2] - s[2]) : 99;
      }, { timeout: 10_000 })
      .toBeLessThan(0.05);
    await waitIdle(page);
    await page.waitForTimeout(600);
    return fig.uuid;
  };

  // 1. Nobody aboard: touches on the front paddle wheel, wherever it is drawn at some moment, clear of the button.
  await expect(bubble).toBeHidden();
  const hub: Vec3 = [sign(side) * RAFT_X, WHEEL.y, WHEEL.z + WHEEL.depth];
  const wheel: Point[] = [];
  for (const r of [0.12, 0.18, 0.24, 0.29])
    for (let a = 0; a < 360; a += 15) {
      const rad = (a * Math.PI) / 180;
      const y = WHEEL.y + r * Math.sin(rad);
      if (y < 0.02) continue; // under the water line, where the finger sees water
      wheel.push(await taps.screenOf([hub[0] + r * Math.cos(rad), y, hub[2]]));
    }
  const wheelLooks = await look(wheel, null, 8);
  // Where the wheel's blades are drawn at some of the looks and not at others: between blades, now and then.
  const between = wheel.filter((_, i) => wheelLooks[i].every((l) => l.scene) && wheelLooks[i].some((l) => l.raft) && wheelLooks[i].some((l) => !l.raft));
  const steady = wheel.filter((_, i) => wheelLooks[i].every((l) => l.scene && l.raft));
  expect(between.length + steady.length, 'spots on the turning paddle wheel').toBeGreaterThanOrEqual(6);
  for (const at of [...between, ...steady].slice(0, 14)) await raftAnswers(at, 'the front paddle wheel');

  // 2. Riders aboard: touches beside their knees, where the deck is drawn behind them.
  /** Spots beside the lower half of the rider in seat `i`, at most 10 pixels from the figure, with the deck drawn there and their padding under it. */
  const beside = async (who: string, i: number, uuid: string) => {
    const feet = await taps.screenOf(seat(side, i));
    const head = await taps.screenOf([seat(side, i)[0], DECK_Y + HEIGHT[who], 0.12]);
    const h = feet.y - head.y;
    const pts: Point[] = [];
    for (let y = Math.round(feet.y - h * 0.5); y <= feet.y - h * 0.15; y += 2) for (let x = Math.round(feet.x - h * 0.4); x <= feet.x + h * 0.4; x += 1) pts.push({ x: x + 0.5, y: y + 0.5 });
    const ls = await look(pts, uuid);
    const figure = new Map<number, number[]>();
    pts.forEach((p, k) => ls[k].every((l) => l.rider) && figure.set(p.y, [...(figure.get(p.y) ?? []), p.x]));
    const out = pts.filter((p, k) => figure.has(p.y) && ls[k].every((l) => l.scene && l.raft && l.pad && !l.rider) && Math.min(...figure.get(p.y)!.map((x) => Math.abs(x - p.x))) <= 10);
    expect(out.length, `spots beside the knees of the ${NAME[who]}`).toBeGreaterThanOrEqual(6);
    // Both sides of the figure, low and high in the band.
    const left = out.filter((p) => p.x < feet.x);
    const right = out.filter((p) => p.x > feet.x);
    const pick = (l: Point[]) => [0, 0.33, 0.66, 0.99].map((f) => l[Math.floor(f * (l.length - 1))]).filter(Boolean);
    return [...pick(left), ...pick(right)];
  };
  /** A tap that must stand the rider up (their name leaves the Cast off button) and do nothing else; then they board again. */
  const standsUp = async (who: string, i: number, at: Point) => {
    await expect(bubble).toBeHidden({ timeout: 10_000 });
    const m0 = await moves();
    await taps.tapAt(at, `beside the knees of the ${NAME[who]}`);
    await expect
      .poll(async () => (await moves()) > m0 || !(await crew()).includes(NAME[who]), { message: `the tap beside the ${NAME[who]}'s knees at (${Math.round(at.x)}, ${Math.round(at.y)}) stands them up`, timeout: 3_000 })
      .toBe(true);
    expect(await moves(), `the tap beside the ${NAME[who]}'s knees at (${Math.round(at.x)}, ${Math.round(at.y)}) cast off`).toBe(m0);
    await expect(bubble).toBeHidden();
    await waitIdle(page);
    await board(who, i);
  };

  // The thief alone (seat 0): a crew that may not sail, so a touch that goes to the raft shows its warning.
  const thief = await board('thief', 0);
  for (const at of await beside('thief', 0, thief)) await standsUp('thief', 0, at);
  // The thief and a son: the son in seat 1.
  const son = await board('sonA', 1);
  for (const at of await beside('sonA', 1, son)) await standsUp('sonA', 1, at);

  // 3. Nothing else lost its room. Each rider's own figure still picks them, and only them.
  for (const [who, uuid] of [['thief', thief], ['sonA', son]] as const) {
    const fig = (await taps.targets()).find((t) => t.uuid === uuid)!;
    const m0 = await moves();
    await taps.tapSeen(fig, NAME[who]);
    await expect.poll(crew, { timeout: 3_000 }).not.toContain(NAME[who]);
    expect(await moves()).toBe(m0);
    await waitIdle(page);
    await page.waitForTimeout(600);
  }
  // Nobody aboard again. The Cast off button answers all over, rim included.
  expect(await crew()).toBe('tap people to board');
  const b = (await castOff.boundingBox())!;
  for (const [fx, fy] of [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.12], [0.5, 0.88]]) {
    await expect(bubble).toBeHidden({ timeout: 10_000 });
    await page.touchscreen.tap(b.x + b.width * fx, b.y + b.height * fy);
    await expect(bubble, `Cast off at ${fx}, ${fy} of its box answers`).toBeVisible({ timeout: 3_000 });
  }
  // The guard and the thief may sail: a touch on the deck clear of them casts off.
  await board('guard', 0);
  await board('thief', 1);
  const deck: Point[] = [];
  for (const x of [-0.95, -0.8, 0.8, 0.95]) for (const z of [-0.45, 0.45]) deck.push(await taps.screenOf([sign(side) * RAFT_X + x, DECK_Y, z]));
  const deckLooks = await look(deck, null);
  const clear: Point[] = [];
  for (const [k, p] of deck.entries()) {
    if (!deckLooks[k].every((l) => l.scene && l.raft)) continue;
    const hit = await page.evaluate(([x, y]) => window.__taps.firstHit(x, y), [p.x, p.y] as const);
    if (hit?.uuid === (await raftU())) clear.push(p);
  }
  expect(clear.length, 'deck spots clear of the riders').toBeGreaterThan(0);
  const m0 = await moves();
  await taps.tapAt(clear[0], 'the raft deck');
  await expect.poll(moves, { timeout: 5_000 }).toBe(m0 + 1);
});
