import { afterEach, describe, expect, it, vi } from 'vitest';

/** Loads shown.ts as a build of the given mode would see it (`vite build` is "production", `--mode app` is "app"). */
async function shownIn(mode: string, appStoreId?: string | null) {
  vi.resetModules();
  vi.stubEnv('MODE', mode);
  if (appStoreId !== undefined) vi.doMock('./appInfo', async (original) => ({ ...(await original<typeof import('./appInfo')>()), APP_STORE_ID: appStoreId }));
  return import('./shown');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock('./appInfo');
  vi.resetModules();
});

describe('what each build shows on the About screen', () => {
  it('the website build: Settings and Credits only, under the website name', async () => {
    const shown = await shownIn('production');
    expect(shown.PAGES.map((p) => p.label)).toEqual(['Settings', 'Credits']);
    expect(shown.SHOWN_NAME).toBe('Riddle Games');
  });

  it('the app build: all four pages, under the working name from appInfo.ts', async () => {
    const shown = await shownIn('app');
    const { APP_NAME } = await import('./appInfo');
    expect(shown.PAGES.map((p) => p.label)).toEqual(['Settings', 'Privacy', 'Contact', 'Credits']);
    expect(shown.SHOWN_NAME).toBe(APP_NAME);
  });

  it('any mode but the app build is treated as the website', async () => {
    const shown = await shownIn('development');
    expect(shown.PAGES.map((p) => p.id)).toEqual(['settings', 'credits']);
    expect(shown.SHOWN_NAME).toBe('Riddle Games');
  });
});

describe("the website's line about the app", () => {
  it('is not there while the app has no number, or an empty one', async () => {
    for (const mode of ['production', 'development', 'app']) {
      expect((await shownIn(mode, null)).STORE_LINE, mode).toBeNull();
      expect((await shownIn(mode, '')).STORE_LINE, mode).toBeNull();
    }
  });

  it('with the number: names the app as appInfo.ts does, and links to its App Store page', async () => {
    const { STORE_LINE } = await shownIn('production', '1234567890');
    const { APP_NAME } = await import('./appInfo');
    expect(STORE_LINE).toEqual({ name: APP_NAME, url: 'https://apps.apple.com/app/id1234567890' });
  });

  it('is never in the app, with or without the number', async () => {
    expect((await shownIn('app', '1234567890')).STORE_LINE).toBeNull();
  });
});
