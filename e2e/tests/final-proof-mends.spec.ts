import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { READ_SCENE, Taps, waitCameraStill } from '../taps/harness';
import { players as LOG_PLAYERS } from '../taps/players/18-log-jam';
import { rules as RULES_18 } from '../../levels/18-log-jam/src/rules';
import { rules as RULES_27 } from '../../levels/27-timber-tangle/src/rules';
import { SYSTEM_BODY, setSystemBodySize } from '../textFit';
import { MINUTES as MINUTES9, NAMES as NAMES9, TRAVELLERS, type Move as Move9 } from '../../levels/09-bridge-five/src/rules';
import { closeHint, expect, expectClean, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * The small faults that the final proof of the launch version found (the newcomer's walk, the app play and the
 * hint look of 5 December 2026), each held here as a player meets it, at the project's own iPhone size:
 *
 *  - level 3 and Endless Jugs: holding a jug, a tap anywhere on the river empties it, as the rules card says;
 *  - level 9: every traveller a hint names stands on the screen under that name;
 *  - level 1: the loss scene's "Oops!" is whole on the screen, and it and the wolf's "*burp*" are gone once the
 *    "Oh no!" card is up;
 *  - the map: every level's card shows its whole teaser;
 *  - level 22 in a desktop window (1280 by 720): the stack stands clear of the flips counter;
 *  - level 6: when the game takes taps again after a crossing, the riders have landed: none hangs in the air in
 *    front of the guardians, and a finger on a figure that stood still finds that figure;
 *  - level 8 at the largest text, the scene turned: the hint keeps off Hint's gold band and the plate inside it;
 *  - Restart shows a level from its starting view again after a drag turned it (levels 18 and 27, where a drag that
 *    starts beside a log turns the pond), also from the "Oh no!" card of a loss that zoomed in. Undo leaves the view.
 *    Before the first move too (a fix for the first update): there Restart lights up once the view is turned, and
 *    puts back only the view; the level, and a hint already shown, stay as they were.
 *
 * Level 5's Cross button, which now warns as level 9's does, is in level-5-newcomer.spec.ts; Endless Jugs' "an 8 L
 * jug" in apps/web/src/endless/jugRiddles.test.ts. Every tap on the scene here is a touch on the screen.
 */

const level = (id: string) => LEVELS.find((l) => l.id === id)!;
const sizeOf = (page: Page) => `${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;

async function openLevel(page: Page, id: string, flags = '?debug&quality=low') {
  const l = level(id);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((x) => x.number < l.number).map((x) => [x.id, 3])));
  await page.goto(`${flags}#/level/${id}`);
  await waitForSession(page, id);
  await passRulesCard(page, l.title);
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
  // The camera lands.
  await page.waitForTimeout(3000);
}

const idle = (page: Page) => page.waitForFunction(() => !window.__riddle!.getState().busy, null, { timeout: 30_000 });

// ---- Level 3 and Endless Jugs: the river ----

/** Where the small jug stands (levels/03-two-jugs/src/layout.ts). */
const SMALL_JUG: [number, number, number] = [4.15, 0.9, 0.7];
/** The one place that answered before: a box at the pier's end (Yard.tsx, RiverTarget), by its middle and its size. */
const PIER_END = { at: [2.0, 0.35, -1.15], size: [2.2, 0.8, 1.8] };

/**
 * Points on the open river for a finger: on the water (RiverValley's, 5.8 wide, at height 0), in view, with the
 * scene on top there (no button of the page), clear of the old box at the pier's end as the screen shows it, and
 * with nothing else that takes a tap in front. Up to six, spread from the far water to the near.
 */
const riverPoints = (page: Page) =>
  page.evaluate((pier) => {
    const corners: { x: number; y: number }[] = [];
    for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) corners.push(window.__taps.project([pier.at[0] + dx * pier.size[0], pier.at[1] + dy * pier.size[1], pier.at[2] + dz * pier.size[2]])!);
    const old = { x0: Math.min(...corners.map((c) => c.x)) - 12, y0: Math.min(...corners.map((c) => c.y)) - 12, x1: Math.max(...corners.map((c) => c.x)) + 12, y1: Math.max(...corners.map((c) => c.y)) + 12 };
    // What takes a tap and is drawn (the jugs, the pump): not the river's own unseen targets.
    const drawn = new Set(window.__taps.targets().filter((t) => t.drawn).map((t) => t.uuid));
    const found: { x: number; y: number }[] = [];
    for (let z = -16; z <= 6; z += 1)
      for (let x = -2.4; x <= 2.4; x += 0.8) {
        const at = window.__taps.project([x, 0, z]);
        if (!at || at.behind || at.x < 10 || at.y < 10 || at.x > innerWidth - 10 || at.y > innerHeight - 10) continue;
        if (at.x > old.x0 && at.x < old.x1 && at.y > old.y0 && at.y < old.y1) continue;
        if (document.elementFromPoint(at.x, at.y)?.tagName !== 'CANVAS') continue;
        // Clear of every button of the page by a finger's width.
        if ([...document.querySelectorAll('button')].some((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && at.x > r.left - 14 && at.x < r.right + 14 && at.y > r.top - 14 && at.y < r.bottom + 14; })) continue;
        const hit = window.__taps.firstHit(at.x, at.y);
        if (hit && drawn.has(hit.uuid)) continue;
        if (found.some((f) => Math.hypot(f.x - at.x, f.y - at.y) < 30)) continue;
        found.push({ x: Math.round(at.x), y: Math.round(at.y) });
      }
    const step = Math.max(1, Math.floor(found.length / 6));
    return { all: found.length, points: found.filter((_, i) => i % step === 0).slice(0, 6) };
  }, PIER_END);

