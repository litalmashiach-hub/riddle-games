/**
 * A second copy of what the game keeps on the device, for the native app.
 *
 * The game keeps its stars, its three settings and the moves of a level left unfinished in the web page's localStorage. Inside the iPhone and iPad app that
 * is the web view's storage, which iOS may reclaim when the device runs low on space (Capacitor's storage guide
 * says so). So the app also keeps every saved entry in its own settings store, and puts an entry back into
 * localStorage at start when it is missing there (apps/web/src/backup.ts).
 *
 * Here is only the hook: with no backup set, which is always the case on the website, every function below is
 * a plain localStorage call, exactly as before.
 */
export interface Backup {
  /** Keep this text under this key. Never throws: the copy is a safety net, not the store the game reads. */
  set(key: string, value: string): void;
}

/**
 * Every entry the game keeps on the device. A backup copies exactly these, and no other. The third is the moves of
 * a level left unfinished (levelSave.ts). The privacy policy lists one saved thing for each entry
 * (apps/web/src/about/privacyPolicy.ts, and a test holds the two counts together): a new entry here needs a new
 * point there, and in the published policy, before it ships.
 */
export const STORED_KEYS = ['riddle-games:progress:v1', 'riddle-games:settings:v1', 'riddle-games:level:v1'] as const;
export type StoredKey = (typeof STORED_KEYS)[number];

let backup: Backup | null = null;

/** Set (or, with null, drop) the second copy. Only the app does this. */
export function setBackup(b: Backup | null): void {
  backup = b;
}

/**
 * Entries that localStorage refused to take (a full device: WebKit throws QuotaExceededError), held on the page so that
 * the game reads what it last saved, or what the start put back from the second copy, and not an older entry or none.
 * Without this, a start that could not put the copy's stars back into a full localStorage showed none, and the next
 * save wrote that lesser progress over the copy's stars.
 */
const held = new Map<StoredKey, string>();

/** Writes an entry to localStorage, and to the second copy when there is one. */
export function writeStored(key: StoredKey, value: string): void {
  try {
    localStorage.setItem(key, value);
    held.delete(key);
  } catch {
    /* private mode or a full device: the page holds it for this visit, and the second copy below still keeps it */
    held.set(key, value);
  }
  try {
    backup?.set(key, value);
  } catch {
    /* ignore */
  }
}

/** Reads an entry: one that localStorage refused this visit from the page (`held`), else from localStorage. The game reads only this; the second copy is read back once, at start. */
export function readStored(key: StoredKey): string | null {
  const kept = held.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The two sides of a restore, so that it can be tested without a device. */
export interface RestoreSides {
  /** localStorage, or a stand-in. */
  local: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  /** Reads the second copy. Resolves null for a key it doesn't hold. */
  get(key: string): Promise<string | null>;
  /** Writes the second copy. */
  set(key: string, value: string): Promise<unknown>;
  /**
   * True while the copy may win for the settings and an unfinished level (the default): the start hasn't drawn
   * yet, so nothing has been saved since it read the copy but through both stores. Once the start has drawn
   * without waiting for the copy (a read that hung), saves may have reached localStorage alone, and it wins again.
   */
  copyMayWin?(): boolean;
}

/**
 * Brings both copies into line, once, at start:
 * - an entry missing from localStorage but held in the second copy is put back into localStorage;
 * - an entry in localStorage that the second copy lacks is copied to it (an install from before the second copy);
 * - an entry that both hold differently: for the stars, both are merged so that no star either holds is lost
 *   (`mergeProgressText`); for the settings and an unfinished level, the copy wins (`newerStoredText`), as it is
 *   written in the same call as localStorage and reaches the device at once, while localStorage may lag. Once the
 *   start has drawn without the copy (`copyMayWin`), localStorage wins for those two, as before, and a level save
 *   the copy holds as cleared still wins over moves in localStorage.
 * Why both sides can differ: every save writes both, but in the app the web view's storage reaches the device a
 * moment after the page writes it, so an app ended within that moment (a swipe-away, or iOS ending it) can come
 * back with localStorage one save behind, while the app's copy kept the save. Taken from a simulator: closes made up
 * to about 255 ms after a save came back without it in localStorage, and with it in the copy.
 * Resolves with the keys whose localStorage entry was put back or changed. Never rejects.
 */
export async function reconcileStored(sides: RestoreSides): Promise<StoredKey[]> {
  const restored: StoredKey[] = [];
  for (const key of STORED_KEYS) {
    try {
      const kept = await sides.get(key);
      // Read after the wait, so that a save the game made meanwhile is the one compared and copied.
      let local: string | null = null;
      try {
        local = sides.local.getItem(key);
      } catch {
        /* blocked storage counts as missing */
      }
      if (local === null) {
        if (kept !== null) {
          putLocal(sides, key, kept);
          restored.push(key);
        }
      } else if (kept === null) {
        await sides.set(key, local);
      } else if (kept !== local) {
        const text = key === 'riddle-games:progress:v1' ? mergeProgressText(local, kept) : newerStoredText(key, local, kept, sides.copyMayWin?.() ?? true);
        if (text !== local) {
          putLocal(sides, key, text);
          restored.push(key);
        }
        if (text !== kept) await sides.set(key, text);
      }
    } catch {
      /* one entry that can't be read or written doesn't stop the other */
    }
  }
  return restored;
}

/** Puts an entry back into localStorage at start; on a full device the page holds it, as `writeStored` does. */
function putLocal(sides: RestoreSides, key: StoredKey, text: string) {
  try {
    sides.local.setItem(key, text);
    held.delete(key);
  } catch {
    held.set(key, text);
  }
}

type ProgressLike = { stars: Record<string, number>; guidesSeen?: unknown; firstWin?: unknown; ratingAsked?: unknown; [k: string]: unknown };

function readProgressText(text: string): ProgressLike | null {
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const stars = v.stars ?? {};
    if (!stars || typeof stars !== 'object' || Array.isArray(stars)) return null;
    return { ...v, stars };
  } catch {
    return null;
  }
}

