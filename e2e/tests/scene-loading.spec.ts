import { LEVELS } from '../levels';
import { expect, expectClean, passRulesCard, playMove, test, waitForSession, type PageFaults } from './fixtures';
import type { Page } from '@playwright/test';
import { setSystemBodySize, SYSTEM_BODY, textFaults } from '../textFit';

/**
 * A level is never a blank screen: while its scene is made a loading sign shows, and when the
 * scene can't be drawn a card says so, with a way to try again and a way back to the map.
 *
 * The browser is made slow, or broken, on purpose here. The game itself is the production build, unchanged.
 */

const one = LEVELS[0];
const curtain = (page: Page) => page.getByRole('status', { name: 'Loading level' });
const message = (page: Page) => page.getByRole('alertdialog', { name: "This level can't be shown" });

/**
 * What the browser and the 3D library log when a context is refused or lost. These are the fault
 * that the test plants, so they are taken out; anything else still fails the test.
 */
const PLANTED = /WebGL|context|reading 'alpha'|3D scene could not be drawn/i;
function dropPlanted(faults: PageFaults) {
  faults.consoleErrors = faults.consoleErrors.filter((t) => !PLANTED.test(t));
  faults.pageErrors = faults.pageErrors.filter((t) => !PLANTED.test(t));
}

test('the app shows its loading mark until the game has started', async ({ page }) => {
  // Hold the game's script back, as a slow device would.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('', { waitUntil: 'commit' });
  const boot = page.getByRole('status', { name: 'Loading Riddle Games' });
  await expect(boot).toBeVisible();
  // It fades in after a moment (so that a fast start shows nothing), then stays.
  await expect(boot).toHaveCSS('opacity', '1');
  await expect(page.getByRole('heading', { name: 'Riddle Games' })).toHaveCount(0);

  release();
  await expect(page.getByRole('heading', { name: 'Riddle Games' })).toBeVisible();
  await expect(boot).toHaveCount(0);
});

/**
 * Slows the scene on purpose: the browser says "still compiling" for every shader until the test
 * lets go with `__compiled = true`. `waitMs` replaces the game's own wait for a first drawing.
 */
async function holdShaders(page: Page, waitMs?: number) {
  await page.addInitScript((ms) => {
    if (ms != null) (window as any).__sceneWaitMs = ms;
    const STATUS = 0x91b1; // COMPLETION_STATUS_KHR
    for (const GL of [WebGLRenderingContext, WebGL2RenderingContext]) {
      // Typed by name alone: the WebXR types add a narrower overload that `.call` would pick.
      const getExtension: (this: WebGLRenderingContextBase, name: string) => unknown = GL.prototype.getExtension;
      GL.prototype.getExtension = function (this: any, name: string) {
        const real = getExtension.call(this, name);
        return name === 'KHR_parallel_shader_compile' ? (real ?? { COMPLETION_STATUS_KHR: STATUS }) : real;
      } as any;
      const getProgramParameter = GL.prototype.getProgramParameter;
      GL.prototype.getProgramParameter = function (this: any, program: WebGLProgram, pname: number) {
        if (pname === STATUS) return (window as any).__compiled === true;
        return getProgramParameter.call(this, program, pname);
      };
    }
  }, waitMs ?? null);
}

test('a level shows a loading sign until its scene is drawn', async ({ page }) => {
  // The game's patience is set far beyond this test's length, so that a slow test machine can't run into it.
  await holdShaders(page, 3_600_000);

  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);

  // Behind the rules card: the curtain covers the canvas, and the card says what is going on.
  await expect(curtain(page)).toBeVisible();
  await expect(page.getByText('Setting the scene')).toBeVisible();
  await passRulesCard(page, one.title);

  // With the card gone and the scene still not drawn, the sign is in the middle of the screen, and it stays.
  await expect(curtain(page)).toBeVisible();
  await expect(curtain(page).getByText('Setting the scene')).toBeVisible();
  await page.waitForTimeout(4000);
  await expect(curtain(page)).toBeVisible();
  // The way back is in reach all the while.
  await expect(page.getByRole('button', { name: 'Back to levels' })).toBeVisible();

  await page.evaluate(() => ((window as any).__compiled = true));
  await expect(curtain(page)).toHaveCount(0);
  await expect(page.getByText('Setting the scene')).toHaveCount(0);
  await playMove(page, one.moves[0], 1);
});

