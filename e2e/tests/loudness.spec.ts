import { LEVELS } from '../levels';
import { ear } from '../soundMeter';
import { expect, musicOff, passRulesCard, playMove, test, waitForSession } from './fixtures';

/**
 * How loud the game plays at the speakers (packages/fx/src/loudness.ts lifts all of it by 10 dB and holds back what
 * would clip). The meter listens at the engine's real output, behind both, so these fail if a real browser does
 * something else with them than the unit tests suppose.
 */
test.beforeEach(({}, testInfo) => {
  // Nothing here depends on the size of the screen.
  test.skip(testInfo.project.name !== 'iphone-landscape', 'played at one size');
});

const dB = (x: number) => 20 * Math.log10(x);

test("the map's music reaches the speakers ten decibels above its written level", async ({ page }, testInfo) => {
  await page.addInitScript(ear);
  await page.goto('?debug&all&quality=low#/');
  await expect(page.getByRole('button', { name: /^Level 1:/ })).toBeVisible();
  // A key starts the music and makes no sound of its own.
  await page.keyboard.press('Tab');
  await expect.poll(() => page.evaluate(() => window.__ear.metered()[0] ?? false), { message: 'the meter is on the output' }).toBe(true);
  // The fade-in takes three seconds.
  await page.waitForTimeout(5000);
  await page.evaluate(() => window.__ear.heard());
  await page.waitForTimeout(15_000);
  const [music] = await page.evaluate(() => window.__ear.heard());
  testInfo.annotations.push({ type: 'measured', description: `music at the speakers: ${dB(music.rms).toFixed(1)} dB of full scale over ${(music.ms / 1000).toFixed(0)} s, highest sample ${dB(music.peak).toFixed(1)}` });
  // It is written at about -38 dB of full scale (RMS, docs/music.md).
  expect(dB(music.rms), 'the music at the speakers (dB of full scale, RMS)').toBeGreaterThan(-31);
  expect(dB(music.rms), 'the music at the speakers (dB of full scale, RMS)').toBeLessThan(-25);
});

test("level 19: all the tiles that click together after a Restart don't clip", async ({ page }, testInfo) => {
  const level = LEVELS.find((l) => l.id === 'picture-tiles')!;
  await musicOff(page);
  await page.addInitScript(ear);
  await page.goto(`?debug&all&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  for (const [i, move] of level.moves.slice(0, 5).entries()) await playMove(page, move, i + 1);
  await page.waitForTimeout(1500);
  await page.evaluate(() => (window.__ear.started(), window.__ear.heard()));
  await page.keyboard.press('r');
  await page.waitForTimeout(4000);
  const [started, [tiles]] = await page.evaluate(() => [window.__ear.started(), window.__ear.heard()] as const);
  testInfo.annotations.push({ type: 'measured', description: `${started.byEngine[0]} sounds started; highest sample ${dB(tiles.peak).toFixed(1)} dB of full scale` });
  // Fifteen clicks in one instant, at least most of them: without the limiter they reach 5 dB over full scale.
  expect(started.byEngine[0], 'the tiles click').toBeGreaterThanOrEqual(12);
  expect(dB(tiles.peak), 'the highest sample at the speakers (dB of full scale)').toBeLessThan(-1);
});