const jugs = (page: Page) =>
  page.evaluate(() => {
    const s = window.__riddle!.getState();
    const now = s.history[s.history.length - 1];
    return { moves: s.moves.length as number, small: now.small as number, big: now.big as number };
  });

const onScreen = (page: Page, p: [number, number, number]) =>
  page.evaluate((p) => {
    const at = window.__taps.project(p);
    if (!at) return null;
    const top = document.elementFromPoint(at.x, at.y);
    return at.x > 8 && at.y > 8 && at.x < innerWidth - 8 && at.y < innerHeight - 8 && top?.tagName === 'CANVAS' ? { x: Math.round(at.x), y: Math.round(at.y) } : null;
  }, p);

for (const place of [
  { name: 'level 3', url: '?all&debug&quality=low#/level/two-jugs' },
  { name: 'Endless Jugs', url: '?seed=3&debug&quality=low#/endless' },
]) {
  test(`${place.name}: holding a jug, a tap anywhere on the river empties it`, async ({ page, faults }) => {
    await page.addInitScript(READ_SCENE);
    await page.goto(place.url);
    const go = page.getByRole('button', { name: "Let's go!" });
    await expect(go).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
    await go.tap();
    await expect(go).toBeHidden();
    await page.waitForTimeout(3000);
    await page.waitForFunction(() => window.__taps.ready());
    const where = `${place.name} at ${sizeOf(page)}`;
    const fill = page.getByRole('button', { name: 'Fill at pump', exact: true });
    const hold = async () => {
      await idle(page);
      const at = (await onScreen(page, SMALL_JUG))!;
      await page.touchscreen.tap(at.x, at.y);
      await expect(fill, `${where}: a tap on the small jug picks it up`).toBeVisible();
      // The held jug has floated up, and its buttons stand still.
      await page.waitForTimeout(900);
    };
    // The points are chosen with the jug held: its own three buttons then stand over part of the river.
    await hold();
    const { points } = await riverPoints(page);
    expect(points.length, `${where}: points on the open river that are in view, free of the page's own buttons and clear of the pier's end`).toBeGreaterThanOrEqual(4);
    // Put down again, by a tap on the jug itself.
    const jug = (await onScreen(page, SMALL_JUG))!;
    await page.touchscreen.tap(jug.x, jug.y);
    await expect(fill).toBeHidden();

    // With no jug held, the open river is no target: nothing is played, and nothing is said.
    await page.touchscreen.tap(points[0].x, points[0].y);
    await page.waitForTimeout(600);
    expect(await jugs(page), `${where}: a tap on the open river with no jug held plays nothing`).toMatchObject({ moves: 0 });
    await expect(page.getByText('Pick up a jug first')).toHaveCount(0);

    let moves = 0;
    for (const at of points) {
      // Water in the small jug, by the pump's own button, then the jug held again.
      await hold();
      await fill.tap();
      moves++;
      await expect.poll(() => jugs(page), { message: `${where}: the small jug is filled`, timeout: 30_000 }).toMatchObject({ moves });
      expect((await jugs(page)).small).toBeGreaterThan(0);
      await hold();
      await page.touchscreen.tap(at.x, at.y);
      moves++;
      await expect.poll(() => jugs(page), { message: `${where}: holding the small jug, a tap on the river at ${at.x}, ${at.y} empties it`, timeout: 30_000 }).toMatchObject({ moves, small: 0 });
    }
    // An empty jug held over the open river is told so, as at the pier's end and by the button.
    await hold();
    await page.touchscreen.tap(points[points.length - 1].x, points[points.length - 1].y);
    await expect(page.getByText("It's already empty!")).toBeVisible();
    expect(await jugs(page)).toMatchObject({ moves });
    expectClean(faults);
  });
}

// ---- Level 9: the names Hint uses ----