/**
 * The rules card's own small loading line, with the words at their largest (Larger Text, docs/larger-text.md).
 * Apple's accessibility audit showed it in pieces on the card in the iPhone simulator: "THE SCENE" on a small
 * iPhone, "SCENE" on a large one. While the scene loads, every word of it shows, inside the card; once the
 * scene is drawn the line is out of the drawing altogether, not only see-through, and keeps its room.
 */
test('at the largest text, the rules card says "Setting the scene" whole, and the line is gone once the scene is drawn', async ({ page }) => {
  await holdShaders(page, 3_600_000);
  await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
  const card = page.getByRole('dialog', { name: `Rules: level ${one.number}, ${one.title}` });
  const line = card.getByTestId('rules-loading');
  await expect(line).toBeVisible();
  await expect(line).toHaveCSS('opacity', '1');
  // The card springs in; let it land.
  await page.waitForTimeout(800);
  expect(await textFaults(page), 'no word of the rules card is cut or covered').toEqual([]);
  // Each line of the words, as laid out: inside the line's own box (nothing spills from it), the card's side column and the screen.
  const laid = await line.evaluate((el) => {
    const words = el.querySelector(':scope > span:last-child')!;
    const range = document.createRange();
    range.selectNodeContents(words);
    const box = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    return {
      text: words.textContent,
      lines: [...range.getClientRects()].map(box),
      own: box(el.getBoundingClientRect()),
      column: box(el.parentElement!.getBoundingClientRect()),
      columnScrolls: el.parentElement!.scrollHeight > el.parentElement!.clientHeight + 1,
      view: { width: innerWidth, height: innerHeight },
    };
  });
  expect(laid.text).toBe('Setting the scene');
  expect(laid.lines.length, 'the words are laid out').toBeGreaterThan(0);
  expect(laid.columnScrolls, 'the side column shows all it holds without scrolling').toBe(false);
  for (const r of laid.lines) {
    for (const [name, b] of [['its own box', laid.own], ['the side column', laid.column], ['the screen', { left: 0, top: 0, right: laid.view.width, bottom: laid.view.height }]] as const) {
      expect(r.left, `a line of the words starts inside ${name}`).toBeGreaterThanOrEqual(b.left - 1);
      expect(r.right, `a line of the words ends inside ${name}`).toBeLessThanOrEqual(b.right + 1);
      expect(r.top, `a line of the words is under the top of ${name}`).toBeGreaterThanOrEqual(b.top - 1);
      expect(r.bottom, `a line of the words is above the bottom of ${name}`).toBeLessThanOrEqual(b.bottom + 1);
    }
  }
  await expect(card.getByRole('button', { name: "Let's go!" })).toBeInViewport({ ratio: 1 });
  await test.info().attach('rules card while the scene loads, largest text', { body: await page.screenshot(), contentType: 'image/png' });

  // The scene is drawn: the line fades, then is taken out of the drawing, and "Let's go!" stays where it was.
  const before = (await card.getByRole('button', { name: "Let's go!" }).boundingBox())!;
  await page.evaluate(() => ((window as any).__compiled = true));
  await expect(curtain(page)).toHaveCount(0);
  await expect(line).toHaveCSS('visibility', 'hidden');
  await expect(line).toHaveAttribute('aria-hidden', 'true');
  const after = (await card.getByRole('button', { name: "Let's go!" }).boundingBox())!;
  expect(Math.abs(after.y - before.y), 'the button did not move when the line went').toBeLessThanOrEqual(1);
});

