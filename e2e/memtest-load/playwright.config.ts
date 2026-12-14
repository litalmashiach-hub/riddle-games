import { defineConfig } from '@playwright/test';
const PORT = Number(process.env.E2E_PORT ?? 4177);
/** TEST ONLY (task THbeb): each level's drawing load at the smallest iPhone's size (667 x 375, pixel ratio 2). */
export default defineConfig({
  testDir: '.',
  testMatch: /load\.spec\.ts$/,
  outputDir: '../../test-results/memtest-load-run',
  timeout: 0, workers: 1, retries: 0, reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`, browserName: 'chromium', hasTouch: true, isMobile: true,
    deviceScaleFactor: 2, serviceWorkers: 'block', trace: 'off', viewport: { width: 667, height: 375 },
    launchOptions: { args: ['--enable-precise-memory-info', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: `pnpm --filter @riddle/web exec vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: true, timeout: 60_000,
  },
});