for (const size of [
  { name: 'the standard text size', body: SYSTEM_BODY.standard },
  { name: 'the largest text size', body: SYSTEM_BODY.ax5 },
]) {
  test(`level 9: every traveller a hint names stands on the screen under that name, at ${size.name}`, async ({ page, faults }) => {
    await setSystemBodySize(page, size.body);
    await openLevel(page, 'bridge-five');
    const l = level('bridge-five');
    const hintButton = page.getByRole('button', { name: 'Hint' }).filter({ visible: true });
    const toast = page.getByTestId('hint-toast');
    let named = 0;
    for (const [i, move] of (l.moves as Move9[]).entries()) {
      await idle(page);
      await hintButton.tap();
      await expect(toast).toBeVisible();
      const text = (await toast.textContent()) ?? '';
      const who = TRAVELLERS.filter((t) => new RegExp(`\\b${NAMES9[t]}\\b`).test(text));
      expect(who.length, `hint ${i + 1}, "${text}": the travellers it names`).toBeGreaterThan(0);
      // The labels come to rest (they spread apart as the scene settles).
      await page.waitForTimeout(700);
      for (const t of who) {
        const label = page.getByRole('button', { name: `${NAMES9[t]}, ${MINUTES9[t]} ${MINUTES9[t] === 1 ? 'minute' : 'minutes'}`, exact: true });
        const pill = label.locator('div[title]');
        await expect(pill, `hint ${i + 1}, "${text}": ${NAMES9[t]}'s label says the name the hint uses`).toContainText(NAMES9[t]);
        await expect(pill, `hint ${i + 1}: ${NAMES9[t]}'s label still gives the minutes`).toContainText(`${MINUTES9[t]} min`);
        await expect(pill, `hint ${i + 1}, "${text}": ${NAMES9[t]}'s label is whole on the screen at ${sizeOf(page)}`).toBeInViewport({ ratio: 1 });
        const [a, b] = [(await pill.boundingBox())!, (await toast.boundingBox())!];
        expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `hint ${i + 1}, "${text}": the hint covers ${NAMES9[t]}'s label`).toBe(false);
        named++;
      }
      await playMove(page, move, i + 1);
    }
    expect(named, 'names were looked for').toBeGreaterThan(8);
    expectClean(faults);
  });
}

test('level 9: the five labels with their names stand apart, each whole on the screen, on both islands', async ({ page, faults }) => {
  await openLevel(page, 'bridge-five');
  const boxes = async () => {
    await idle(page);
    await page.waitForTimeout(1500);
    return page.evaluate((names) => {
      const out: { who: string; x: number; y: number; right: number; bottom: number }[] = [];
      for (const [who, name] of Object.entries(names)) {
        const pill = document.querySelector(`button[aria-label="${name}"] div[title]`);
        if (!pill) continue;
        const r = pill.getBoundingClientRect();
        out.push({ who, x: r.left, y: r.top, right: r.right, bottom: r.bottom });
      }
      return out;
    }, Object.fromEntries(TRAVELLERS.map((t) => [NAMES9[t], `${NAMES9[t]}, ${MINUTES9[t]} ${MINUTES9[t] === 1 ? 'minute' : 'minutes'}`])));
  };
  const check = async (when: string) => {
    const all = await boxes();
    expect(all.map((b) => b.who).sort(), `${when}: all five labels are drawn`).toEqual(TRAVELLERS.map((t) => NAMES9[t]).sort());
    for (const b of all) {
      expect(b.x >= 0 && b.right <= page.viewportSize()!.width && b.bottom <= page.viewportSize()!.height, `${when}: ${b.who}'s label is whole on the screen at ${sizeOf(page)}`).toBe(true);
      expect(b.y, `${when}: ${b.who}'s label is not cut by the top edge`).toBeGreaterThanOrEqual(0);
    }
    for (const a of all) for (const b of all) if (a.who < b.who) expect(Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1, `${when}: ${a.who}'s label lies over ${b.who}'s`).toBe(false);
  };
  await check('at the start, all five on the near island');
  // The shortest win's first crossings: the far island fills up.
  const moves = level('bridge-five').moves as Move9[];
  for (const [i, m] of moves.slice(0, moves.length - 1).entries()) {
    await playMove(page, m, i + 1);
    await check(`after crossing ${i + 1}`);
  }
  expectClean(faults);
});

// ---- Level 1: the loss scene's words ----

