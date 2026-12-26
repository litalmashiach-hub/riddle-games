import base from './playwright.config';
import { defineConfig } from '@playwright/test';
// name: WxH-<left/right inset>-<bottom inset>
const sizes = (process.env.LOW_SIZES ?? '667x331-0-0').split(',');
export default defineConfig({
  ...base,
  testMatch: /zz-low.*\.spec\.ts$/,
  outputDir: process.env.LOW_OUT ?? '../../../qa/low',
  reporter: [['list']],
  projects: sizes.map((s) => {
    const [wh] = s.split('-');
    const [width, height] = wh.split('x').map(Number);
    return { name: s, use: { viewport: { width, height } } };
  }),
});
