import { anyStoredMissing, endHoldWithoutCopy, holdBackupUntilRead, reconcileStored, setBackup } from '@riddle/engine';
import { APP_SHELL } from './appShell';

/**
 * The app's second copy of the stars, the settings and an unfinished level's moves, in Capacitor's Preferences store (UserDefaults on iOS).
 *
 * Why: in the app, localStorage is the web view's storage, which iOS may reclaim when the device runs low on
 * space. A player would then lose every star. Preferences is the app's own settings store, which iOS keeps
 * until the app is uninstalled. See docs/ios-app.md, "Keeping progress safe".
 *
 * - Every save writes both (packages/engine/src/backup.ts). Reset progress saves the empty progress, so it
 *   clears both too.
 * - At start, an entry missing from localStorage is put back from the copy before the first screen is drawn.
 *   The start waits for that only when an entry is missing: on a usual start it draws at once, and the copy is
 *   brought into line beside it.
 * - It waits at most `RESTORE_WAIT_MS`. A read of the copy that hasn't answered by then doesn't keep the player on
 *   the launch picture: the game starts with what localStorage has. Until the copy of an entry has been read, a
 *   save of it goes to localStorage alone, so the copy is never written over with less than it holds; progress
 *   saved meanwhile is marked, and merged with the copy's when the read answers, now or at a later start
 *   (packages/engine/src/backup.ts). A late answer puts the stars and settings on screen (App.tsx, main.tsx).
 * - Only in the app build (`APP_SHELL`), and only where Capacitor runs natively. The website build drops all
 *   of this at build time: it loads no plugin, and its storage is exactly as before.
 */

/** Set up the copy. Resolves with the keys that were put back into localStorage. */
async function startBackup(): Promise<unknown> {
  const [{ Capacitor }, { Preferences }] = await Promise.all([import('@capacitor/core'), import('@capacitor/preferences')]);
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Preferences')) {
    endHoldWithoutCopy();
    return;
  }
  // The game's own reads never wait on this: they stay on localStorage. A write that fails here is mended at
  // the next start, when localStorage still holds the entry.
  setBackup({ set: (key, value) => void Preferences.set({ key, value }).catch(() => {}) });
  const t = testBoot();
  if (t) t.pluginsReady = performance.now();
  return reconcileStored({
    local: localStorage,
    get: async (key) => {
      // TEST ONLY (branch test/saving-app-GN42P, never for merging): times each read of the copy, and, when the run
      // asks for it, holds the answer back (a slow or hung read, on purpose). Off in every build without the test hooks.
      const t0 = performance.now();
      const v = (await Preferences.get({ key })).value;
      if (t) t.reads[key] = { askedAt: t0, answeredAt: performance.now(), had: v !== null };
      const hold = t ? testReadDelay() : 0;
      if (hold > 0) await new Promise((r) => setTimeout(r, hold));
      if (t) t.reads[key].givenAt = performance.now();
      return v;
    },
    set: (key, value) => Preferences.set({ key, value }),
  });
}

/**
 * The longest the first screen waits for the copy to be read. A read on the device takes milliseconds; one that
 * takes longer than this is treated as one that may never answer.
 */
export const RESTORE_WAIT_MS = 1000;

/**
 * Call once, before the first screen is drawn and before any save. Returns null when the start needn't wait (the
 * website, or an app start with every entry in place), else a promise that resolves when the copy has been read
 * or after `RESTORE_WAIT_MS`, whichever comes first. Never rejects.
 */
export function restoreBackup(): Promise<void> | null {
  if (!APP_SHELL) return null;
  holdBackupUntilRead();
  const missing = anyStoredMissing();
  const t = testBoot();
  if (t) Object.assign(t, { restoreAt: performance.now(), missing, missingKeys: ['riddle-games:progress:v1', 'riddle-games:settings:v1', 'riddle-games:level:v1'].filter((k) => localStorage.getItem(k) === null) });
  // A load of the plugin that fails keeps the hold: a copy that couldn't be read is never written over.
  const done = startBackup().then(
    () => {
      if (t) t.readsDone = performance.now();
    },
    (e) => {
      if (t) Object.assign(t, { readsDone: performance.now(), failed: String(e) });
    },
  );
  if (!missing) return null;
  return Promise.race([
    done.then(() => {
      if (t && t.drawAfter === undefined) t.drawAfter = 'read';
    }),
    new Promise<void>((resolve) =>
      setTimeout(() => {
        if (t && t.drawAfter === undefined) Object.assign(t, { drawAfter: 'time limit', timeLimitAt: performance.now() });
        resolve();
      }, RESTORE_WAIT_MS),
    ),
  ]);
}

/** TEST ONLY (branch test/saving-app-GN42P, never for merging): the run's record of this start, in builds with the test hooks. */
function testBoot(): any {
  if (import.meta.env.VITE_APP_TEST_HOOKS !== '1') return null;
  const w = window as any;
  w.__appBoot = w.__appBoot ?? {};
  w.__appBoot.reads = w.__appBoot.reads ?? {};
  return w.__appBoot;
}
/** TEST ONLY: milliseconds to hold each read's answer back, set by the run in localStorage; "hang" holds it for an hour. */
function testReadDelay(): number {
  try {
    const v = localStorage.getItem('app-test:read-delay');
    return v === 'hang' ? 3_600_000 : Number(v) || 0;
  } catch {
    return 0;
  }
}
