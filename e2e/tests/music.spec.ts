import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, SETTINGS_KEY, test, waitForSession } from './fixtures';

/**
 * The background music (packages/fx/src/music.ts), in the built game at a sideways iPhone's size.
 *
 * Nobody listens. The page counts every tone and noise the browser is asked to start, and the test reads the
 * music player that `?debug` hands to the page (`window.__music`): whether it plays, whether its timer runs, and
 * how many notes it has made. "Silent" below means both: the player says it doesn't play, and in a few seconds
 * not one note more is made and no timer turn is taken.
 *
 * The fixture's checks hold here too: no request leaves the game's own address, and no page error.
 */

interface MusicView {
  playing: boolean;
  ticking: boolean;
  scene: string;
  piece: string | null;
  notes: number;
  ticks: number;
  starts: number;
  state: string | null;
}
declare global {
  interface Window {
    __music?: {
      playing: boolean;
      ticking: boolean;
      ticks: number;
      currentScene: string;
      musicEngine: { notesMade: number; piece: { id: string } | null; ctx: BaseAudioContext } | null;
    };
    __starts: number;
    __setHidden(hidden: boolean): void;
  }
}

/** Runs in the page before the game: counts sound starts, and lets the test hide and show the page. */
function listen() {
  window.__starts = 0;
  for (const proto of [AudioScheduledSourceNode.prototype, OscillatorNode.prototype, AudioBufferSourceNode.prototype]) {
    if (!Object.prototype.hasOwnProperty.call(proto, 'start')) continue;
    const start = proto.start as (this: AudioScheduledSourceNode, ...a: number[]) => void;
    proto.start = function (this: AudioScheduledSourceNode, ...a: number[]) {
      window.__starts++;
      return start.apply(this, a);
    };
  }
  let hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  window.__setHidden = (h: boolean) => {
    hidden = h;
    document.dispatchEvent(new Event('visibilitychange'));
  };
}

const view = (page: Page) =>
  page.evaluate((): MusicView => {
    const m = window.__music!;
    const e = m.musicEngine;
    return { playing: m.playing, ticking: m.ticking, scene: m.currentScene, piece: e?.piece?.id ?? null, notes: e?.notesMade ?? 0, ticks: m.ticks, starts: window.__starts, state: e ? e.ctx.state : null };
  });

/** Taps a spot of the map that is no button: the page's background, under the header. */
async function tapNothing(page: Page) {
  const spot = await page.evaluate(() => {
    for (let y = 60; y < innerHeight - 10; y += 8) {
      for (let x = 10; x < innerWidth - 10; x += 8) {
        const el = document.elementFromPoint(x, y);
        if (el && !el.closest('button, a, [role="button"], [role="switch"], [role="tab"]')) return { x, y };
      }
    }
    return null;
  });
  expect(spot, 'a spot of the map with no button').not.toBeNull();
  await page.touchscreen.tap(spot!.x, spot!.y);
}

const worldOf = (page: Page) => page.evaluate(() => window.__riddle!.getState().level.world as string);

async function expectPlaying(page: Page, scene = 'map') {
  await expect.poll(async () => (await view(page)).playing, { message: 'the music plays' }).toBe(true);
  const before = await view(page);
  // Notes are made a bar at a time, and the slowest piece's bar is 4.4 seconds.
  await page.waitForTimeout(5000);
  const after = await view(page);
  expect(after.notes, 'it goes on making notes').toBeGreaterThan(before.notes);
  expect(after.piece).toBe(scene);
  expect(after.state).toBe('running');
}

async function expectSilent(page: Page, what: string) {
  await expect.poll(async () => (await view(page)).playing, { message: `${what}: the music stops` }).toBe(false);
  const before = await view(page);
  expect(before.ticking, `${what}: no timer runs`).toBe(false);
  await page.waitForTimeout(3000);
  const after = await view(page);
  expect(after.notes, `${what}: no note is made`).toBe(before.notes);
  expect(after.ticks, `${what}: no timer turn is taken`).toBe(before.ticks);
  expect(after.starts, `${what}: no sound at all is started`).toBe(before.starts);
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(!/^iphone(-small)?-landscape$/.test(testInfo.project.name), 'the website build, at the sideways iPhone sizes');
  await page.addInitScript(listen);
});

