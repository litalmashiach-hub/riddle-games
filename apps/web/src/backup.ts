import { endHoldWithoutCopy, holdBackupUntilRead, reconcileStored, setBackup } from '@riddle/engine';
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
 * - At start, before the first screen is drawn, an entry missing from localStorage is put back from the copy, and
 *   an entry both hold differently is settled: the stars brought together, each level's best from either; the
 *   settings and an unfinished level from the copy, which reaches the device at once while the web view's storage
 *   can lag, unless localStorage holds a save made while the copy was unread (packages/engine/src/backup.ts,
 *   `reconcileStored`). So the start always waits for the copy, and the first screen reads what was settled.
 * - It waits at most `RESTORE_WAIT_MS`. A read of the copy that hasn't answered by then doesn't keep the player on
 *   the launch picture: the game starts with what localStorage has. Until the copy of an entry has been read, a
 *   save of it goes to localStorage alone, so the copy is never written over with less than it holds; a save made
 *   meanwhile is marked, and wins over the copy, or for progress is merged with it, when the read answers, now or
 *   at a later start (packages/engine/src/backup.ts). A late answer puts the stars and settings on screen (App.tsx,
 *   main.tsx).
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
  // The game's own reads never wait on this: they stay on localStorage. A write of the stars that fails here is
  // mended at the next start, which merges them; for the settings and a level save the copy wins there (see
  // above), so a save whose write to the copy failed while localStorage kept it is lost.
  setBackup({ set: (key, value) => void Preferences.set({ key, value }).catch(() => {}) });
  return reconcileStored({
    local: localStorage,
    get: async (key) => (await Preferences.get({ key })).value,
    set: (key, value) => Preferences.set({ key, value }),
  });
}

/**
 * The longest the first screen waits for the copy to be read. A read on the device takes milliseconds; one that
 * takes longer than this is treated as one that may never answer.
 */
export const RESTORE_WAIT_MS = 1000;

/**
 * Call once, before the first screen is drawn and before any save. Returns null on the website, else a promise that
 * resolves when the copy has been read or after `RESTORE_WAIT_MS`, whichever comes first. Never rejects.
 *
 * In the app the start always waits for the copy, before the first screen reads anything: localStorage can come
 * back one save behind the copy after the app was ended just after a save, and the first screen must read the stars,
 * the settings and the unfinished level as settled. A read answers in milliseconds, and the launch picture stays up
 * meanwhile.
 */
export function restoreBackup(): Promise<void> | null {
  if (!APP_SHELL) return null;
  holdBackupUntilRead();
  // A load of the plugin that fails keeps the hold: a copy that couldn't be read is never written over.
  const done = startBackup().then(
    () => {},
    () => {},
  );
  return Promise.race([done, new Promise<void>((resolve) => setTimeout(resolve, RESTORE_WAIT_MS))]);
}
