/**
 * True when the game was built for the native app shell (`vite build --mode app`, see docs/ios-app.md).
 * The website build is the default mode, where this is false and nothing changes.
 */
export const APP_SHELL = import.meta.env.MODE === 'app';

/**
 * Reads a testing switch from the address (`?all`, `?debug`). The app build ignores them:
 * a shipped app must not carry an unlock-everything switch or expose its internals to scripts.
 */
export function hasTestFlag(name: 'all' | 'debug') {
  // TEST ONLY (branch test/memory-smallest-iphone-THbeb, never for merging): the memory test's director, the page's
  // first script, asks for ?debug's read-only hooks in the app build, where the address has no switches.
  if (APP_SHELL && name === 'debug' && (window as any).__memtestFlags?.includes(name)) return true;
  return !APP_SHELL && new URLSearchParams(location.search).has(name);
}