test('the music starts only after the first tap, on the map piece, and goes on to a level\'s world', async ({ page }) => {
  await page.goto('?debug');
  await expect(page.getByRole('button', { name: /^Level 1:/ })).toBeVisible();
  await page.waitForTimeout(3000);
  const untouched = await view(page);
  expect(untouched, 'before any touch: no context, no timer, no note').toMatchObject({ playing: false, ticking: false, notes: 0, starts: 0, state: null });

  await tapNothing(page);
  await expectPlaying(page, 'map');

  // A level opened from the map: its world's piece fades in, and back on the map the map's piece.
  const first = LEVELS[0];
  await page.getByRole('button', { name: new RegExp(`^Level ${first.number}:`) }).tap();
  await waitForSession(page, first.id);
  await expectPlaying(page, await worldOf(page));
  await page.goBack();
  await expectPlaying(page, 'map');

  // A level of another world, opened by its address: a fresh page, so the music waits for a touch again.
  const other = LEVELS[LEVELS.length - 1];
  await page.goto(`?debug&all&quality=low#/level/${other.id}`);
  await waitForSession(page, other.id);
  const otherWorld = await worldOf(page);
  expect(otherWorld, 'the last level is of another world than the first').not.toBe('meadow');
  await page.waitForTimeout(1500);
  expect((await view(page)).notes, 'no music before the first touch').toBe(0);
  // A key that isn't a real act of the player's (Shift alone) starts nothing; the tap on the rules card does.
  await page.keyboard.press('Shift');
  await page.waitForTimeout(1500);
  expect((await view(page)).notes, 'no music after Shift alone').toBe(0);
  await passRulesCard(page, other.title);
  await expectPlaying(page, otherWorld);
});

test('Sound off silences the music too; on again, it comes back', async ({ page }) => {
  await page.goto('?debug');
  await tapNothing(page);
  await expectPlaying(page);
  await page.getByRole('button', { name: 'Sound', pressed: true }).tap();
  await expectSilent(page, 'Sound off');
  await page.getByRole('button', { name: 'Sound', pressed: false }).tap();
  await expectPlaying(page);
});

test('Music off in About & settings silences it, and is remembered after a reload', async ({ page }) => {
  await page.goto('?debug');
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await expectPlaying(page);
  const music = page.getByRole('switch', { name: 'Music' });
  await expect(music).toHaveAttribute('aria-checked', 'true');
  await music.tap();
  await expect(music).toHaveAttribute('aria-checked', 'false');
  await expectSilent(page, 'Music off');
  // The effects still sound: the switches' own click.
  const starts = (await view(page)).starts;
  await page.getByRole('switch', { name: 'HD graphics' }).tap();
  await expect.poll(async () => (await view(page)).starts, { message: 'a tap still clicks with Music off' }).toBeGreaterThan(starts);
  await page.getByRole('switch', { name: 'HD graphics' }).tap();
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), SETTINGS_KEY)).toMatchObject({ sound: true, music: false });

  // A fresh start: still off, also after a touch.
  await page.goto('about:blank');
  await page.goto('?debug#/about');
  await expect(music).toHaveAttribute('aria-checked', 'false');
  await tapNothing(page);
  await expectSilent(page, 'Music off after a reload');

  await music.tap();
  await expect(music).toHaveAttribute('aria-checked', 'true');
  await expectPlaying(page);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), SETTINGS_KEY)).toMatchObject({ music: true });
});

test('a hidden page stops the music and its timer; shown again, it comes back', async ({ page }) => {
  await page.goto('?debug');
  await tapNothing(page);
  await expectPlaying(page);
  await page.evaluate(() => window.__setHidden(true));
  await expectSilent(page, 'hidden');
  await page.evaluate(() => window.__setHidden(false));
  await expectPlaying(page);
});
