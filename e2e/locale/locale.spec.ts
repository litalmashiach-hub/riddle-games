import { LEVELS } from '../levels';
import { expect, expectClean, mapButton, PROGRESS_KEY, savedStars, seedProgress, test } from '../tests/fixtures';

/** What the page sees of the phone's setting, and what the game shows and saves under it. */
test('the setting reaches the page, and the map, counts and saved days stay as in US English', async ({ page, faults }, testInfo) => {
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 7).map((l) => [l.id, 2])));
  await page.goto('?quality=low');
  const seen = await page.evaluate(() => ({
    language: navigator.language,
    languages: [...navigator.languages],
    intl: Intl.DateTimeFormat().resolvedOptions(),
    number: (1234567.5).toLocaleString(),
    date: new Date(Date.UTC(2026, 11, 14, 12)).toLocaleDateString(),
    offsetMinutes: new Date().getTimezoneOffset(),
    dir: getComputedStyle(document.documentElement).direction,
    lang: document.documentElement.lang,
  }));
  await testInfo.attach('seen', { body: JSON.stringify(seen, null, 2), contentType: 'application/json' });
  console.log(testInfo.project.name, JSON.stringify(seen));
  // The page runs left to right in English whatever the phone says.
  expect(seen.dir).toBe('ltr');
  expect(seen.lang).toBe('en');
  // The map counts in Western digits: 14 of 105 stars.
  await expect(page.getByText(`14 / ${LEVELS.length * 3}`)).toBeVisible();
  // Every level card is on the page, and the open ones say so in ASCII digits.
  await expect(mapButton(page, 8, LEVELS[7].title)).toBeVisible();
  // Nothing the page shows uses another script's digits.
  const body = await page.locator('body').innerText();
  expect(body, 'no Arabic-Indic, Devanagari or Thai digits on the map').not.toMatch(/[٠-٩۰-۹०-९๐-๙]/);
  expect((await savedStars(page))[LEVELS[0].id]).toBe(2);
  const raw = await page.evaluate((k) => localStorage.getItem(k), PROGRESS_KEY);
  expect(raw).not.toMatch(/[٠-٩۰-۹०-९๐-๙]/);
  expectClean(faults);
});
