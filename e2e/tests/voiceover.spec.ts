import type { CDPSession, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { closeHint, expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Every control has a spoken name: what VoiceOver says for it on an iPhone. On each screen, every control the
 * player can see is looked up in Chromium's accessibility tree, the same names and roles that WebKit hands to
 * VoiceOver, and a control with no name fails the test. See docs/voiceover.md.
 *
 * This file runs against both builds: the `iphone-*` projects open the website build, the `app-iphone-*`
 * projects the app build. The app build has no `?debug` hook and keeps later levels locked, so the win and
 * lose cards are reached in the website build only; they are the same code in both.
 */

const CONTROLS = 'button, a[href], input, select, textarea, canvas, [role=button], [role=tab], [role=switch], [role=link], [role=checkbox], [role=dialog], [role=alertdialog], [tabindex]';

interface Control { tag: string; role: string; name: string; props: Record<string, unknown> }

const appBuild = () => test.info().project.name.startsWith('app-');

/** The controls in view on the screen now, as the accessibility tree has them. Ones hidden from it are left out. */
async function controlsInView(page: Page, cdp: CDPSession): Promise<Control[]> {
  const count = await page.evaluate((sel) => {
    document.querySelectorAll('[data-vo-probe]').forEach((e) => e.removeAttribute('data-vo-probe'));
    let i = 0;
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      el.setAttribute('data-vo-probe', String(i++));
    }
    return i;
  }, CONTROLS);
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const out: Control[] = [];
  for (let i = 0; i < count; i++) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-vo-probe="${i}"]` });
    if (!nodeId) continue;
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    const ax = nodes[0] as any;
    if (!ax || ax.ignored) continue;
    const tag = await page.evaluate((i) => document.querySelector(`[data-vo-probe="${i}"]`)!.outerHTML.slice(0, 120), i);
    const props = Object.fromEntries((ax.properties ?? []).map((p: any) => [p.name, p.value?.value]));
    out.push({ tag, role: String(ax.role?.value ?? ''), name: String(ax.name?.value ?? '').trim(), props });
  }
  return out;
}

/** Fails, naming each one, if a control on the screen has no spoken name. Returns the controls for further checks. */
async function expectAllNamed(page: Page, cdp: CDPSession, screen: string) {
  await page.waitForTimeout(400);
  const controls = await controlsInView(page, cdp);
  expect(controls.length, `${screen}: some controls are found`).toBeGreaterThan(0);
  const unnamed = controls.filter((c) => !c.name).map((c) => `${c.role}: ${c.tag}`);
  expect(unnamed, `${screen}: every control has a spoken name`).toEqual([]);
  return controls;
}

test.beforeEach(async ({ page }) => {
  await seedProgress(page, { [LEVELS[0].id]: 2 });
});

async function cdpFor(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('Accessibility.enable');
  return cdp;
}

test('the level map, and the About and settings screen', async ({ page }) => {
  const cdp = await cdpFor(page);
  await page.goto(appBuild() ? '' : '?quality=low');
  await expect(page.locator('h1')).toBeVisible();
  const map = await expectAllNamed(page, cdp, 'level map');
  // A card says what its badge shows; the sound button is a toggle that says its state.
  const one = LEVELS[0];
  expect(map.map((c) => c.name)).toContain(`Level ${one.number}: ${one.title}, 2 of 3 stars`);
  expect(map.map((c) => c.name)).toContain(`Level ${LEVELS[1].number}: ${LEVELS[1].title}, not solved yet`);
  expect(map.map((c) => c.name)).toContain(`Level ${LEVELS[2].number}: ${LEVELS[2].title}, locked`);
  await expect(page.getByRole('button', { name: 'Sound', pressed: true })).toBeVisible();
  await expect(page.getByRole('img', { name: `2 of ${LEVELS.length * 3} stars` })).toBeVisible();

  await page.getByRole('button', { name: 'About and settings' }).tap();
  const tabs = page.getByRole('tab');
  await expect(tabs.first()).toBeVisible();
  for (const tab of await tabs.allInnerTexts()) {
    await page.getByRole('tab', { name: tab.trim() }).tap();
    await expectAllNamed(page, cdp, `About: ${tab.trim()}`);
  }
  await page.getByRole('tab', { name: 'Settings' }).tap();
  await page.getByRole('button', { name: 'Reset progress' }).tap();
  await expectAllNamed(page, cdp, 'About: the reset question');
});

test('a level: its rules card, the play screen and the scene', async ({ page }) => {
  const cdp = await cdpFor(page);
  const one = LEVELS[0];
  await page.goto(`${appBuild() ? '' : '?debug&quality=low'}#/level/${one.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level ${one.number}, ${one.title}` })).toBeVisible();
  await expectAllNamed(page, cdp, 'rules card');
  await passRulesCard(page, one.title);
  const play = await expectAllNamed(page, cdp, 'play screen');
  const names = play.map((c) => c.name);
  for (const want of ['Back to levels', 'Sound', 'Rules', 'Undo', 'Redo', 'Restart', 'Hint']) expect(names, `the play screen has "${want}"`).toContain(want);
  expect(names, 'the graphics switch has the About screen\'s name').toContain('HD graphics');
  expect(names, 'the scene is named after the level').toContain(`Level ${one.number}: ${one.title}, the riddle's scene`);
  // A name alone is not enough for what is no button: without its role VoiceOver skips the scene and the counter.
  await expect(page.locator('canvas'), 'the scene is a picture to VoiceOver').toHaveRole('img');
  await expect(page.getByRole('img', { name: `Level ${one.number}: ${one.title}, the riddle's scene` })).toBeVisible();
  const counter = page.getByRole('img', { name: /^\d+ \S.*, best \d+$/ });
  await expect(counter, 'the move counter is spoken: "0 crossings, best 7"').toHaveCount(1);
  await expect(counter).toBeVisible();
  await expect(counter).toHaveAccessibleName(/^0 /);
  // What it says is what it shows.
  const shown = (await counter.innerText()).replace(/\s+/g, ' ').toLowerCase();
  expect(shown, 'the counter shows its count and its best').toMatch(/^0 .*best \d+$/);
  expect((await counter.getAttribute('aria-label'))!.endsWith(`best ${shown.match(/best (\d+)$/)![1]}`)).toBe(true);
  if (!appBuild()) {
    await playMove(page, one.moves[0], 1);
    await expect(counter, 'the spoken count follows the moves').toHaveAccessibleName(/^1 /);
    await page.evaluate(() => window.__riddle!.getState().undo());
    await expect(counter).toHaveAccessibleName(/^0 /);
  }

  // A hint is spoken as well as shown: it appears inside a live region that was in the page, empty, before it.
  const spoken = page.getByTestId('hint-spoken');
  await expect(spoken, 'the live region is there before any hint').toHaveCount(1);
  await expect(spoken).toBeEmpty();
  await expect(spoken, 'the hint is announced: its wrapper is a live region').toHaveRole('status');
  await expect(spoken).toHaveAttribute('aria-live', 'polite');
  expect(await spoken.evaluate((el) => !el.closest('[aria-hidden="true"], [inert]')), 'the live region is not hidden from VoiceOver').toBe(true);
  await page.getByRole('button', { name: 'Hint' }).first().tap();
  await expect(spoken).not.toBeEmpty();
  // The words on the screen are the words spoken, once.
  const hint = (await spoken.innerText()).trim();
  expect(hint.length, 'the hint has words').toBeGreaterThan(5);
  await expect(spoken.getByText(hint, { exact: true })).toHaveCount(1);
  // And they are the name of one button of the moves list, the one that makes the hint's move, so a VoiceOver player
  // who hears the hint finds its button by ear (apps/web/src/hintIsButton.test.ts holds every level to it).
  const words = hint.replace(/^\W*/, '');
  await expect(page.getByTestId('moves-list').getByRole('button', { name: words, exact: true })).toHaveCount(1);
});