test('a scene that is still not drawn after the wait gets the card, never a bare screen', async ({ page }) => {
  // The game's own wait, untouched. The page keeps its own record, on its own clock, so the speed of
  // the test machine has no part in it: what was up 15 seconds after the loading sign first showed,
  // and whether the sign was ever gone while neither the card nor the drawn scene had taken its place.
  await holdShaders(page);
  await page.addInitScript(() => {
    const w = window as any;
    w.__seen = { early: null, bare: false };
    const look = () => ({
      sign: !!document.querySelector('[role="status"][aria-label="Loading level"]'),
      card: !!document.querySelector('[role="alertdialog"]'),
    });
    let signed = false;
    new MutationObserver(() => {
      const now = look();
      if (now.sign && !signed) {
        signed = true;
        setTimeout(() => (w.__seen.early = look()), 15_000);
      }
      if (signed && !now.sign && !w.__compiled) w.__seen.bare = true;
    }).observe(document, { childList: true, subtree: true });
  });

  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(curtain(page)).toBeVisible();

  // The wait is 30 seconds. Then the card comes, over the rules card and the loading sign.
  await expect(message(page)).toBeVisible({ timeout: 120_000 });
  const seen = await page.evaluate(() => (window as any).__seen);
  expect(seen.early, 'after 15 seconds: the loading sign still, and no card yet').toEqual({ sign: true, card: false });
  await expect(curtain(page)).toBeVisible();
  await expect(message(page).getByRole('button', { name: 'All levels' })).toBeInViewport({ ratio: 1 });

  // Trying again starts the wait anew: the card goes, the sign stays.
  await message(page).getByRole('button', { name: 'Try again' }).tap();
  await expect(message(page)).toHaveCount(0);
  await expect(curtain(page)).toBeVisible();
  expect(await page.evaluate(() => (window as any).__seen.bare), 'the sign was gone with nothing in its place').toBe(false);

  // Once the device gets there, the level is drawn and plays.
  await page.evaluate(() => ((window as any).__compiled = true));
  await expect(curtain(page)).toHaveCount(0);
  await expect(message(page)).toHaveCount(0);
  await passRulesCard(page, one.title);
  await playMove(page, one.moves[0], 1);
});

test('a scene that is drawn late after all takes the card away by itself', async ({ page }) => {
  await holdShaders(page, 3000);
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(message(page)).toBeVisible();
  await expect(curtain(page)).toBeVisible();

  await page.evaluate(() => ((window as any).__compiled = true));
  await expect(message(page)).toHaveCount(0);
  await expect(curtain(page)).toHaveCount(0);
  await passRulesCard(page, one.title);
  await playMove(page, one.moves[0], 1);
});