test('level 1: the loss scene shows "Oops!" whole, and it and the burp are gone once the "Oh no!" card is up', async ({ page, faults }) => {
  // Each drawn frame notes where the scene's words are, from before the losing move.
  await page.addInitScript(() => {
    const w = window as any;
    w.__gag = [] as { oops: number[] | null; burp: number[] | null; card: boolean }[];
    const box = (text: string) => {
      const el = [...document.querySelectorAll('div')].find((d) => d.children.length === 0 && d.textContent === text);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      // Sprung in: the word at its full size.
      return r.width > 20 ? [r.left, r.top, r.right, r.bottom] : null;
    };
    const look = () => {
      w.__gag.push({ oops: box('Oops!'), burp: box('*burp*'), card: [...document.querySelectorAll('h1, h2, h3')].some((h) => (h.textContent ?? '').includes('Oh no!')) });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto('?debug&quality=low#/level/wolf-two-sheep');
  await waitForSession(page, 'wolf-two-sheep');
  await passRulesCard(page, level('wolf-two-sheep').title);
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
  // Past the first-play guide, if it is up, and the camera's landing.
  const skip = page.getByRole('button', { name: /skip/i });
  if (await skip.count()) await skip.first().tap();
  await page.waitForTimeout(3000);
  // The farmer rows a sheep across: the wolf is left alone with the other one.
  await page.evaluate(() => window.__riddle!.getState().play({ passenger: 'sheepA' }));
  await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
  // The card has sprung in.
  await page.waitForTimeout(1500);
  const seen = await page.evaluate(() => (window as any).__gag as { oops: number[] | null; burp: number[] | null; card: boolean }[]);
  const oops = seen.filter((f) => f.oops).map((f) => f.oops!);
  const burp = seen.filter((f) => f.burp).map((f) => f.burp!);
  const { width, height } = page.viewportSize()!;
  expect(oops.length, 'frames in which "Oops!" was drawn').toBeGreaterThan(0);
  expect(burp.length, 'frames in which the burp was drawn').toBeGreaterThan(0);
  // Once it has popped in (the last frames it was up), the word is whole on the screen: it was cut by the top edge.
  const settled = oops.slice(Math.floor(oops.length / 2));
  for (const [left, top, right, bottom] of settled) expect(left >= 0 && top >= 0 && right <= width && bottom <= height, `"Oops!" at (${Math.round(left)}, ${Math.round(top)}) to (${Math.round(right)}, ${Math.round(bottom)}) is whole on the screen at ${sizeOf(page)}`).toBe(true);
  // It stands clear of the burp under it.
  const lastBurp = burp[burp.length - 1];
  const lastOops = oops[oops.length - 1];
  expect(Math.min(lastOops[2], lastBurp[2]) - Math.max(lastOops[0], lastBurp[0]) > 0 && Math.min(lastOops[3], lastBurp[3]) - Math.max(lastOops[1], lastBurp[1]) > 0, '"Oops!" lies over the burp').toBe(false);
  // With the card up and at rest, neither is on the screen any more.
  const last = seen[seen.length - 1];
  expect(last.card, 'the "Oh no!" card is up at the end').toBe(true);
  expect(last.oops, '"Oops!" is still drawn behind the card').toBeNull();
  expect(last.burp, 'the burp is still drawn behind the card').toBeNull();
  await expect(page.getByText('Oops!')).toHaveCount(0);
  await expect(page.getByText('*burp*')).toHaveCount(0);
  // Undo, and the same loss again: the words come back with the gag, and go again.
  await page.evaluate(() => window.__riddle!.getState().undo());
  await expect(page.getByRole('heading', { name: 'Oh no!' })).toHaveCount(0);
  await idle(page);
  const from = await page.evaluate(() => ((window as any).__gag as unknown[]).length);
  await page.evaluate(() => window.__riddle!.getState().play({ passenger: 'sheepA' }));
  await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  const again = (await page.evaluate(() => (window as any).__gag as { oops: number[] | null }[])).slice(from);
  expect(again.filter((f) => f.oops).length, 'frames in which "Oops!" was drawn the second time').toBeGreaterThan(0);
  await expect(page.getByText('Oops!')).toHaveCount(0);
  expectClean(faults);
});

// ---- The map: whole teasers ----

for (const size of [
  { name: 'the standard text size', body: SYSTEM_BODY.standard },
  { name: 'the largest text size', body: SYSTEM_BODY.ax5 },
]) {
  test(`the map: every level's card shows its whole teaser, at ${size.name}`, async ({ page, faults }) => {
    await setSystemBodySize(page, size.body);
    await seedProgress(page, Object.fromEntries(LEVELS.map((l) => [l.id, 3])));
    await page.goto('?quality=low#/');
    await expect(page.getByTestId('endless-card')).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(500);
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('button')]
        .filter((b) => b.querySelector('h3') && b.querySelector('p'))
        .map((b) => {
          const p = b.querySelector('p')!;
          const h = b.querySelector('h3')!;
          const card = b.getBoundingClientRect();
          const words = p.getBoundingClientRect();
          const style = getComputedStyle(p);
          // The words as laid out, line by line: a teaser cut short has lines below its own box.
          const range = document.createRange();
          range.selectNodeContents(p);
          const lines = [...range.getClientRects()];
          const medal = [...b.querySelectorAll('div')].find((d) => /^(\d+|∞)$/.test(d.textContent ?? '') && d.getBoundingClientRect().width > 60)?.getBoundingClientRect();
          return {
            title: h.textContent ?? '',
            teaser: p.textContent ?? '',
            clamp: style.webkitLineClamp,
            cut: p.scrollHeight > p.clientHeight + 1 || lines.some((l) => l.bottom > words.bottom + 1),
            inside: words.bottom <= card.bottom + 0.5 && words.left >= card.left - 0.5 && words.right <= card.right + 0.5,
            underMedal: medal ? Math.round(h.getBoundingClientRect().top - medal.bottom) : null,
            lines: Math.round(words.height / parseFloat(style.lineHeight)),
          };
        }),
    );
    expect(cards.length, 'the 35 levels and Endless Jugs').toBe(LEVELS.length + 1);
    expect(cards.filter((c) => c.cut || (c.clamp && c.clamp !== 'none')).map((c) => `${c.title}: "${c.teaser}"`), `cards whose teaser is cut short at ${sizeOf(page)}`).toEqual([]);
    expect(cards.filter((c) => !c.inside).map((c) => c.title), `cards whose teaser leaves the card at ${sizeOf(page)}`).toEqual([]);
    // Where the card shows its number as a medallion, the words stay under it.
    expect(cards.filter((c) => c.underMedal != null && c.underMedal < 0).map((c) => `${c.title} (${c.underMedal})`), `cards whose words reach up into the number at ${sizeOf(page)}`).toEqual([]);
    expect(Math.max(...cards.map((c) => c.lines)), 'the longest teaser, in lines').toBeGreaterThan(size.body === SYSTEM_BODY.standard ? 2 : 0);
    expectClean(faults);
  });
}

// ---- Level 22 in a desktop window ----

test('level 22 in a desktop window, 1280 by 720: the stack stands clear of the flips counter', async ({ page, faults }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'run once: the window is set here');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript(READ_SCENE);
  await openLevel(page, 'pancake-stack', '?all&debug&quality=low');
  await page.waitForFunction(() => window.__taps.ready());
  const counter = (await page.locator('#root .tabular-nums').filter({ visible: true }).first().locator('xpath=..').boundingBox())!;
  // The pancakes are what takes a tap in this scene, each by an unseen copy of its own shape with a little padding:
  // the top of those shapes is the top pancake's rim, or a little above it.
  const stack = await page.evaluate(() => {
    const drawn = window.__taps.targets().filter((t) => t.visible && t.box).map((t) => t.box!);
    return { top: Math.min(...drawn.map((d) => d.y0)), left: Math.min(...drawn.map((d) => d.x0)), right: Math.max(...drawn.map((d) => d.x1)), count: drawn.length };
  });
  expect(stack.count, 'pancakes found in the scene').toBeGreaterThan(3);
  expect(counter.x < stack.right && stack.left < counter.x + counter.width, 'the counter sits over the stack here, at the top middle').toBe(true);
  expect(stack.top - (counter.y + counter.height), `the stack's top (${Math.round(stack.top)}) against the counter's lower edge (${Math.round(counter.y + counter.height)}), in points`).toBeGreaterThanOrEqual(12);
  expectClean(faults);
});

