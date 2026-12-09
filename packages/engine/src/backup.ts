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

/**
 * The entries whose copy has not been read back yet in this run of the app (`holdBackupUntilRead`). Until it has,
 * a save of such an entry goes to localStorage alone: the copy may hold what localStorage lost, and a save made
 * before the copy has been read must never write over it. Empty on the website, and once every read has answered.
 */
const unread = new Set<StoredKey>();
/**
 * True when the progress entry was missing from localStorage when the hold began, or still carried the mark
 * below: the stars on screen may then be fewer than the copy's, so a save of progress made before the copy has
 * been read is marked, and the read merges the two.
 */
let mergeProgressOnRead = false;
/** True when Reset progress was pressed while the progress copy was unread (`REPLACE_MARK`), in this run or before a quit. */
let replaceProgressOnRead = false;

const PROGRESS_KEY: StoredKey = 'riddle-games:progress:v1';
/**
 * Put in the stored progress, beside the stars, when it was saved while the app's copy of it had not been read:
 * those stars are to be added to the copy's, never put in their place. It stays on the device until a read of
 * the copy has answered, also across a quit, so that a copy that answered only at a later start is merged then.
 * `loadProgress` leaves it out: the game never sees it.
 */
export const MERGE_MARK = 'mergeWithCopy';
/**
 * Put in the stored progress, beside the stars, when Reset progress was pressed while the app's copy of it had not
 * been read: the copy's stars are older than the reset, whatever it holds, and are to be replaced, never merged.
 * Like the other mark, it stays until a read of the copy has answered, also across a quit. `loadProgress` leaves
 * it out.
 */
export const REPLACE_MARK = 'replacesCopy';
/**
 * Kept in the stored progress, beside the stars, in the app only: how many times Reset progress has been pressed.
 * It orders the two copies without a clock: the copy reset more often holds the newer progress, whatever the
 * other holds. Left out while it is 0, so the website and a player who never reset store exactly what they did.
 * `loadProgress` leaves it out: the game never sees it, and every save keeps the count stored.
 */
export const RESETS = 'resets';

/** Set (or, with null, drop) the second copy. Only the app does this. */
export function setBackup(b: Backup | null): void {
  backup = b;
}

/**
 * Called once at the app's start, before the first screen and before any save: from now on, a save of an entry
 * goes to the copy only once the copy of that entry has been read back (`reconcileStored`). So a start that
 * stops waiting for a slow read never writes over the copy with less than it holds.
 */
export function holdBackupUntilRead(local: { getItem(key: string): string | null } = localStorage): void {
  for (const key of STORED_KEYS) unread.add(key);
  let progress: string | null = null;
  try {
    progress = local.getItem(PROGRESS_KEY);
  } catch {
    /* blocked storage counts as missing */
  }
  replaceProgressOnRead = progress !== null && hasMark(progress, REPLACE_MARK);
  mergeProgressOnRead = !replaceProgressOnRead && (progress === null || hasMark(progress, MERGE_MARK));
}

/** Whether a second copy is in use in this run: one is set, or the start is still reading it. Never on the website. */
export function copyInUse(): boolean {
  return backup !== null || unread.size > 0;
}

/**
 * The app has no copy to read after all (no native shell, or no Preferences plugin): the hold ends, and a mark
 * put on the progress meanwhile is taken off. Nothing is copied.
 */
export function endHoldWithoutCopy(local: { getItem(key: string): string | null; setItem(key: string, value: string): void } = localStorage): void {
  unread.clear();
  mergeProgressOnRead = false;
  replaceProgressOnRead = false;
  try {
    const progress = local.getItem(PROGRESS_KEY);
    if (progress !== null && hasAnyMark(progress)) local.setItem(PROGRESS_KEY, withoutMarks(progress));
  } catch {
    /* ignore */
  }
}

/** Whether a save is still held back from the copy of this entry. For tests. */
export function isHeldFromCopy(key: StoredKey): boolean {
  return unread.has(key);
}

/**
 * Writes an entry to localStorage, and to the second copy when there is one and the copy of this entry has been
 * read. `replacesCopy`: this text is to stand in place of whatever the copy holds (Reset progress), so it is
 * never merged with it.
 */
