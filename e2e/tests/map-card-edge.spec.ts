import type { CDPSession, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, seedProgress, test } from './fixtures';

/**
 * A tap on the very edge of a card on the level map opens it. The browser aims a tap's click at what is under the
 * finger as it lifts, and a pressed card used to shrink away from there: the click fell on the gap beside the card,
 * and nothing happened. Now only the card's face shrinks, and the button under it stays as it is (`CardButton` in
 * apps/web/src/screens/LevelMap.tsx). The other tests here hold what a card did before and still has to do.
 *
 * Every touch is a real one, sent through the browser's own touch input: Playwright's `tap` lifts the finger at once,
 * before the card has shrunk.
 */

/** The project's own size, a phone held sideways, shows the one row of cards; an iPad shows the tall map. */
const MAPS = ['phone', 'iPad'] as const;
const IPAD = { width: 1024, height: 768 };

/** How long the finger stays down: a slow tap, by when a pressed card has shrunk. */
const HOLD = 250;
/** How far inside the card's edge the finger comes down, in CSS pixels. */
const INSIDE = 2;

const card = (page: Page, id: string) => page.locator(`[data-map-card="${id}"]`);
const one = LEVELS.find((l) => l.number === 1)!;
const two = LEVELS.find((l) => l.number === 2)!;
const EVERY_STAR = Object.fromEntries(LEVELS.map((l) => [l.id, 3]));

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

/** The iPad's map is the same in every project, so it is tested in one. */
test.beforeEach(({}, info) => {
  test.skip(info.title.startsWith('iPad') && info.project.name !== 'iphone-landscape', 'the iPad runs once');
});

/** Opens the map afresh, waits until it has come to rest, and gives the card's box. */
async function openMap(page: Page, map: (typeof MAPS)[number], id: string) {
  if (map === 'iPad') await page.setViewportSize(IPAD);
  await page.goto('?quality=low');
  await card(page, id).scrollIntoViewIfNeeded();
  await expect(card(page, id)).toBeVisible();
  let last = '';
  await expect
    .poll(async () => {
      const was = last;
      last = JSON.stringify(await card(page, id).boundingBox());
      return last === was;
    }, { message: 'the map comes to rest', intervals: [150] })
    .toBe(true);
  return (await card(page, id).boundingBox())!;
}

/** Where the page is: read in the page itself, since Playwright's own copy lags while a level loads. */
const address = (page: Page) => page.evaluate(() => location.hash);
const opens = (page: Page, hash: string) => expect.poll(() => address(page)).toContain(hash);

/** What a player sees of the card: how wide its painted box is, the button's own or that of a face within it. */
const shownWidth = (page: Page, id: string) =>
  card(page, id).evaluate((b) => {
    const painted = [b, ...b.children].find((e) => getComputedStyle(e).backgroundImage !== 'none')!;
    return painted.getBoundingClientRect().width;
  });

for (const map of MAPS)
  for (const { name, id, stars, hash } of [
    { name: "level 1's card", id: one.id, stars: {}, hash: `#/level/${one.id}` },
    { name: "Endless Jugs' card", id: 'endless', stars: EVERY_STAR, hash: '#/endless' },
  ])
    test(`${map}: a slow tap just inside each edge of ${name} opens it`, async ({ page }) => {
      await seedProgress(page, stars);
      const cdp = await page.context().newCDPSession(page);
      for (const edge of ['left', 'right', 'top', 'bottom'] as const)
        await test.step(edge, async () => {
          const box = await openMap(page, map, id);
          const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          if (edge === 'left') at.x = box.x + INSIDE;
          if (edge === 'right') at.x = box.x + box.width - INSIDE;
          if (edge === 'top') at.y = box.y + INSIDE;
          if (edge === 'bottom') at.y = box.y + box.height - INSIDE;
          await touch(cdp, 'touchStart', at);
          await page.waitForTimeout(HOLD);
          expect(await shownWidth(page, id), 'the pressed card answers the finger').toBeLessThan(box.width - 3);
          await touch(cdp, 'touchEnd');
          await opens(page, hash);
        });
    });