// ---- Level 6: riders have landed when the game takes taps again ----

test('level 6: when the game takes taps again after a crossing, every rider has landed, and a finger on a figure that stood still finds that figure', async ({ page, faults }) => {
  await page.addInitScript(READ_SCENE);
  await openLevel(page, 'explorers-guardians');
  await page.waitForFunction(() => window.__taps.ready());
  const DECK = 0.4;
  const moves = level('explorers-guardians').moves;
  let stoodStill = 0;
  for (const [i, move] of moves.slice(0, 5).entries()) {
    await idle(page);
    await page.waitForTimeout(700);
    // Judged by the order of events, never by a clock: from the first frame drawn in which the game takes taps
    // again, for forty frames, where each of the six figures is, and what a finger finds first on the visible
    // middle of each as it stood before the move.
    await page.evaluate((m) => {
      const w = window as any;
      const session = window.__riddle!;
      const figures = window.__taps.targets().filter((t) => Math.abs(t.world[1] - 0.4) < 0.05 && Math.abs(t.world[0]) > 2.5);
      const points = figures.map((f) => ({ uuid: f.uuid, was: f.world, at: window.__taps.visibleMiddle(f.uuid, 4) }));
      w.__after = { points, frames: [] as { y: number[]; first: (string | null)[] }[] };
      session.getState().play(m);
      const look = () => {
        if (!session.getState().busy) {
          const now = window.__taps.targets();
          w.__after.frames.push({
            y: points.map((p) => now.find((t) => t.uuid === p.uuid)?.world[1] ?? -1),
            first: points.map((p) => (p.at ? (window.__taps.firstHit(p.at.x, p.at.y)?.uuid ?? null) : null)),
          });
        }
        if (w.__after.frames.length < 40) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, move);
    await page.waitForFunction(() => (window as any).__after.frames.length >= 40, null, { timeout: 60_000 });
    const seen = await page.evaluate(() => {
      const a = (window as any).__after;
      const end = window.__taps.targets();
      return {
        frames: a.frames as { y: number[]; first: (string | null)[] }[],
        points: (a.points as { uuid: string; was: number[]; at: { x: number; y: number } | null }[]).map((p) => {
          const t = end.find((e) => e.uuid === p.uuid)!;
          return { uuid: p.uuid, seen: !!p.at, still: Math.hypot(t.world[0] - p.was[0], t.world[2] - p.was[2]) < 0.01 };
        }),
      };
    });
    expect(seen.points.length, `crossing ${i + 1}: the six figures`).toBe(6);
    expect(seen.points.filter((p) => !p.still).length, `crossing ${i + 1}: figures that crossed`).toBe((move as { riders: string[] }).riders.length);
    const when = `crossing ${i + 1} at ${sizeOf(page)}`;
    for (const [f, frame] of seen.frames.entries()) {
      // Everyone stands on a bank: before the mend the riders were still aboard here, and then leapt, 0.7 high.
      expect(Math.max(...frame.y.map((y) => Math.abs(y - DECK))), `${when}, frame ${f + 1} after the game took taps again: how far from the bank's height a figure is`).toBeLessThan(0.06);
      for (const [k, p] of seen.points.entries()) {
        if (!p.still || !p.seen) continue;
        expect(frame.first[k], `${when}, frame ${f + 1} after the game took taps again: what a finger finds on a figure that stood still`).toBe(p.uuid);
      }
    }
    stoodStill += seen.points.filter((p) => p.still && p.seen).length;
  }
  expect(stoodStill, 'figures that stood still and were looked at').toBeGreaterThan(12);
  expectClean(faults);
});

// ---- Restart puts the starting view back ----

/** One finger down at `from`, moved to `to` and lifted: a drag on the touch screen. */
async function touchDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: Math.round(p.x), y: Math.round(p.y), id: 1 }] : [] });
  try {
    await touch('touchStart', from);
    await page.waitForTimeout(120);
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 });
      await page.waitForTimeout(40);
    }
    await page.waitForTimeout(120);
    await touch('touchEnd');
  } finally {
    await cdp.detach();
  }
}