/**
 * Every piece of text VoiceOver stops on, in reading order: the accessibility tree's text leaves, as WebKit hands
 * them over one by one. Hidden ones (aria-hidden, unseen) are not in the tree.
 */
async function spokenPieces(cdp: CDPSession): Promise<string[]> {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  return (nodes as any[])
    .filter((n) => !n.ignored && n.role?.value === 'StaticText')
    .map((n) => String(n.name?.value ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/**
 * Lines of words that the page holds as several pieces of text side by side ("Level ", "1", " · ", "Meadow River"):
 * VoiceOver stops on each piece and reads the line in fragments. Apple's accessibility audit found them in the
 * iPhone simulator. Words drawn inside the 3D scene and words hidden from VoiceOver are left out.
 */
function splitLines(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.getElementById('root')!.querySelectorAll('*')) {
      // A picture with a spoken name (`role="img"`: the star total, the move counter) is one stop, whatever it holds.
      if (el.closest('[aria-hidden="true"], [role="img"]') || el.closest(':has(> canvas)')) continue;
      const c = getComputedStyle(el);
      if (c.display === 'none' || c.visibility === 'hidden') continue;
      let run = 0;
      let most = 0;
      for (const n of el.childNodes) {
        if (n.nodeType === Node.TEXT_NODE && n.textContent!.trim()) most = Math.max(most, ++run);
        else if (n.nodeType !== Node.TEXT_NODE) run = 0;
      }
      if (most > 1) out.push(`${[...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => `"${n.textContent}"`).join(' + ')}`);
    }
    return out;
  });
}