for (const [name, plant] of [
  [
    'the device gives no 3D context',
    () => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: any[]) {
        if (/webgl/.test(type) && !(window as any).__allow3d) return null;
        return (getContext as any).call(this, type, ...rest);
      } as any;
    },
  ],
  [
    // What the iPhone simulator did: "null is not an object (evaluating 'e.getContext().getContextAttributes().alpha')".
    'the 3D context is dead on arrival',
    () => {
      for (const GL of [WebGLRenderingContext, WebGL2RenderingContext]) {
        const getContextAttributes = GL.prototype.getContextAttributes;
        GL.prototype.getContextAttributes = function (this: any) {
          return (window as any).__allow3d ? getContextAttributes.call(this) : null;
        };
      }
    },
  ],
] as const) {
  test(`when ${name}, the level says so and offers two ways out`, async ({ page, faults }) => {
    await page.addInitScript(plant);
    await page.goto(`?debug&quality=low#/level/${one.id}`);
    await waitForSession(page, one.id);

    await expect(message(page)).toBeVisible();
    await expect(message(page)).toContainText("Your device didn't draw the 3D scene this time.");
    const again = message(page).getByRole('button', { name: 'Try again' });
    const back = message(page).getByRole('button', { name: 'All levels' });
    await expect(again).toBeInViewport({ ratio: 1 });
    await expect(back).toBeInViewport({ ratio: 1 });

    // Trying again while the fault lasts brings the card back, not a blank screen.
    await again.tap();
    await expect(message(page)).toBeVisible();

    // Once the device gives a context, trying again draws the level, and it plays.
    await page.evaluate(() => ((window as any).__allow3d = true));
    await again.tap();
    await expect(message(page)).toHaveCount(0);
    await expect(page.locator('canvas')).toBeVisible();
    await passRulesCard(page, one.title);
    await expect(curtain(page)).toHaveCount(0);
    await playMove(page, one.moves[0], 1);

    dropPlanted(faults);
    expectClean(faults);
  });

  test(`when ${name}, "All levels" leads back to the map`, async ({ page, faults }) => {
    await page.addInitScript(plant);
    await page.goto(`?debug&quality=low#/level/${one.id}`);
    await expect(message(page)).toBeVisible();
    await message(page).getByRole('button', { name: 'All levels' }).tap();
    await expect(page.getByRole('heading', { name: 'Riddle Games' })).toBeVisible();
    await expect(page).not.toHaveURL(/#\/level\//);
    await expect(message(page)).toHaveCount(0);
    dropPlanted(faults);
    expectClean(faults);
  });
}

/** Takes the 3D context away, as iOS does to an app in the background. `backAfter` hands it back after that many ms, by the page's own clock. */
async function loseContext(page: Page, backAfter?: number) {
  await page.evaluate((ms) => {
    const canvas = document.querySelector('canvas')!;
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    ext.loseContext();
    if (ms != null) setTimeout(() => ext.restoreContext(), ms);
  }, backAfter ?? null);
}

test('a 3D context that is lost while playing and stays lost brings the card, and trying again keeps the moves', async ({ page, faults }) => {
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  await expect(curtain(page)).toHaveCount(0);
  await playMove(page, one.moves[0], 1);

  await loseContext(page);
  await expect(message(page)).toBeVisible();
  await message(page).getByRole('button', { name: 'Try again' }).tap();
  await expect(message(page)).toHaveCount(0);
  await expect(curtain(page)).toHaveCount(0);

  // The move made before the loss is still there, and the level plays on.
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length)).toBe(1);
  await expect(page.getByRole('heading', { name: one.title, exact: true })).toHaveCount(0);
  await playMove(page, one.moves[1], 2);

  dropPlanted(faults);
  expectClean(faults);
});

test('a 3D context that is lost for a moment and comes back shows no card', async ({ page, faults }) => {
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  await expect(curtain(page)).toHaveCount(0);

  // The page itself notes a card at any moment, however short: one that flashes up and away counts too.
  await page.evaluate(() => {
    const w = window as any;
    w.__sawCard = false;
    new MutationObserver(() => {
      if (document.querySelector('[role="alertdialog"]')) w.__sawCard = true;
    }).observe(document, { childList: true, subtree: true });
  });
  // Gone for a full second: far longer than a blink, well inside the game's patience of 2.5 seconds.
  await loseContext(page, 1000);
  // Longer than the game waits before it would show the card.
  await page.waitForTimeout(5000);
  await expect(message(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__sawCard), 'a card showed while the context was away').toBe(false);
  await playMove(page, one.moves[0], 1);

  dropPlanted(faults);
  expectClean(faults);
});

/**
 * The card comes up over the rules card too. A touch made before it was seen is not the card's: it does what the
 * player meant. Here the 3D context is lost and the page then stands still for longer than the game's patience, as
 * when an app comes back, so that the card is there by the time the page gets the touch.
 */
for (const spot of ['the left end', 'the middle', 'the right end'] as const) {
  test(`a touch on ${spot} of "Let's go!", made just before the card comes up over it, starts the level`, async ({ page, faults }) => {
    await page.goto(`?debug&quality=low#/level/${one.id}`);
    await waitForSession(page, one.id);
    await expect(curtain(page)).toHaveCount(0);
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.click({ trial: true });
    const box = (await go.boundingBox())!;
    const at = { x: box.x + { 'the left end': 12, 'the middle': box.width / 2, 'the right end': box.width - 12 }[spot], y: box.y + box.height / 3 };
    await page.evaluate(() => {
      const w = window as any;
      w.__cardCame = false;
      new MutationObserver(() => (w.__cardCame ||= !!document.getElementById('scene-message-title'))).observe(document, { childList: true, subtree: true });
    });
    const cdp = await page.context().newCDPSession(page);

    await loseContext(page);
    await page.evaluate(() => void setTimeout(() => { for (const end = performance.now() + 4000; performance.now() < end; ); }, 50));
    await new Promise((r) => setTimeout(r, 1000));
    const down = cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await new Promise((r) => setTimeout(r, 60));
    await Promise.all([down, cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })]);

    await expect(go, "the touch on \"Let's go!\" closed the rules card").toHaveCount(0);
    expect(new URL(page.url()).hash, 'still in the level').toBe(`#/level/${one.id}`);
    // The picture stays away, so the card is there now, and its own buttons work.
    await expect(message(page)).toBeVisible();
    expect(await page.evaluate(() => (window as any).__cardCame)).toBe(true);
    await message(page).getByRole('button', { name: 'Try again' }).tap();
    await expect(message(page)).toHaveCount(0);

    dropPlanted(faults);
    expectClean(faults);
  });
}