for (const map of MAPS) {
  test(`${map}: a swipe that starts on an open card scrolls the map and opens nothing`, async ({ page }) => {
    await seedProgress(page, EVERY_STAR);
    const cdp = await page.context().newCDPSession(page);
    const box = await openMap(page, map, two.id);
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const [dx, dy] = map === 'phone' ? [-1, 0] : [0, -1];
    await touch(cdp, 'touchStart', at);
    for (let d = 10; d <= 100; d += 10) {
      await touch(cdp, 'touchMove', { x: at.x + dx * d, y: at.y + dy * d });
      await page.waitForTimeout(16);
    }
    await touch(cdp, 'touchEnd');
    await page.waitForTimeout(800);
    const now = (await card(page, two.id).boundingBox())!;
    expect((now.x - box.x) * dx + (now.y - box.y) * dy, 'the map moved with the finger').toBeGreaterThan(40);
    expect(await address(page), 'no level opened').not.toContain('/level/');
    expect(await shownWidth(page, two.id), 'the card is no longer pressed').toBeCloseTo(box.width, 0);
  });

  test(`${map}: a slow tap on the edge of a locked card leaves it shut, and says why`, async ({ page }) => {
    await seedProgress(page, {});
    const cdp = await page.context().newCDPSession(page);
    const box = await openMap(page, map, two.id);
    await touch(cdp, 'touchStart', { x: box.x + box.width / 2, y: box.y + box.height - INSIDE });
    await page.waitForTimeout(HOLD);
    expect(await shownWidth(page, two.id), 'a locked card does not give way').toBeCloseTo(box.width, 0);
    await touch(cdp, 'touchEnd');
    await expect(page.getByTestId('locked-note')).toHaveText('Solve level 1 to open level 2.');
    expect(await address(page)).not.toContain('/level/');
  });

  test(`${map}: Enter, Space and a screen reader's press open a card`, async ({ page }) => {
    await seedProgress(page, {});
    for (const key of ['Enter', 'Space']) {
      await openMap(page, map, one.id);
      await card(page, one.id).focus();
      await page.keyboard.press(key);
      await opens(page, `#/level/${one.id}`);
    }
    // A screen reader's press reaches the page as a click with no touch before it.
    await openMap(page, map, one.id);
    await card(page, one.id).evaluate((b: HTMLElement) => b.click());
    await opens(page, `#/level/${one.id}`);
  });

  test(`${map}: the ring of a card that a keyboard is on is not hidden by its face`, async ({ page }) => {
    await seedProgress(page, {});
    const box = await openMap(page, map, one.id);
    // The part of the ring that lies on the card: two pixels of its left edge.
    const edge = () => page.screenshot({ clip: { x: box.x, y: box.y + box.height / 2 - 20, width: 2, height: 40 } });
    // The map fades in: the picture without the ring is taken once nothing changes any more.
    let plain = await edge();
    await expect
      .poll(async () => {
        const was = plain;
        plain = await edge();
        return plain.equals(was);
      }, { message: 'the map has faded in', intervals: [300] })
      .toBe(true);
    await expect(async () => {
      await page.keyboard.press('Tab');
      expect(await card(page, one.id).evaluate((b) => b === document.activeElement)).toBe(true);
    }).toPass();
    expect(plain.equals(await edge()), 'the ring shows on the card').toBe(false);
  });

  test(`${map}: a double tap on a card opens its level, and presses nothing in it`, async ({ page }) => {
    await seedProgress(page, {});
    await page.addInitScript(() => addEventListener('hashchange', () => ((window as any).__opened = ((window as any).__opened ?? 0) + 1)));
    const cdp = await page.context().newCDPSession(page);
    const box = await openMap(page, map, one.id);
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    for (let tap = 0; tap < 2; tap++) {
      await touch(cdp, 'touchStart', at);
      await page.waitForTimeout(50);
      await touch(cdp, 'touchEnd');
      await page.waitForTimeout(100);
    }
    await expect(page.getByRole('button', { name: "Let's go!" })).toBeVisible({ timeout: 60_000 });
    expect(await address(page)).toContain(`#/level/${one.id}`);
    expect(await page.evaluate(() => (window as any).__opened), 'opened once').toBe(1);
  });
}