/** `whole` is read as one piece, in whatever letter case the screen draws it. */
function expectOnePiece(pieces: string[], whole: string, where: string) {
  expect(pieces.map((p) => p.toLowerCase()), `${where}: "${whole}" is one piece of text`).toContain(whole.toLowerCase());
}

test('a heading or a line of words is read whole, not in pieces', async ({ page }) => {
  const cdp = await cdpFor(page);
  const one = LEVELS[0];

  // The level map: its strapline and each world's label.
  await page.goto(appBuild() ? '' : '?quality=low');
  await expect(page.locator('h1')).toBeVisible();
  await page.waitForTimeout(400);
  expect(await splitLines(page), 'level map: lines in pieces').toEqual([]);
  let pieces = await spokenPieces(cdp);
  expectOnePiece(pieces, `${LEVELS.length} legendary puzzles`, 'level map');
  expectOnePiece(pieces, 'World 1', 'level map');
  expectOnePiece(pieces, 'World 2', 'level map');

  // About and settings: every page, and the version line under the tabs.
  await page.getByRole('button', { name: 'About and settings' }).tap();
  const tabs = page.getByRole('tab');
  await expect(tabs.first()).toBeVisible();
  for (const tab of await tabs.allInnerTexts()) {
    await page.getByRole('tab', { name: tab.trim() }).tap();
    await page.waitForTimeout(300);
    expect(await splitLines(page), `About, ${tab.trim()}: lines in pieces`).toEqual([]);
  }
  await page.getByRole('tab', { name: 'Settings' }).tap();
  pieces = await spokenPieces(cdp);
  const version = (await page.getByTestId('version').first().innerText()).trim();
  expect(version).toMatch(/ · Version \d/);
  expectOnePiece(pieces, version, 'About');
  expectOnePiece(pieces, '2 stars on 1 riddle, saved on this device.', 'About, Settings');
  await page.getByRole('button', { name: 'Reset progress' }).tap();
  await page.waitForTimeout(300);
  expect(await splitLines(page), 'About, the reset question: lines in pieces').toEqual([]);

  // A level: the rules card's line over its title, then the play screen.
  await page.goto(`${appBuild() ? '' : '?debug&quality=low'}#/level/${one.id}`);
  const rules = page.getByRole('dialog', { name: `Rules: level ${one.number}, ${one.title}` });
  await expect(rules).toBeVisible();
  await page.waitForTimeout(400);
  expect(await splitLines(page), 'rules card: lines in pieces').toEqual([]);
  const over = (await rules.locator('h2').locator('xpath=preceding-sibling::div[1]').innerText()).replace(/\s+/g, ' ').trim();
  expect(over.toLowerCase()).toMatch(new RegExp(`^level ${one.number} · \\S`));
  expectOnePiece(await spokenPieces(cdp), over, 'rules card');
  await passRulesCard(page, one.title);
  await page.waitForTimeout(400);
  expect(await splitLines(page), 'play screen: lines in pieces').toEqual([]);
});

