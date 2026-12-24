import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'riddle-games:settings:v1';
let store: Map<string, string>;

/** The settings module as a fresh page loads it, with this device's saved entry. */
async function load(saved?: unknown) {
  store = new Map(saved === undefined ? [] : [[KEY, JSON.stringify(saved)]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  vi.stubGlobal('window', { innerWidth: 852, innerHeight: 393, location: { search: '' } });
  vi.resetModules();
  return (await import('./settings')).useSettings;
}

describe('the music setting', () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it('is on for a new player, and on for one whose entry was saved before there was music', async () => {
    expect((await load()).getState().music).toBe(true);
    expect((await load({ quality: 'low', sound: true })).getState().music).toBe(true);
  });

  it('is saved beside the other two, and read back on the next start', async () => {
    const settings = await load({ quality: 'low', sound: false });
    settings.getState().toggleMusic();
    expect(JSON.parse(store.get(KEY)!)).toEqual({ quality: 'low', sound: false, music: false });
    const next = await load(JSON.parse(store.get(KEY)!));
    expect(next.getState()).toMatchObject({ quality: 'low', sound: false, music: false });
  });

  it('the sound switch leaves the music choice as it is', async () => {
    const settings = await load({ quality: 'high', sound: true, music: false });
    settings.getState().toggleSound();
    expect(JSON.parse(store.get(KEY)!)).toEqual({ quality: 'high', sound: false, music: false });
  });
});