/** Where the camera stands and how it is turned, rounded. */
const view = (page: Page) => page.evaluate(() => window.__taps.camera()!.map((n) => Math.round(n * 1000) / 1000).join(' '));
/** How far the camera stands from where it stood in `was`. */
const moved = (now: string, was: string) => {
  const [a, b] = [now.split(' ').map(Number), was.split(' ').map(Number)];
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
};

/** How far the camera's own turn differs between two views (the largest difference of a quaternion part). */
const turnedBy = (now: string, was: string) => {
  const [a, b] = [now.split(' ').map(Number), was.split(' ').map(Number)];
  return Math.max(...[3, 4, 5, 6].map((i) => Math.abs(a[i] - b[i])));
};

/** A point of the scene with nothing to tap or drag under it and no button of the page over it, low on the screen's middle. */
const emptyPoint = (page: Page) =>
  page.evaluate(() => {
    for (const fy of [0.5, 0.6, 0.4, 0.7, 0.3])
      for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
        const [x, y] = [Math.round(innerWidth * fx), Math.round(innerHeight * fy)];
        if (document.elementFromPoint(x, y)?.tagName !== 'CANVAS') continue;
        if (window.__taps.firstHit(x, y)) continue;
        return { x, y };
      }
    return null;
  });

for (const id of ['log-jam', 'timber-tangle', 'wolf-two-sheep']) {
  test(`Restart shows level ${level(id).number} from its starting view again, after a drag turned it; Undo leaves the view alone`, async ({ page, faults }) => {
    await page.addInitScript(READ_SCENE);
    await openLevel(page, id);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    const start = await view(page);
    const where = `level ${level(id).number} at ${sizeOf(page)}`;
    const restart = page.getByRole('button', { name: 'Restart', exact: true }).filter({ visible: true });
    const turn = async () => {
      // A finger on the empty scene, dragged sideways and up: the whole view turns, and goes low.
      const from = (await emptyPoint(page))!;
      expect(from, `${where}: a point of the empty scene`).not.toBeNull();
      await touchDrag(page, from, { x: from.x + 170, y: from.y - 90 });
      await waitCameraStill(page);
      const turned = await view(page);
      expect(moved(turned, start), `${where}: how far the drag moved the camera`).toBeGreaterThan(1);
      return turned;
    };

    // Turned, then a move, then Undo: the view stays as the player turned it.
    const turned = await turn();
    await playMove(page, level(id).moves[0], 1);
    await idle(page);
    await page.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).tap();
    await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length)).toBe(0);
    await waitCameraStill(page);
    expect(moved(await view(page), turned), `${where}: how far Undo moved the camera`).toBeLessThan(0.05);

    // A move again, and Restart: the level's own view is back.
    await playMove(page, level(id).moves[0], 1);
    await idle(page);
    await restart.tap();
    await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length)).toBe(0);
    await waitCameraStill(page);
    const back = await view(page);
    expect(moved(back, start), `${where}: how far the view after Restart (${back}) is from the view the level opened with (${start})`).toBeLessThan(0.05);
    expect(turnedBy(back, start), `${where}: how far the view after Restart is turned from the view the level opened with`).toBeLessThan(0.02);

    // The view can be turned again afterwards, as before.
    await turn();
    expectClean(faults);
  });
}