// The sleeping toad's "z Z z" (levels 17 and 26) drift over the scene as decoration. VoiceOver read them one by
// one: "z", "Z", "z". They are hidden from it now, and the moves list still says where the toad sleeps.
for (const number of [17, 26]) {
  test(`level ${number}: the sleeping toad's "z Z z" are not read out, and the moves list still names the toad`, async ({ page }) => {
    test.skip(appBuild(), 'website build: the app build keeps this level locked');
    const cdp = await cdpFor(page);
    const level = LEVELS.find((l) => l.number === number)!;
    await page.goto(`?all&quality=low#/level/${level.id}`);
    await passRulesCard(page, level.title);
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
    const snore = page.getByTestId('toad-snore');
    await expect(snore, 'the letters are drawn').toBeAttached({ timeout: 30_000 });
    expect((await snore.innerText()).replace(/\s+/g, ''), 'the letters are still on the screen').toBe('zZz');
    await expect(snore).toHaveAttribute('aria-hidden', 'true');
    const pieces = await spokenPieces(cdp);
    expect(pieces.filter((p) => /^z$/i.test(p)), 'no "z" among the pieces of text VoiceOver stops on').toEqual([]);
    expect(pieces.some((p) => p.includes('the sleeping toad')), 'the map in words names the sleeping toad').toBe(true);
  });
}

/** What has the focus now: a control's spoken name, or the page itself. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return 'the page';
    return el.getAttribute('aria-label') ?? (el as HTMLElement).innerText.trim();
  });
/** True if the focused element is drawn with a focus ring. */
const ringShown = (page: Page) => page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle !== 'none');
const scrolled = (page: Page) =>
  page.evaluate(() => [window.scrollX, window.scrollY, ...[...document.querySelectorAll('*')].filter((e) => e.scrollTop || e.scrollLeft).map((e) => e.scrollTop + e.scrollLeft)].some((n) => n !== 0));

test('when the rules card closes, the focus goes to a button, with no ring or scroll for a player who taps', async ({ page }) => {
  const one = LEVELS[0];
  const rules = page.getByRole('dialog', { name: `Rules: level ${one.number}, ${one.title}` });
  await page.goto(`${appBuild() ? '' : '?debug&quality=low'}#/level/${one.id}`);
  await expect(rules).toBeFocused();

  // Opened by the level itself: nothing opened it, so the Rules button, which brings it back, gets the focus.
  await passRulesCard(page, one.title);
  expect(await focused(page)).toBe('Rules');
  expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
  expect(await scrolled(page), 'nothing scrolled').toBe(false);

  // Opened by a button: back to that button. A tap elsewhere first, so that the focus has to be given back, not kept.
  await page.getByRole('switch', { name: 'HD graphics' }).tap();
  await page.getByRole('switch', { name: 'HD graphics' }).tap();
  await page.getByRole('button', { name: 'Rules' }).tap();
  await expect(rules).toBeFocused();
  await rules.getByRole('button', { name: "Let's go!" }).tap();
  await expect(rules).toBeHidden();
  expect(await focused(page)).toBe('Rules');
  expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
  expect(await scrolled(page), 'nothing scrolled').toBe(false);

  // By keys: Enter on the Rules button opens the card, Enter on its own button closes it, and the focus is back
  // on Rules, this time with its ring, so that a keyboard player sees where they are.
  await page.keyboard.press('Enter');
  await expect(rules).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await focused(page)).toBe("Let's go!");
  await page.keyboard.press('Enter');
  await expect(rules).toBeHidden();
  expect(await focused(page)).toBe('Rules');
  expect(await ringShown(page), 'a keyboard player sees the ring').toBe(true);

  // Escape closes the card too.
  await page.keyboard.press('Enter');
  await expect(rules).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(rules).toBeHidden();
  expect(await focused(page)).toBe('Rules');
});

