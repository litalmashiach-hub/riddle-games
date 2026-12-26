import base from './playwright.config';
import { defineConfig } from '@playwright/test';
// TEST ONLY. name: WxH-<left>-<right>-<bottom> insets, and for a fold _WxH-<left>-<right>-<bottom> for the other screen.
const sizes = (process.env.DUO_SIZES ?? '667x375-0-0-20').split(',');
export default defineConfig({
  ...base,
  testMatch: process.env.DUO_MATCH ? new RegExp(process.env.DUO_MATCH) : /zz-duo\.spec\.ts$/,
  outputDir: process.env.DUO_OUT ?? '../../../qa/duo',
  reporter: [['list']],
  projects: sizes.map((s) => {
    const [width, height] = s.split('_')[0].split('-')[0].split('x').map(Number);
    return { name: s, use: { viewport: { width, height }, deviceScaleFactor: 1 } };
  }),
});