export function writeStored(key: StoredKey, value: string, opts: { replacesCopy?: boolean } = {}): void {
  let text = value;
  if (key === PROGRESS_KEY) {
    // A save of progress carries at most the one mark that this run calls for: none once the copy has been read.
    if (hasAnyMark(value)) text = withoutMarks(value);
    if (unread.has(key)) {
      if (opts.replacesCopy) {
        mergeProgressOnRead = false;
        replaceProgressOnRead = true;
      }
      if (replaceProgressOnRead) text = withMark(text, REPLACE_MARK);
      else if (mergeProgressOnRead) text = withMark(text, MERGE_MARK);
    }
  }
  try {
    localStorage.setItem(key, text);
  } catch {
    /* private mode or blocked storage: the second copy below still keeps it */
  }
  if (unread.has(key)) return;
  try {
    backup?.set(key, text);
  } catch {
    /* ignore */
  }
}

/** Reads an entry from localStorage. The game reads only this; the second copy is read back once, at start. */
export function readStored(key: StoredKey): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

type Listener = (key: StoredKey) => void;
const listeners = new Set<Listener>();
let changes = 0;

/**
 * Calls `listener` whenever the start's read of the copy changes an entry in localStorage: one put back, or
 * progress merged. A read that answers after the first screen is drawn changes what is on screen this way.
 * Returns the function that stops it.
 */
