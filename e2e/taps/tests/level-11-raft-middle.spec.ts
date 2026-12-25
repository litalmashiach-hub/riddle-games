import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Level 11, by real touches (docs/real-tap-tests.md): a touch on the scene next to a name label is the scene's.
 *
 * On a small iPhone held sideways (667 by 375) the middle of the empty raft's deck lies 8 points off the Son's
 * unseen touch pad. Chromium moved a tap there onto the Son's label ("touch adjustment": the press as well as the
 * click), and the label boarded the Son, 10 times in 10, where the raft's warning belongs. A label now hands such a
 * touch on to the scene (`LabelTaps.scene` in levels/11-family-crossing/src/labelTaps.tsx).
 *
 * Checked, at every size: taps on the empty deck give the raft's warning and board nobody; taps just outside each
 * label's touch area do what the scene has under the finger (the raft warns, a person is picked, the water does
 * nothing); and each person's figure, and each name label, still picks that person and only them.
 */

const level = LEVELS.find((l) => l.id === 'family-crossing')!;

// Copied from levels/11-family-crossing/src (layout.ts, Raft.tsx, Scene.tsx), as the level's own player does.
type Person = 'guard' | 'thief' | 'father' | 'mother' | 'sonA' | 'sonB' | 'daughterA' | 'daughterB';
const PEOPLE: Person[] = ['father', 'mother', 'sonA', 'sonB', 'daughterA', 'daughterB', 'guard', 'thief'];
const QUAY_Y = 0.4;
const DECK_Y = 0.26;
const RAFT_X = 2.5 - 1.22;
const SLOTS: Record<Person, { x: number; z: number }> = {
  guard: { x: 3.25, z: -1.55 },
  thief: { x: 4.5, z: -1.7 },
  father: { x: 3.3, z: -0.4 },
  mother: { x: 4.45, z: -0.45 },
  sonA: { x: 3.2, z: 0.75 },
  sonB: { x: 4.15, z: 0.85 },
  daughterA: { x: 3.3, z: 1.9 },
  daughterB: { x: 4.3, z: 1.95 },
};
const SPOKEN: Record<Person, string> = {
  father: 'Dad',
  mother: 'Mom',
  sonA: 'Son, the first',
  sonB: 'Son, the second',
  daughterA: 'Daughter, the first',
  daughterB: 'Daughter, the second',
  guard: 'Guard',
  thief: 'Thief',
};
/** The start bank, where everyone stands at first. */
const slot = (p: Person): Vec3 => [-SLOTS[p].x, QUAY_Y, SLOTS[p].z];

type Box = { x: number; y: number; w: number; h: number };
/** Every name label's drawing and touch pad as they are now, and whether it takes taps. */
const labelBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-touch-pad]')].map((pad) => {
      const button = pad.closest('button')!;
      const drawing = pad.nextElementSibling as HTMLElement;
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      return { name: button.getAttribute('aria-label')!, live: !button.disabled, drawing: box(drawing), pad: box(pad) };
    }),
  );
const inside = (p: Point, b: Box, m = 0) => p.x >= b.x - m && p.x <= b.x + b.w + m && p.y >= b.y - m && p.y <= b.y + b.h + m;