const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (d: unknown): d is string => typeof d === 'string' && DAY_TEXT.test(d);

/**
 * The stars entry when localStorage and the app's copy hold it differently, merged so that nothing either side
 * holds is lost: each level keeps its best stars from either side, every first-play guide seen in either stays
 * seen, the first win's day is the earlier and the last rating request the later. Any other field is taken from
 * localStorage, else from the copy. Stars only go up while the player plays, so the best of each is the newer.
 * Returns `local` itself when the merge holds nothing more, so that nothing is rewritten. A side that can't be
 * read gives way to the other.
 *
 * The one thing this can't tell: a Reset progress that only one side holds. If the app is ended within a moment
 * of a reset and localStorage missed it, the stars come back, as they already did when localStorage won (the
 * player can reset again). The reverse, a copy that missed the reset, needs a write the native side dropped.
 */
export function mergeProgressText(local: string, kept: string): string {
  const a = readProgressText(local);
  const b = readProgressText(kept);
  if (!a) return b ? kept : local;
  if (!b) return local;
  const stars: Record<string, number> = { ...a.stars };
  let more = false;
  for (const [id, n] of Object.entries(b.stars)) {
    if (typeof n !== 'number' || !Number.isFinite(n)) continue;
    const mine = stars[id];
    if (typeof mine !== 'number' || !Number.isFinite(mine) || n > mine) {
      stars[id] = n;
      more = true;
    }
  }
  const merged: ProgressLike = { ...b, ...a, stars };
  for (const k of Object.keys(b)) if (!(k in a)) more = true;
  const guidesA = Array.isArray(a.guidesSeen) ? a.guidesSeen : [];
  const guidesB = Array.isArray(b.guidesSeen) ? b.guidesSeen : [];
  const extra = guidesB.filter((g) => !guidesA.includes(g));
  if (extra.length) {
    merged.guidesSeen = [...guidesA, ...extra];
    more = true;
  }
  if (isDay(a.firstWin) && isDay(b.firstWin) && b.firstWin < a.firstWin) {
    merged.firstWin = b.firstWin;
    more = true;
  }
  const askA = a.ratingAsked as { day?: unknown } | undefined;
  const askB = b.ratingAsked as { day?: unknown } | undefined;
  if (askA && askB && isDay(askA.day) && isDay(askB.day) && askB.day > askA.day) {
    merged.ratingAsked = b.ratingAsked;
    more = true;
  }
  return more ? JSON.stringify(merged) : local;
}

/**
 * The settings or an unfinished level's save when localStorage and the app's copy hold them differently. Every save
 * writes localStorage and then, in the same call, the copy; the copy reaches the device at once, while the web
 * view's storage can lag (a move closed 255 ms after it was made came back one move short in the simulator). So the
 * copy wins while `copyMayWin`. Else localStorage wins, but a level save that the copy holds as cleared ('') still
 * wins over moves, so a level won, restarted or left just before the app was ended doesn't come back.
 */
export function newerStoredText(key: StoredKey, local: string, kept: string, copyMayWin: boolean): string {
  if (copyMayWin) return kept;
  return key === 'riddle-games:level:v1' && kept === '' && local !== '' ? '' : local;
}

/** True when an entry is missing from localStorage, so that the start must first ask the second copy. */
export function anyStoredMissing(local: { getItem(key: string): string | null } = localStorage): boolean {
  try {
    return STORED_KEYS.some((k) => local.getItem(k) === null);
  } catch {
    return true;
  }
}
