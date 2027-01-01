import { APP_SHELL } from './appShell';

/**
 * What to do when a level's code can't be fetched (docs/level-loading.md, "A level that can't be fetched").
 *
 * On the website every script's name carries a hash of its contents, and the first script names the others. So
 * when the site is published again while the game is open in a tab, the names that the open page knows are
 * gone from the server, and the offline worker of the new version has dropped the old files too. Asking again
 * can never work then: only the new page can open the level. A reload brings it, and brings the player back
 * to the same level, since the address names it and everything saved (stars, settings, a level's moves) is
 * kept by the browser, not by the page.
 *
 * A reload is only ever made when the game's own page has just been read from where it lives, so a page that
 * is cut off from the network stays as it is, with its card. The app never reloads by itself: its files are in
 * its bundle and are not published under an open page. Only a "Try again" whose new try failed too reloads it,
 * as the last resort (`reloadAsLastResort`).
 *
 * Before any of this, a new try already asks for a level's own file under a new address (freshImports.ts), so
 * Safari's engine, which keeps a script that failed once, really fetches it again.
 */

/** The first script's file name, as a page names it: index-<hash>.js. */
const FIRST_SCRIPT = /assets\/(index-[\w-]+\.js)/;
const PROBE_MS = 4000;
/** A press waits longer: a browser needs about 10 seconds to find a connection dead before it asks on a new one. */
const PRESSED_PROBE_MS = 15_000;
/** Kept for the tab's life: the newer first script that this tab has already reloaded for. */
const RELOADED_FOR = 'riddle-reloaded-for';

/** The first script that this page runs, or nothing where the page names none (the dev server). */
function ownScript(): string | undefined {
  for (const s of document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')) {
    const m = s.getAttribute('src')!.match(FIRST_SCRIPT);
    if (m) return m[1];
  }
}

export interface PageNow {
  /** The game's page could be read just now, so a reload will find it. */
  reachable: boolean;
  /** The first script that the page names now, if that is another one than this page runs: the game was published again. */
  newer?: string;
}

/** Reads the game's page afresh from where this page came from, past the browser's own copy. */
export async function readPageNow(limitMs = PROBE_MS): Promise<PageNow> {
  if (APP_SHELL) return { reachable: false };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), limitMs);
  try {
    const res = await fetch(new URL('./', location.href.split(/[?#]/)[0]), { cache: 'no-store', signal: stop.signal });
    if (!res.ok) return { reachable: false };
    // Only the game's own page counts: a sign-in page of some network in between names no script of ours.
    const named = (await res.text()).match(FIRST_SCRIPT)?.[1];
    const own = ownScript();
    if (!named || !own) return { reachable: !!named };
    return { reachable: true, newer: named === own ? undefined : named };
  } catch {
    return { reachable: false };
  } finally {
    clearTimeout(timer);
  }
}

function reloadedFor(): string | null {
  try {
    return sessionStorage.getItem(RELOADED_FOR);
  } catch {
    return null;
  }
}

/**
 * After a load that failed by itself: reloads the page if the game was published again since this page was
 * opened, and says whether it did. At most once for each newer version, so a server that keeps naming a
 * version whose files it doesn't hold can't make the page reload in circles.
 */
export async function reloadIfPublishedAgain(stillWanted: () => boolean): Promise<boolean> {
  const { newer } = await readPageNow();
  if (!newer || reloadedFor() === newer || !stillWanted()) return false;
  try {
    sessionStorage.setItem(RELOADED_FOR, newer);
  } catch {
    // Without a place to remember it, a reload could repeat: better none.
    return false;
  }
  location.reload();
  return true;
}

/**
 * For "Try again", which the player presses: reloads the page if it can be read now, and says whether it did.
 * `stillWanted` is asked after the page was read: a player who has left for the map meanwhile is left there.
 * A fresh page is the surest new try: it also mends a browser that won't ask twice for a script that failed
 * once, and a page left behind by a new version. If the page can't be read (no network), nothing is
 * reloaded, and the caller asks for the files again in place.
 */
export async function reloadToTryAgain(stillWanted: () => boolean): Promise<boolean> {
  const { reachable } = await readPageNow(PRESSED_PROBE_MS);
  if (!reachable || !stillWanted()) return false;
  location.reload();
  return true;
}

/**
 * The app's last resort, after "Try again" was pressed and the new try in place failed too: a fresh page. In
 * the app the page is always there (it is in the bundle), so this reloads, once for the one press, and the
 * player lands on the same level, since the address names it; stars, settings and a level's moves are kept on
 * the device, not by the page. A new page mends what a new try in place can't: a file shared by several levels,
 * or the play screen's, that Safari's engine keeps as failed for the life of the page.
 *
 * Never by itself, so a file that is really missing brings the card back, never a page that reloads in circles.
 * On the website the press itself has already reloaded where the page could be read (`reloadToTryAgain`),
 * and with no network there is nothing to reload into, so this does nothing there.
 */
export function reloadAsLastResort(stillWanted: () => boolean): boolean {
  if (!APP_SHELL || !stillWanted()) return false;
  location.reload();
  return true;
}
