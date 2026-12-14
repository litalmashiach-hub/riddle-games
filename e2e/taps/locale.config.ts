import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/** The real-tap tests of levels 15 and 18 (and the cut-off touch checks), with the browser set to other languages and time zones. Raw check, not part of CI. */
const LOCALES = [
  { name: 'ar-SA', locale: 'ar-SA-u-ca-islamic-umalqura-nu-arab', timezoneId: 'Asia/Riyadh' },
  { name: 'en-US-kiritimati', locale: 'en-US', timezoneId: 'Pacific/Kiritimati' },
];

export default defineConfig({
  ...base,
  outputDir: '../../test-results-locale-taps',
  reporter: [['list']],
  projects: LOCALES.map((l) => ({
    name: l.name,
    testMatch: /(cut-off-touches|level-15-two-finger-arrow|level-18-cut-off-drags|level-15-arrow-presses|levels-by-taps)\.spec\.ts$/,
    use: { ...base.use, viewport: { width: 852, height: 393 }, locale: l.locale, timezoneId: l.timezoneId },
  })),
});