for (const id of ['log-jam', 'timber-tangle']) {
  test(`level ${level(id).number}, before the first move: a drag that misses every log turns the view, and Restart puts the starting view back`, async ({ page, faults }) => {
    await page.addInitScript(READ_SCENE);
    await openLevel(page, id);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    const start = await view(page);
    const where = `level ${level(id).number} at ${sizeOf(page)}`;
    const restart = page.getByRole('button', { name: 'Restart', exact: true }).filter({ visible: true });
    const game = () => page.evaluate(() => { const s = window.__riddle!.getState(); return { moves: s.moves.length, hint: s.hint, hintsUsed: s.hintsUsed, resets: s.resetCount }; });

    // Nothing to put back yet: Restart is greyed out, as before.
    await expect(restart, `${where}: Restart on the view the level opened with`).toBeDisabled();

    // A hint, asked before any move, and closed: it stays marked on the pond.
    await page.getByRole('button', { name: 'Hint' }).filter({ visible: true }).tap();
    await expect(page.getByTestId('hint-toast')).toBeVisible();
    await closeHint(page);
    const before = await game();
    expect(before.hint, `${where}: the hint's move`).not.toBeNull();

    // A finger on the water, on no log, dragged sideways and up: the whole view turns, and Restart lights up.
    const from = (await emptyPoint(page))!;
    expect(from, `${where}: a point of the water with no log under it`).not.toBeNull();
    await touchDrag(page, from, { x: from.x + 170, y: from.y - 90 });
    await waitCameraStill(page);
    expect(moved(await view(page), start), `${where}: how far the missed drag moved the camera`).toBeGreaterThan(1);
    expect((await game()).moves, `${where}: moves after the missed drag`).toBe(0);
    await expect(restart, `${where}: Restart once the view is turned, before any move`).toBeEnabled();

    // Restart, by a tap: the level's own view is back, Restart greys out again, and nothing else changed.
    await restart.tap();
    await waitCameraStill(page);
    const back = await view(page);
    expect(moved(back, start), `${where}: how far the view after Restart (${back}) is from the view the level opened with (${start})`).toBeLessThan(0.05);
    expect(turnedBy(back, start), `${where}: how far the view after Restart is turned from the view the level opened with`).toBeLessThan(0.02);
    await expect(restart, `${where}: Restart once the starting view is back`).toBeDisabled();
    expect(await game(), `${where}: the game after a Restart that only put the view back`).toEqual(before);

    // Play goes on as before: the first move by taps on a log and its ring, and Restart then starts the level over.
    const taps = new Taps(page, level(id), page.viewportSize()!);
    const rules = id === 'log-jam' ? RULES_18 : RULES_27;
    await LOG_PLAYERS[id].move(taps, level(id).moves[0], rules.initialState, 0);
    await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length), { message: `${where}: the first move, by taps` }).toBe(1);
    await idle(page);
    await restart.tap();
    await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length)).toBe(0);
    expect((await game()).resets, `${where}: Restart after a move starts the level over`).toBe(before.resets + 1);
    await expect(restart).toBeDisabled();
    expectClean(faults);
  });
}

// Level 10 opens tilted a little past the lowest view the player may turn to, and the controls settle it there on
// landing. That settling is not the player's turn: Restart stays greyed, with the fly-in and with Reduce Motion.
for (const motion of ['no-preference', 'reduce'] as const) {
  test.describe(`motion: ${motion}`, () => {
    test.use({ reducedMotion: motion });
    test(`level 10, untouched (motion: ${motion}): Restart stays greyed once the camera has landed`, async ({ page, faults }) => {
      await page.addInitScript(READ_SCENE);
      await openLevel(page, 'four-pillar-tower');
      await page.waitForFunction(() => window.__taps.ready());
      await waitCameraStill(page);
      await page.waitForTimeout(1500);
      await expect(page.getByRole('button', { name: 'Restart', exact: true }).filter({ visible: true }), `level 10 at ${sizeOf(page)}: Restart on the view the level opened with`).toBeDisabled();
      expectClean(faults);
    });
  });
}

test('level 1: Restart on the "Oh no!" card, from a turned view that the loss zoomed in on, glides back to the starting view', async ({ page, faults }) => {
  await page.addInitScript(READ_SCENE);
  await openLevel(page, 'wolf-two-sheep');
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  const start = await view(page);
  const from = (await emptyPoint(page))!;
  await touchDrag(page, from, { x: from.x + 170, y: from.y - 90 });
  await waitCameraStill(page);
  expect(moved(await view(page), start)).toBeGreaterThan(1);
  // The farmer rows a sheep across: the wolf is left alone with the other one, and the camera goes in on them.
  await page.evaluate(() => window.__riddle!.getState().play({ passenger: 'sheepA' }));
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.getByRole('button', { name: 'Restart' }).tap();
  await expect(card).toBeHidden();
  await waitCameraStill(page, 900);
  const back = await view(page);
  expect(moved(back, start), `level 1 at ${sizeOf(page)}: how far the view after Restart on the loss card (${back}) is from the view the level opened with (${start})`).toBeLessThan(0.05);
  expect(turnedBy(back, start)).toBeLessThan(0.02);
  expectClean(faults);
});