/**
 * The same for a finger that comes down in the card's first half second and lifts after it: the card does not begin to
 * take touches in the middle of one. On a phone held sideways "All levels" lies over the right end of "Let's go!".
 */
test('a touch on "Let\'s go!" that is under way when the card would begin to take touches still starts the level', async ({ page, faults }) => {
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(curtain(page)).toHaveCount(0);
  const go = page.getByRole('button', { name: "Let's go!" });
  await go.click({ trial: true });
  const box = (await go.boundingBox())!;
  const at = { x: box.x + box.width - 12, y: box.y + box.height / 3 };
  // How long the page has drawn with the card up, counted as the game counts it (shownFor.ts).
  await page.evaluate(() => {
    const w = window as any;
    w.__cardShown = 0;
    let last = 0;
    const frame = (now: number) => {
      if (document.getElementById('scene-message-title')) {
        if (last) w.__cardShown += Math.min(now - last, 100);
        last = now;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    window.addEventListener('pointerdown', () => (w.__downAt = w.__cardShown), true);
    window.addEventListener('pointerup', () => (w.__upAt = w.__cardShown), true);
  });
  const shownFor = (ms: number) => page.waitForFunction((until) => (window as any).__cardShown >= until, ms, { polling: 'raf' });
  const cdp = await page.context().newCDPSession(page);

  await loseContext(page);
  await shownFor(300);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
  await shownFor(600);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  await expect(go, "the touch on \"Let's go!\" closed the rules card").toHaveCount(0);
  expect(new URL(page.url()).hash, 'still in the level').toBe(`#/level/${one.id}`);
  const touch = await page.evaluate(() => ({ down: (window as any).__downAt, up: (window as any).__upAt }));
  expect(touch.down, 'the finger came down before the half second was over').toBeLessThan(500);
  expect(touch.up, 'and lifted after it').toBeGreaterThan(500);
  // The card takes touches once the finger is gone.
  await message(page).getByRole('button', { name: 'Try again' }).tap();
  await expect(message(page)).toHaveCount(0);

  dropPlanted(faults);
  expectClean(faults);
});

/**
 * The other end of the card's stay. It goes by itself when the 3D context is back, and the page is then busy building
 * the scene again. The rules card is in plain sight by then, so it takes touches from that moment, not a while later.
 */
test('when the card goes by itself, "Let\'s go!" takes a touch at once', async ({ page, faults }) => {
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(curtain(page)).toHaveCount(0);
  const go = page.getByRole('button', { name: "Let's go!" });
  // At the very moment the card leaves the page: can the rules card be touched?
  await page.evaluate(() => {
    let up = false;
    new MutationObserver(() => {
      const now = !!document.getElementById('scene-message-title');
      if (up && !now) (window as any).__rulesDead = !!document.querySelector('[role="dialog"]')!.closest('[inert]');
      up = now;
    }).observe(document, { childList: true, subtree: true });
  });
  await loseContext(page, 5000);
  await expect(message(page)).toBeVisible();
  await expect(message(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__rulesDead), 'the rules card was still out of reach as the card left').toBe(false);
  await go.tap();
  await expect(go).toHaveCount(0);

  dropPlanted(faults);
  expectClean(faults);
});