test('level 11: a tap on the empty raft gives its warning, and taps beside the name labels are the scene\'s', async ({ page }) => {
  test.setTimeout(600_000);
  const size = page.viewportSize()!;
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  const taps = new Taps(page, level, size);
  await taps.labelsAtRest();

  const moves = () => page.evaluate(() => window.__riddle!.getState().moves.length as number);
  const label = (p: Person) => page.getByRole('button', { name: SPOKEN[p], exact: true });
  /** Who is on the raft now, by their name labels (pressed while aboard). */
  const aboard = async () => {
    const out: Person[] = [];
    for (const p of PEOPLE) if ((await label(p).getAttribute('aria-pressed')) === 'true') out.push(p);
    return out;
  };
  const warning = page.getByText(/^(Someone has to steer the raft\.|Only Dad, Mom or the guard can steer\.)$/);
  const settle = async () => {
    await waitIdle(page);
    await page.waitForTimeout(500);
    await taps.labelsAtRest();
  };

  // Who listens where: each person's figure, and the raft.
  const owner = new Map<string, Person | 'raft'>();
  const figure = {} as Record<Person, Awaited<ReturnType<Taps['targetNear']>>>;
  for (const p of PEOPLE) {
    figure[p] = await taps.targetNear(slot(p), { handler: 'onClick', within: 0.1 });
    expect(figure[p], `the figure of ${SPOKEN[p]}`).not.toBeNull();
    owner.set(figure[p]!.uuid, p);
  }
  const raft = (await taps.targetNear([-RAFT_X, 0, 0], { handler: 'onClick', within: 0.3 }))!;
  owner.set(raft.uuid, 'raft');

  /**
   * Whether the scene is on top at a screen point, and what it has there and 2 points round it (all one thing, or
   * `same` is false). Some spots lie on the edge of a thing that moves at rest (the raft bobs, people sway): there
   * the hit flickers, and a tap can land on the other side of the edge from where the last look was.
   */
  const AROUND: [number, number][] = [[0, 0], [-2, -2], [0, -2], [2, -2], [-2, 0], [2, 0], [-2, 2], [0, 2], [2, 2]];
  const lookAround = (at: Point) =>
    page.evaluate(([x, y, around]) => {
      const st = document.elementFromPoint(x, y);
      const hits = around.map(([dx, dy]) => window.__taps.firstHit(x + dx, y + dy)?.uuid ?? null);
      return { top: st?.tagName === 'CANVAS', same: hits.every((h) => h === hits[0]), hit: hits[0] };
    }, [at.x, at.y, AROUND] as const);
  /**
   * What the scene has under a screen point, if it is the same in 9 looks over about a second, the same 2 points
   * round it in each look, and the scene is on top there: a spot whose hit holds while the scene moves at rest.
   */
  const steadyHit = async (at: Point): Promise<Person | 'raft' | 'nothing' | null> => {
    let seen: string | null | undefined;
    for (let k = 0; k < 9; k++) {
      if (k) await page.waitForTimeout(120);
      const { top, same, hit } = await lookAround(at);
      if (!top || !same) return null;
      if (seen !== undefined && seen !== hit) return null;
      seen = hit;
    }
    return seen ? (owner.get(seen) ?? null) : 'nothing';
  };

  /** A tap that must give the raft's warning and board nobody. */
  const raftWarns = async (at: Point, what: string) => {
    await expect(warning).toBeHidden({ timeout: 10_000 });
    const m0 = await moves();
    await taps.tapAt(at, what);
    await expect(warning, `${what} at (${Math.round(at.x)}, ${Math.round(at.y)}) gives the raft's warning`).toBeVisible({ timeout: 3_000 });
    expect(await aboard(), `${what} at (${Math.round(at.x)}, ${Math.round(at.y)}) boards nobody`).toEqual([]);
    expect(await moves()).toBe(m0);
  };
  /** A tap on a name label's drawing, in its middle, as a finger would. */
  const tapLabel = async (p: Person) => {
    const b = (await label(p).locator('span:not([data-touch-pad])').first().boundingBox())!;
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  };
  /** Nobody aboard again: whoever is aboard is sent back by a tap on their label. */
  const clearRaft = async () => {
    for (const p of await aboard()) {
      await tapLabel(p);
      await expect.poll(aboard, { timeout: 5_000 }).not.toContain(p);
      await settle();
    }
    await expect(warning).toBeHidden({ timeout: 10_000 });
  };

  // 1. The empty raft's deck: its middle, and spots round it, where the deck is under the finger.
  const deck: Point[] = [];
  for (const [x, z] of [[0, 0], [-0.45, 0], [0.45, 0], [0, -0.3], [0, 0.3], [-0.45, 0.3], [0.45, 0.3], [-0.45, -0.3], [0.45, -0.3]])
    deck.push(await taps.screenOf([-RAFT_X + x, DECK_Y, z]));
  const middle = deck[0];
  expect(await steadyHit(middle), 'the middle of the deck is the raft\'s, with the scene on top').toBe('raft');
  const boxes = await labelBoxes(page);
  const nearLabel = (p: Point) => boxes.some((b) => b.live && inside(p, b.pad, 14));
  let deckTaps = 0;
  let deckNearLabel = 0;
  for (const at of deck) {
    await expect(warning).toBeHidden({ timeout: 10_000 });
    if ((await steadyHit(at)) !== 'raft') continue;
    await raftWarns(at, 'the empty raft\'s deck');
    deckTaps++;
    if (nearLabel(at)) deckNearLabel++;
  }
  expect(deckTaps).toBeGreaterThanOrEqual(5);
  test.info().annotations.push({ type: 'deck', description: `${deckTaps} deck taps gave the warning, ${deckNearLabel} of them within 14 points of a name label's touch pad` });

  // 2. Just outside each name label's touch area: the scene's own pick. Each spot is 5 or 6 points off the touch
  // pad; where that spot's hit isn't steady (on the edge of the bobbing raft, say), the nearest steady spot within 3
  // points of it that is still outside every label, at least 4 points off this pad and at most 9, stands in for it.
  const beside: { at: Point; hit: Person | 'raft' | 'nothing'; by: string }[] = [];
  const NUDGE: [number, number][] = [];
  for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) NUDGE.push([dx, dy]);
  NUDGE.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  let nudged = 0;
  for (const b of boxes.filter((b) => b.live)) {
    const { x, y, w, h } = b.pad;
    for (const spot of [
      { x: x + w + 6, y: y + h / 2 },
      { x: x - 6, y: y + h / 2 },
      { x: x + w / 2, y: y + h + 6 },
      { x: x + w + 5, y: y + h + 5 },
      { x: x - 5, y: y + h + 5 },
    ]) {
      for (const [dx, dy] of NUDGE) {
        const at = { x: spot.x + dx, y: spot.y + dy };
        if (at.x < 2 || at.y < 2 || at.x > size.width - 2 || at.y > size.height - 2) continue;
        if (boxes.some((o) => inside(at, o.drawing) || inside(at, o.pad))) continue;
        if (inside(at, b.pad, 3) || !inside(at, b.pad, 9)) continue;
        const first = await lookAround(at);
        if (!first.top || !first.same) continue;
        const hit = await steadyHit(at);
        if (!hit) continue;
        beside.push({ at, hit, by: b.name });
        if (dx || dy) nudged++;
        break;
      }
    }
  }
  expect(beside.length, 'spots just outside the name labels\' touch areas').toBeGreaterThanOrEqual(10);
  const tally: Record<string, number> = {};
  for (const { at, by } of beside) {
    // Looked at again just before the tap: after someone boards and is sent back, the labels may stand a little apart.
    const now = await labelBoxes(page);
    if (now.some((o) => inside(at, o.drawing) || inside(at, o.pad))) continue;
    await expect(warning).toBeHidden({ timeout: 10_000 });
    const hit = await steadyHit(at);
    if (!hit) continue;
    const what = `a tap ${Math.round(at.x)},${Math.round(at.y)} beside the label of ${by}`;
    if (hit === 'raft') await raftWarns(at, what);
    else {
      const m0 = await moves();
      await taps.tapAt(at, what);
      if (hit === 'nothing') {
        await page.waitForTimeout(800);
        expect(await aboard(), `${what}, on nothing that listens, boards nobody`).toEqual([]);
      } else await expect.poll(aboard, { message: `${what} picks ${SPOKEN[hit]}, whom the scene has there`, timeout: 3_000 }).toEqual([hit]);
      expect(await moves()).toBe(m0);
      await settle();
      await clearRaft();
    }
    tally[hit] = (tally[hit] ?? 0) + 1;
  }
  expect(Object.values(tally).reduce((a, b) => a + b, 0), 'taps just outside the name labels\' touch areas').toBeGreaterThanOrEqual(10);
  test.info().annotations.push({ type: 'beside labels', description: `${Object.entries(tally).map(([k, n]) => `${k} ${n}`).join(', ')}; ${nudged} of ${beside.length} spots moved up to 3 points to a steady one` });

  // 3. Each person's figure, and each name label, picks that person and nobody else.
  let figureTaps = 0;
  for (const p of PEOPLE) {
    await clearRaft();
    const fig = (await taps.targets()).find((t) => t.uuid === figure[p]!.uuid)!;
    // The middle of the part of the figure that shows clear of the labels, once it stays clear for a moment (the
    // labels slide apart after people move). Where labels cover all of it, the label is the aim (below).
    let at: Point | null = null;
    for (let tries = 0; tries < 6 && !at; tries++) {
      let p0: Point;
      try {
        p0 = await taps.visibleMiddleOf(fig, SPOKEN[p], 2, true);
      } catch {
        break;
      }
      await page.waitForTimeout(250);
      const clear = await page.evaluate(([x, y]) => document.elementsFromPoint(x, y).find((e) => !(e as HTMLElement).dataset?.touchPad)?.tagName === 'CANVAS', [p0.x, p0.y] as const);
      if (clear) at = p0;
    }
    if (at) {
      await taps.tapAt(at, `the figure of ${SPOKEN[p]}`);
      await expect.poll(aboard, { message: `a tap on the figure of ${SPOKEN[p]} picks them`, timeout: 3_000 }).toEqual([p]);
      figureTaps++;
      await settle();
      // Their label, now on the raft, sends them back.
      await tapLabel(p);
      await expect.poll(aboard, { message: `a tap on ${SPOKEN[p]}'s label on the raft sends them back`, timeout: 3_000 }).toEqual([]);
      await settle();
    }
    await tapLabel(p);
    await expect.poll(aboard, { message: `a tap on ${SPOKEN[p]}'s name label picks them`, timeout: 3_000 }).toEqual([p]);
    await settle();
    await tapLabel(p);
    await expect.poll(aboard, { timeout: 3_000 }).toEqual([]);
    await settle();
  }
  expect(figureTaps, 'figures with a part clear of the labels').toBeGreaterThanOrEqual(6);
  test.info().annotations.push({ type: 'people', description: `${figureTaps} of 8 figures tapped on their own drawing; 8 of 8 labels` });
  expect(await moves()).toBe(0);
});