/** Counts the focus's moves from now on: VoiceOver follows a focus that moves, and hears nothing from one that stays. */
const countFocusMoves = (page: Page) =>
  page.evaluate(() => {
    (window as any).__focusMoves = 0;
    if (!(window as any).__countingFocus) document.addEventListener('focusin', () => ((window as any).__focusMoves += 1), true);
    (window as any).__countingFocus = true;
  });

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`after Skip on level 1's guide, VoiceOver goes on from Rules, just before the moves (Reduce Motion ${motion === 'reduce' ? 'on' : 'off'})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    const one = LEVELS[0];
    await page.goto(`${appBuild() ? '' : '?quality=low'}#/level/${one.id}`);
    await passRulesCard(page, one.title);
    const skip = page.getByRole('button', { name: 'Skip the guide' });
    await expect(skip).toBeVisible();

    // A tap on Skip: the guide goes, and the focus is on Rules, moved there, with no ring and no scroll.
    await countFocusMoves(page);
    await skip.tap();
    await expect(page.getByTestId('first-play-guide')).toBeHidden();
    expect(await focused(page), 'after Skip').toBe('Rules');
    expect(await page.evaluate(() => (window as any).__focusMoves), 'the focus moved, so VoiceOver moves with it').toBeGreaterThan(0);
    expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
    expect(await scrolled(page), 'nothing scrolled').toBe(false);
    // The moves list stays out of sight for a player who taps.
    await expect(page.getByTestId('moves-list')).toHaveClass(/sr-only/);
    expect(await page.evaluate(() => document.querySelector('[data-testid="moves-list"]')!.matches(':focus-within')), 'the moves list is not opened').toBe(false);
  });
}

test('after Skip on level 1\'s guide by keys, the focus is on Rules with its ring, and the next is a move', async ({ page }) => {
  const one = LEVELS[0];
  await page.goto(`${appBuild() ? '' : '?quality=low'}#/level/${one.id}`);
  await passRulesCard(page, one.title);
  const skip = page.getByRole('button', { name: 'Skip the guide' });
  await expect(skip).toBeVisible();
  await skip.focus();
  await countFocusMoves(page);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('first-play-guide')).toBeHidden();
  expect(await focused(page), 'after Skip').toBe('Rules');
  expect(await page.evaluate(() => (window as any).__focusMoves), 'the focus moved').toBeGreaterThan(0);
  expect(await ringShown(page), 'a keyboard player sees the ring').toBe(true);
  // The next stop after Rules is the first move, as VoiceOver's next swipe is.
  await page.keyboard.press('Tab');
  const next = await page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'));
  expect(next, 'the next stop after Rules is in the moves list').toBe(true);
});

