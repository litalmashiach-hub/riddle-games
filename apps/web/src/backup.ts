import { anyStoredMissing, endHoldWithoutCopy, holdBackupUntilRead, levelSaveStored, reconcileStored, setBackup } from '@riddle/engine';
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
 *   The start waits for that only when an entry is missing, or when an unfinished level is saved: the first screen
 *   opens that level, and the copy may show that its save was cleared, by a win, a restart or a way out made just
 *   before the app was ended, which the web view had not yet stored (packages/engine/src/backup.ts,
 *   `newerLevelSaveText`). On a usual start it draws at once, and the copy is brought into line beside it.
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
 * Call once, before the first screen is drawn and before any save. Returns null when the start needn't wait (the
 * website, or an app start with every entry in place and no unfinished level saved), else a promise that resolves when the copy has been read
 * or after `RESTORE_WAIT_MS`, whichever comes first. Never rejects.
 */
export function restoreBackup(): Promise<void> | null {
  if (!APP_SHELL) return null;
  holdBackupUntilRead();
  const mustWait = anyStoredMissing() || levelSaveStored();
  // A load of the plugin that fails keeps the hold: a copy that couldn't be read is never written over.
  const done = startBackup().then(
    () => {},
    () => {},
  );
  if (!mustWait) return null;
  return Promise.race([done, new Promise<void>((resolve) => setTimeout(resolve, RESTORE_WAIT_MS))]);
}
