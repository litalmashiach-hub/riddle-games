import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY, textFaults } from '../textFit';
import { GRAPHICS_SWITCH, TOP_BAR_SWITCH } from '../../apps/web/src/graphicsSwitch';
import { expect, SETTINGS_KEY, test, waitForSession } from './fixtures';

/**
 * The top bar's graphics switch, as a newcomer meets it. It once showed "SD" or "HD" alone: two letters that
 * meant nothing to a stranger (the first-ten-minutes play). Now it shows the word HD beside a small switch,
 * drawn like the About screen's, off in grey and on in gold, and it is the same "HD graphics" switch to
 * VoiceOver on both screens. A press still flips the picture between the low and the high setting, and the
 * choice is saved as before.
 *
 * At both sideways iPhone sizes of the config, at the standard and the largest text size: the switch says
 * what it is and whether it is on, and the top bar's controls keep apart, whole, on one line, with their
 * words whole.
 */

const one = LEVELS[0];

/** Level 1 in the low setting, past its rules card. */
async function openLevel(page: Page) {
  await page.goto(`?all&debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 60_000 });
  const go = page.getByRole('button', { name: "Let's go!" });
  await go.tap();
  await expect(go).toBeHidden();
}

/** What the switch shows: its word, and where the knob of its small switch stands in the track. */
async function shown(page: Page) {
  return page.getByRole('switch', { name: GRAPHICS_SWITCH.label }).evaluate((button) => {
    const track = button.querySelector<HTMLElement>('[data-graphics-track]')!;
    const knob = track.firstElementChild!.getBoundingClientRect();
    const t = track.getBoundingClientRect();
    return {
      words: (button as HTMLElement).innerText.trim(),
      knob: knob.left - t.left < t.right - knob.right ? 'left' : 'right',
      gold: /gradient/.test(getComputedStyle(track).backgroundImage),
    };
  });
}

const savedQuality = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').quality, SETTINGS_KEY);

test.describe('the graphics switch', () => {
  test.skip(() => test.info().project.name.startsWith('app-'), 'website build with ?debug');

  test('shows the word HD and whether it is on, is the About screen\'s switch, and keeps its setting', async ({ page }) => {
    await openLevel(page);
    const graphics = page.getByRole('switch', { name: GRAPHICS_SWITCH.label });

    // Off: the word HD, the knob at the left of a grey track. No bare "SD" anywhere on the bar.
    await expect(graphics).toBeVisible();
    await expect(graphics).not.toBeChecked();
    expect(await shown(page)).toEqual({ words: 'HD', knob: 'left', gold: false });
    await expect(page.getByText(/^SD$/)).toHaveCount(0);
    // What a sighted player reads is part of the spoken name (Voice Control finds it by what it shows).
    expect(GRAPHICS_SWITCH.label.startsWith(GRAPHICS_SWITCH.shown)).toBe(true);

    // One press turns HD on, and it is saved as before.
    await graphics.tap();
    await expect(graphics).toBeChecked();
    await expect.poll(() => shown(page)).toEqual({ words: 'HD', knob: 'right', gold: true });
    expect(await savedQuality(page)).toBe('high');

    // A second press turns it off again.
    await graphics.tap();
    await expect(graphics).not.toBeChecked();
    await expect.poll(() => shown(page)).toEqual({ words: 'HD', knob: 'left', gold: false });
    expect(await savedQuality(page)).toBe('low');

    // On again, then a fresh start on the About screen: its switch, by the same name, shows the same choice.
    await graphics.tap();
    await expect(graphics).toBeChecked();
    await page.goto('about:blank');
    await page.goto('#/about');
    await page.getByRole('tab', { name: 'Settings' }).tap();
    const about = page.getByRole('switch', { name: GRAPHICS_SWITCH.label });
    await expect(about).toBeChecked();
    await expect(page.getByText(GRAPHICS_SWITCH.hint)).toBeVisible();
    // Turned off there, it is off in the saved setting the top bar starts from.
    await about.tap();
    await expect(about).not.toBeChecked();
    expect(await savedQuality(page)).toBe('low');
  });

  for (const [name, body] of [['standard', SYSTEM_BODY.standard], ['largest', SYSTEM_BODY.ax5]] as const) {
    test(`the top bar keeps apart, whole and on one line at the ${name} text size`, async ({ page }) => {
      await setSystemBodySize(page, body);
      await openLevel(page);
      await page.waitForTimeout(800);
      const boxes = await page.evaluate(() => {
        const pick = (e: Element | null | undefined, name: string) => {
          const r = e!.getBoundingClientRect();
          return { name, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        return [
          pick(document.querySelector('button[aria-label="Back to levels"]'), 'Back to levels'),
          pick(document.querySelector('#root .tabular-nums')?.closest('[data-hud-panel]'), 'move counter'),
          pick(document.querySelector('[role="switch"][aria-label="HD graphics"]'), 'HD graphics'),
          pick(document.querySelector('button[aria-label="Sound"]'), 'Sound'),
          pick(document.querySelector('button[aria-label="Rules"]'), 'Rules'),
        ];
      });
      const size = page.viewportSize()!;
      const switchBox = boxes[2];
      expect(Math.round(switchBox.right - switchBox.left), 'the switch keeps its width').toBe(TOP_BAR_SWITCH.width);
      const faults: string[] = [];
      for (const b of boxes) if (b.left < 0 || b.top < 0 || b.right > size.width || b.bottom > size.height) faults.push(`${b.name} is partly off the screen`);
      // Left to right, in this order, each at least 6 points from the next: nothing crowds the switch, Sound or the counter.
      for (let i = 1; i < boxes.length; i++) {
        const gap = boxes[i].left - boxes[i - 1].right;
        if (gap < 6) faults.push(`${boxes[i - 1].name} and ${boxes[i].name} are ${gap.toFixed(1)} points apart`);
      }
      // One line: the round buttons and the switch share their top.
      for (const b of [boxes[0], boxes[3], boxes[4]]) if (Math.abs(b.top - switchBox.top) > 0.5) faults.push(`${b.name} stands off the switch's line`);
      expect(faults, `${size.width} by ${size.height}`).toEqual([]);

      // Every word on the screen shows whole, the bar's among them.
      expect(await textFaults(page)).toEqual([]);
    });
  }
});