test('the card for a scene that can\'t be shown takes the focus, and all under it is out of reach', async ({ page, faults }) => {
  const cdp = await cdpFor(page);
  const one = LEVELS[0];
  // The device gives no 3D context until the test allows it (as in scene-loading.spec.ts).
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: any[]) {
      if (/webgl/.test(type) && !(window as any).__allow3d) return null;
      return (getContext as any).call(this, type, ...rest);
    } as any;
  });
  await page.goto(`${appBuild() ? '' : '?debug&quality=low'}#/level/${one.id}`);
  const card = page.getByRole('alertdialog', { name: "This level can't be shown" });
  const rules = page.locator('[role="dialog"]');
  await expect(card).toBeVisible();

  // The rules card is still in the page, under the card. The focus is in the card on top, not under it.
  await expect(rules).toHaveCount(1);
  await expect(card).toBeFocused();
  expect(await ringShown(page), 'no focus ring on the card').toBe(false);
  await expect(card).toHaveAttribute('aria-modal', 'true');
  // The accessibility tree has the card's two buttons and nothing of what lies under it.
  const controls = await expectAllNamed(page, cdp, "the level can't be shown");
  expect(controls.map((c) => c.name).sort()).toEqual(['All levels', "This level can't be shown", 'Try again']);
  // Nor does the keyboard get under it.
  const stops = new Set<string>();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement;
      return el && el !== document.body && !el.closest('[role="alertdialog"]') ? el.outerHTML.slice(0, 80) : null;
    });
    if (at) stops.add(at);
  }
  expect([...stops], 'Tab stops outside the card').toEqual([]);

  // Once the scene can be drawn, "Try again" takes the card away, and the focus is back in the rules card.
  await page.evaluate(() => ((window as any).__allow3d = true));
  await card.getByRole('button', { name: 'Try again' }).tap();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: `Rules: level ${one.number}, ${one.title}` })).toBeFocused();
  expect(await page.locator('[inert]').count(), 'nothing is left out of reach').toBe(0);
  await passRulesCard(page, one.title);
  expect(await focused(page)).toBe('Rules');

  // The planted fault's own console lines are not the game's.
  const PLANTED = /WebGL|context|reading 'alpha'|3D scene could not be drawn/i;
  faults.consoleErrors = faults.consoleErrors.filter((t) => !PLANTED.test(t));
  faults.pageErrors = faults.pageErrors.filter((t) => !PLANTED.test(t));
});

test('the lose and win cards', async ({ page }) => {
  test.skip(appBuild(), 'the app build has no debug hook; the cards are the same code in both builds');
  const cdp = await cdpFor(page);
  const one = LEVELS[0];
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  const losing = await page.evaluate(() => {
    const s = window.__riddle!.getState();
    const r = s.level.rules;
    const st = s.history[s.history.length - 1];
    return r.legalMoves(st).find((m: unknown) => r.status(r.apply(st, m)).kind === 'lost');
  });
  expect(losing, 'level 1 has a move that loses').toBeTruthy();
  await playMove(page, losing, 1);
  await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
  await expectAllNamed(page, cdp, 'lose card');

  // Undo closes the card, and the focus goes to a button of the play screen: Undo where it can still be used,
  // else Rules. Here the losing move was the only one, so Undo is switched off.
  await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeFocused();
  await page.getByRole('dialog', { name: 'Oh no!' }).getByRole('button', { name: 'Undo' }).tap();
  await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeHidden();
  expect(await focused(page)).toBe('Rules');
  expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
  // After a move that is safe and one that loses, Undo is there to go back further: the focus goes to it.
  await playMove(page, one.moves[0], 1);
  const losingNext = await page.evaluate(() => {
    const s = window.__riddle!.getState();
    const r = s.level.rules;
    const st = s.history[s.history.length - 1];
    return r.legalMoves(st).find((m: unknown) => r.status(r.apply(st, m)).kind === 'lost');
  });
  if (losingNext) {
    await playMove(page, losingNext, 2);
    await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeFocused({ timeout: 30_000 });
    await page.getByRole('dialog', { name: 'Oh no!' }).getByRole('button', { name: 'Undo' }).tap();
    await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeHidden();
    expect(await focused(page)).toBe('Undo');
    expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
  }
  await page.evaluate(() => window.__riddle!.getState().restart());

  // Lose once more, for the card's Restart.
  await playMove(page, losing, 1);
  await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Restart' }).last().tap();
  await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeHidden();
  expect(await focused(page)).toBe('Rules');
  for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  const win = await expectAllNamed(page, cdp, 'win card');
  expect(win.map((c) => c.name)).toEqual(expect.arrayContaining(['Next level', 'Play again', 'All levels']));
  await expect(page.getByRole('img', { name: '3 of 3 stars' })).toBeVisible();

  // "Play again" closes the win card: the control that opened it is gone, so the focus goes to Rules.
  await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeFocused();
  await page.getByRole('button', { name: 'Play again' }).tap();
  await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeHidden();
  expect(await focused(page)).toBe('Rules');
  expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
  expect(await scrolled(page), 'nothing scrolled').toBe(false);
});