// ---- Level 8, the scene turned, at the largest text size ----

test("level 8 at the largest text size, the scene turned: the hint keeps off Hint's band and the plate inside it", async ({ page, faults }, testInfo) => {
  test.skip(testInfo.project.name === 'iphone-largest-landscape', 'the fault was at 667 by 375 and 852 by 393');
  await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await openLevel(page, 'three-jugs');
  const l = level('three-jugs');
  const hintButton = page.getByRole('button', { name: 'Hint' }).filter({ visible: true });
  const toast = page.getByTestId('hint-toast');
  const turnTo = async (angle: number) => {
    // Puts the camera at `angle` round its target, at once, and holds it there until the controls have let go.
    for (let held = 0, tries = 0; held < 3 && tries < 40; tries++) {
      const now = await page.evaluate((angle) => {
        const { camera, controls } = window.__camera!;
        const c = controls.current;
        const off = camera.position.clone().sub(c.target);
        const r = Math.hypot(off.x, off.z);
        const was = c.getAzimuthalAngle() as number;
        camera.position.set(c.target.x + r * Math.sin(angle), camera.position.y, c.target.z + r * Math.cos(angle));
        c.update();
        return was;
      }, angle);
      held = Math.abs(now - angle) < 2e-3 ? held + 1 : 0;
      await page.waitForTimeout(150);
    }
  };
  const found: string[] = [];
  let looked = 0;
  // Hint's first three hints, each asked with the scene turned to the left and to the right, as far as it goes.
  for (let hint = 0; hint < 3; hint++) {
    for (const angle of [0, 0.3, 0.5, 0.7, -0.3, -0.5, -0.7]) {
      await idle(page);
      await expect(toast).toBeHidden();
      await turnTo(angle);
      await hintButton.tap();
      await expect(toast).toBeVisible();
      // Sprung in and at rest: the same box three looks running.
      let box = await toast.boundingBox();
      for (let same = 0, tries = 0; same < 3 && tries < 30; tries++) {
        await page.waitForTimeout(150);
        const next = await toast.boundingBox();
        same = next && box && JSON.stringify(next) === JSON.stringify(box) ? same + 1 : 0;
        box = next;
      }
      const look = await page.evaluate(() => {
        const pill = document.querySelector('[data-testid="hint-toast"]');
        if (!pill) return null;
        const t = pill.getBoundingClientRect();
        const text = pill.textContent ?? '';
        const from = Number(/\bfrom the (\d+) litre flask\b/.exec(text)?.[1]);
        const plates = [...document.querySelectorAll('span')]
          .map((sp) => ({ litres: Number(/^\/\s*(\d+)\s*L$/.exec((sp.textContent ?? '').trim())?.[1]), plate: sp.parentElement! }))
          .filter((pl) => pl.litres)
          .map((pl) => ({ litres: pl.litres, box: pl.plate.getBoundingClientRect() }));
        const over = (b: DOMRect) => Math.min(t.right, b.right) - Math.max(t.left, b.left) > 0.5 && Math.min(t.bottom, b.bottom) - Math.max(t.top, b.top) > 0.5;
        const banded = plates.find((pl) => pl.litres === from);
        return { text, px: parseFloat(getComputedStyle(pill).fontSize), plates: plates.length, banded: !!banded, overBanded: banded ? over(banded.box) : false, covered: plates.filter((pl) => over(pl.box)).map((pl) => pl.litres) };
      });
      if (!look) throw new Error('the hint went away before a look');
      looked++;
      expect(look.plates, `hint ${hint + 1} turned ${angle}: the three plates are on the page`).toBe(3);
      expect(look.banded, `hint ${hint + 1}, "${look.text}": the plate of the flask Hint points at was found`).toBe(true);
      if (look.overBanded) found.push(`hint ${hint + 1}, "${look.text}", turned ${angle} rad, words of ${look.px} px: over the plate with Hint's band (plates covered: ${look.covered.join(', ')} L)`);
      // The scene as it opens stays clear of all three plates, as before.
      if (angle === 0 && look.covered.length) found.push(`hint ${hint + 1}, "${look.text}", the scene as it opens: over the plates of ${look.covered.join(', ')} L`);
      expect(look.px, `hint ${hint + 1} turned ${angle}: words no smaller than the standard size`).toBeGreaterThanOrEqual(16);
      // The words stay until closed: closed here, so the next look asks for them afresh with the scene turned.
      await closeHint(page);
    }
    await turnTo(0);
    await playMove(page, l.moves[hint], hint + 1);
  }
  expect(looked).toBe(21);
  expect(found, `level 8 at ${sizeOf(page)}, at the largest text size`).toEqual([]);
  expectClean(faults);
});
