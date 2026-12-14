import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

/**
 * The play-through, save and tap tests of the launch version, run with the browser set to languages, number systems,
 * calendars and time zones other than US English. Each project is one phone setting. Raw check, not part of CI.
 */
const LOCALES = [
  { name: 'ar-SA', locale: 'ar-SA-u-ca-islamic-umalqura-nu-arab', timezoneId: 'Asia/Riyadh' },
  { name: 'he-IL', locale: 'he-IL', timezoneId: 'Asia/Jerusalem' },
  { name: 'de-DE', locale: 'de-DE', timezoneId: 'Europe/Berlin' },
  { name: 'ja-JP', locale: 'ja-JP-u-ca-japanese', timezoneId: 'Asia/Tokyo' },
  { name: 'th-TH', locale: 'th-TH-u-ca-buddhist-nu-thai', timezoneId: 'Asia/Bangkok' },
  { name: 'hi-IN', locale: 'hi-IN-u-nu-deva', timezoneId: 'Asia/Kolkata' },
  { name: 'en-US-kiritimati', locale: 'en-US', timezoneId: 'Pacific/Kiritimati' },
  { name: 'fr-FR-pago', locale: 'fr-FR', timezoneId: 'Pacific/Pago_Pago' },
];

const ONLY = process.env.LOCALE_ONLY?.split(',');
const SPECS = (process.env.LOCALE_SPECS ?? 'locale/locale.spec.ts,tests/levels.spec.ts,tests/progress.spec.ts,tests/keep-level-moves.spec.ts,tests/progress-backup.spec.ts,tests/rating-prompt.spec.ts,tests/level-1-by-taps.spec.ts,tests/close-before-card.spec.ts')
  .split(',')
  .map((s) => new RegExp(s.replace(/[.]/g, '\\.') + '$'));

export default defineConfig({
  ...base,
  testDir: '..',
  outputDir: '../../test-results-locale',
  reporter: [
    ['list'],
    ['json', { outputFile: '../../locale-report/results.json' }],
  ],
  projects: LOCALES.filter((l) => !ONLY || ONLY.includes(l.name)).map((l) => ({
    name: l.name,
    testMatch: SPECS,
    use: { ...base.use, viewport: { width: 852, height: 393 }, locale: l.locale, timezoneId: l.timezoneId },
  })),
});