/** How far the sideways map's row of cards is scrolled, or the tall map down. */
const mapScroll = (page: Page) =>
  page.evaluate(() => {
    const row = document.querySelector('.no-scrollbar.overflow-x-auto');
    const tall = document.querySelector('.overflow-y-auto.overflow-x-hidden');
    return row ? row.scrollLeft : (tall?.scrollTop ?? 0);
  });

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`after the hint's Close and after Back to levels, VoiceOver goes on from Hint and from the level left (Reduce Motion ${motion === 'reduce' ? 'on' : 'off'})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    const [one, two] = LEVELS;
    await page.goto(appBuild() ? '' : '?quality=low');
    const twoCard = page.getByRole('button', { name: new RegExp(`^Level ${two.number}: `) });
    await expect(twoCard).toBeVisible();
    // The map opens on level 2, the level the player is up to; that is where it stays scrolled throughout.
    await page.waitForTimeout(600);
    const scrollAtStart = await mapScroll(page);

    // The hint's Close: the toast goes, and the focus is on Hint, with no ring after a tap. Twice, as the second
    // time the focus is on Hint already and has to be given again for VoiceOver to move.
    await twoCard.tap();
    await passRulesCard(page, two.title);
    await page.evaluate(() => document.addEventListener('focusin', () => ((window as any).__focusMoves = ((window as any).__focusMoves ?? 0) + 1), true));
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'Hint', exact: true }).tap();
      await expect(page.getByTestId('hint-toast')).toBeVisible();
      await page.evaluate(() => ((window as any).__focusMoves = 0));
      await closeHint(page);
      expect(await focused(page), `after Close (${i + 1})`).toBe('Hint');
      expect(await page.evaluate(() => (window as any).__focusMoves), 'the focus moved, so VoiceOver moves with it').toBeGreaterThan(0);
      expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
    }

    // Back to levels: the focus is on level 2's card, and the map is scrolled as it always opens.
    await page.getByRole('button', { name: 'Back to levels' }).tap();
    await expect(twoCard).toBeVisible();
    await expect(twoCard).toBeFocused();
    expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
    await page.waitForTimeout(600);
    expect(await mapScroll(page), 'the map is not scrolled by the focus').toBe(scrollAtStart);

    // A level that is not the one the map opens on: its own card gets the focus, and the map doesn't move to it.
    const oneCard = page.getByRole('button', { name: new RegExp(`^Level ${one.number}: `) });
    await oneCard.tap();
    await passRulesCard(page, one.title);
    const skip = page.getByRole('button', { name: 'Skip the guide' });
    if (await skip.isVisible()) await skip.tap();
    await page.getByRole('button', { name: 'Back to levels' }).tap();
    await expect(oneCard).toBeFocused();
    expect(await ringShown(page), 'no focus ring after a tap').toBe(false);
    await page.waitForTimeout(600);
    expect(await mapScroll(page), 'the map is not scrolled by the focus').toBe(scrollAtStart);

    // About and settings, and back: the focus is on its button.
    await page.getByRole('button', { name: 'About and settings' }).tap();
    await page.getByRole('button', { name: 'Levels, back to the map' }).tap();
    await expect(page.getByRole('button', { name: 'About and settings' })).toBeFocused();

    // By keys: Back to levels with Enter, and the card that gets the focus shows its ring.
    await twoCard.tap();
    await passRulesCard(page, two.title);
    await page.getByRole('button', { name: 'Back to levels' }).focus();
    await page.keyboard.press('Enter');
    await expect(twoCard).toBeFocused();
    expect(await ringShown(page), 'a keyboard player sees the ring').toBe(true);
  });
}