export function onStoredRestored(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How many entries the read of the copy has changed so far: a screen drawn before can tell whether it missed one. */
export function storedRestoreCount(): number {
  return changes;
}

/** The two sides of a restore, so that it can be tested without a device. */
export interface RestoreSides {
  /** localStorage, or a stand-in. */
  local: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  /** Reads the second copy. Resolves null for a key it doesn't hold. */
  get(key: string): Promise<string | null>;
  /** Writes the second copy. */
  set(key: string, value: string): Promise<unknown>;
}

/**
 * Brings both copies into line, once, at start, each entry on its own (one slow read holds back no other):
 * - an entry missing from localStorage but held in the second copy is put back into localStorage;
 * - progress held in both is brought together by `newerProgressText`: the newer of the two, by the count of resets
 *   and never by a clock, and within the same count the best stars of each level from either, so that a last save
 *   that one store lost while the other kept it is never lost. A damaged copy gives way to a good one;
 * - otherwise an entry in localStorage that the second copy lacks or holds differently is copied to it (an install
 *   from before the second copy, or a write that the app was ended before it reached).
 * For the settings and an unfinished level's moves, localStorage wins wherever it has the entry: it is the store
 * the game wrote last. Only once an entry's copy has been read are saves of it copied again. A read that fails leaves the copy of that entry alone for the
 * rest of the run. Resolves with the keys that were put back. Never rejects.
 */
export async function reconcileStored(sides: RestoreSides): Promise<StoredKey[]> {
  const restored: StoredKey[] = [];
  await Promise.all(
    STORED_KEYS.map(async (key) => {
      let kept: string | null;
      try {
        kept = await sides.get(key);
      } catch {
        // Not read: saves of this entry stay away from the copy, and a mark stays for the next start.
        return;
      }
      try {
        // Read after the wait, so that a save the game made meanwhile is the one compared and copied.
        let local: string | null = null;
        try {
          local = sides.local.getItem(key);
        } catch {
          /* blocked storage counts as missing */
        }
        let next = local;
        if (local === null) {
          if (kept !== null) {
            next = kept;
            restored.push(key);
          }
        } else if (key === PROGRESS_KEY) {
          next = newerProgressText(local, kept);
        }
        if (next !== local && next !== null) {
          sides.local.setItem(key, next);
          changes++;
        }
        // From here on, saves of this entry go to the copy too.
        unread.delete(key);
        if (key === PROGRESS_KEY) mergeProgressOnRead = replaceProgressOnRead = false;
        if (next !== local) for (const l of [...listeners]) l(key);
        if (next !== null && next !== kept) await sides.set(key, next);
      } catch {
        /* one entry that can't be read or written doesn't stop the other */
      }
    }),
  );
  return restored;
}

/** True when an entry is missing from localStorage, so that the start must first ask the second copy. */
export function anyStoredMissing(local: { getItem(key: string): string | null } = localStorage): boolean {
  try {
    return STORED_KEYS.some((k) => local.getItem(k) === null);
  } catch {
    return true;
  }
}

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function hasMark(text: string, mark: string): boolean {
  return parseObject(text)?.[mark] === true;
}

function hasAnyMark(text: string): boolean {
  const v = parseObject(text);
  return !!v && (MERGE_MARK in v || REPLACE_MARK in v);
}

function withMark(text: string, mark: string): string {
  const v = parseObject(text);
  return v ? JSON.stringify({ ...v, [mark]: true }) : text;
}

/** The stored progress without either mark: what is stored once the copy has been read. */
function marksOff(v: Record<string, unknown>): Record<string, unknown> {
  const { [MERGE_MARK]: _merge, [REPLACE_MARK]: _replace, ...rest } = v;
  return rest;
}

function withoutMarks(text: string): string {
  const v = parseObject(text);
  return v ? JSON.stringify(marksOff(v)) : text;
}

/** The count of resets in stored progress (`RESETS`). One that is missing or damaged counts as 0. */
export function resetsOf(v: Record<string, unknown> | null): number {
  const n = v?.[RESETS];
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
}

/** The count of resets in stored progress text. */
export function resetsIn(text: string | null): number {
  return text === null ? 0 : resetsOf(parseObject(text));
}

/** Sets the count, leaving it out when it is 0. */
function withResets(v: Record<string, unknown>, n: number): Record<string, unknown> {
  const { [RESETS]: _n, ...rest } = v;
  return n > 0 ? { ...rest, [RESETS]: n } : rest;
}

/** The same JSON, whatever the order of its keys. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * The progress to keep at start when localStorage holds `local` and the app's copy holds `kept` (null: none). No
 * clock decides it, since a device's clock can be set back; the order of saves on one device does:
 * - a side that is damaged gives way to one that is not (both damaged: localStorage stays as it is);
 * - Reset progress pressed while the copy was unread (`REPLACE_MARK`): localStorage replaces the copy, and its count
 *   is raised above the copy's, so that the reset stays the newer;
 * - progress saved while the copy was unread (`MERGE_MARK`): merged with the copy's, whatever the counts. The game
 *   could not know them, and nothing the player won is lost;
 * - otherwise the side reset more often is newer, and wins whole: what the other holds is from before that reset;
 * - with the same count, each level's best stars from either side, every guide seen in either, the earlier first
 *   win and the later rating request (`mergeProgressText`). Stars only ever go up between resets, so the best of
 *   each is the newer, and a last save that one store lost while the other kept it comes back.
 * Returns `local` itself when the result holds the same as it, so that nothing is rewritten for no change.
 * Exported for tests.
 */
export function newerProgressText(local: string, kept: string | null): string {
  const a = parseObject(local);
  const b = kept === null ? null : parseObject(kept);
  let next: string;
  if (!a) next = b ? (kept as string) : local;
  else if (!b) next = JSON.stringify(marksOff(a));
  else if (a[REPLACE_MARK] === true) next = JSON.stringify(withResets(marksOff(a), Math.max(resetsOf(a), resetsOf(b) + 1)));
  else if (a[MERGE_MARK] === true) next = mergeProgressText(local, kept as string);
  else if (resetsOf(a) > resetsOf(b)) next = local;
  else if (resetsOf(b) > resetsOf(a)) next = kept as string;
  else next = mergeProgressText(local, kept as string);
  return next !== local && a && sameJson(parseObject(next), a) ? local : next;
}

const starsOf = (v: Record<string, unknown>): Record<string, number> => {
  const s = v.stars;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return {};
  return Object.fromEntries(Object.entries(s as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])));
};
const listOf = (x: unknown): string[] => (Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string') : []);

/**
 * Two stored progresses brought together: each level's best stars of the two, every guide seen in either, the
 * earlier first win, the later rating request, and the higher count of resets. No mark. Used for progress saved
 * while the copy was unread (`local`, marked) with the copy's (`kept`), for two copies reset as often, and for a
 * save from older progress (progress.ts). Exported for tests.
 */
export function mergeProgressText(local: string, kept: string): string {
  const a = parseObject(local);
  const b = parseObject(kept);
  if (!a) return kept;
  if (!b) return withoutMarks(local);
  const mine = marksOff(a);
  const theirs = marksOff(b);
  const stars = { ...starsOf(theirs) };
  for (const [id, n] of Object.entries(starsOf(mine))) stars[id] = Math.max(stars[id] ?? 0, n);
  const merged: Record<string, unknown> = withResets({ ...theirs, ...mine, stars }, Math.max(resetsOf(a), resetsOf(b)));
  const guides = [...new Set([...listOf(b.guidesSeen), ...listOf(mine.guidesSeen)])];
  if (guides.length) merged.guidesSeen = guides;
  const wins = [b.firstWin, mine.firstWin].filter((d): d is string => typeof d === 'string').sort();
  if (wins.length) merged.firstWin = wins[0];
  const asked = [b.ratingAsked, mine.ratingAsked].filter((r): r is { day: string; solved: number } => !!r && typeof r === 'object' && typeof (r as { day?: unknown }).day === 'string');
  if (asked.length) merged.ratingAsked = asked.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0))[asked.length - 1];
  return JSON.stringify(merged);
}
