import { anyStoredMissing, reconcileStored, setBackup, type StoredKey } from '@riddle/engine';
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
 *   an entry both hold differently is settled (the stars merged; the settings and an unfinished level from the
 *   copy, which reaches the device at once while localStorage can lag): see restoreBackup.
 * - Only in the app build (`APP_SHELL`), and only where Capacitor runs natively. The website build drops all
 *   of this at build time: it loads no plugin, and its storage is exactly as before.
 */

/** True once the start has drawn without waiting for the copy (its read took over RESTORE_WAIT_MS). */
let drawnWithoutCopy = false;

/** Set up the copy. Resolves with the keys that were put back into localStorage. */
async function startBackup(): Promise<StoredKey[]> {
  const [{ Capacitor }, { Preferences }] = await Promise.all([import('@capacitor/core'), import('@capacitor/preferences')]);
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Preferences')) return [];
  // The game's own reads never wait on this: they stay on localStorage. A write that fails here is mended at
  // the next start, when localStorage still holds the entry.
  setBackup({ set: (key, value) => void Preferences.set({ key, value }).catch(() => {}) });
  return reconcileStored({
    local: localStorage,
    get: async (key) => (await Preferences.get({ key })).value,
    set: (key, value) => Preferences.set({ key, value }),
    // Before the first screen nothing has been saved but through both stores, so the copy may win; after a start
    // that drew without it, saves may have reached localStorage alone (engine backup.ts, newerStoredText).
    copyMayWin: () => !drawnWithoutCopy,
  });
}

/**
 * How long a start with every entry in place waits for the copy before it draws anyway. A read of the copy answers
 * in milliseconds; this only bounds a read that hangs.
 */
export const RESTORE_WAIT_MS = 1000;

/**
 * Call once, before the first screen is drawn. Returns null on the website, else a promise of the keys put back or
 * changed in localStorage. Never rejects.
 *
 * In the app the start always waits for the copy, before the first screen reads anything: localStorage can come
 * back one save behind the copy after the app was ended just after a save (engine backup.ts, reconcileStored), and
 * the first screen must read the stars and the unfinished level as merged. With an entry missing it waits as long
 * as the read takes, as before; with every entry in place, at most RESTORE_WAIT_MS, and the launch picture stays up
 * meanwhile.
 */
export function restoreBackup(): Promise<StoredKey[]> | null {
  if (!APP_SHELL) return null;
  const done = startBackup().catch(() => [] as StoredKey[]);
  if (anyStoredMissing()) return done;
  return Promise.race([
    done,
    new Promise<StoredKey[]>((r) =>
      setTimeout(() => {
        drawnWithoutCopy = true;
        r([]);
      }, RESTORE_WAIT_MS),
    ),
  ]);
}
