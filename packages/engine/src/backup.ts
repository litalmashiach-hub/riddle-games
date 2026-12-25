/**
 * A second copy of what the game keeps on the device, for the native app.
 *
 * The game keeps its stars, its three settings and the moves of a level left unfinished in the web page's localStorage. Inside the iPhone and iPad app that
 * is the web view's storage, which iOS may reclaim when the device runs low on space (Capacitor's storage guide
 * says so). So the app also keeps every saved entry in its own settings store, puts an entry back into
 * localStorage at start when it is missing there, and settles one that both hold differently (`reconcileStored`,
 * from apps/web/src/backup.ts).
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
/**
 * The one-time name (`MARK_ID`) that a mark put on progress in this run carries: a fresh one for a mark that this
 * run calls for, the stored one for a mark kept from before a quit, and none for a mark stored by a version that
 * gave none.
 */
let progressMarkId: string | null = null;

const PROGRESS_KEY: StoredKey = 'riddle-games:progress:v1';
const SETTINGS_KEY: StoredKey = 'riddle-games:settings:v1';
const LEVEL_KEY: StoredKey = 'riddle-games:level:v1';
/**
 * Put in an unfinished level's save, beside its moves, when it was saved while the app's copy of it had not been
 * read: the copy can't have it, so the copy is older than this save, never newer (`reconcileStored`). It stays on
 * the device until a read of the copy has answered, also across a quit. The level save's reader ignores it, as
 * every version of the game does with a field it doesn't know.
 */
export const LEVEL_HELD_MARK = 'heldFromCopy';
/**
 * The same mark, put in the settings when they were saved while the app's copy of them had not been read, for the
 * same reason: the copy can't have them, so they win over it at the read (`newerStoredText`). The settings' reader
 * (fx/src/settings.ts) reads only its three fields, in every version of the game, and ignores it.
 */
export const SETTINGS_HELD_MARK = LEVEL_HELD_MARK;
/**
 * A level save cleared (by a win, a restart or a way out of the level) while the app's copy of it had not been
 * read: the mark alone, in place of the empty entry. The copy may still hold the moves before it, and must not
 * bring them back at the read. Every version's reader of the level save drops it, as a save of no format, and the
 * read stores the empty entry in its place.
 */
export const HELD_CLEARED = JSON.stringify({ [LEVEL_HELD_MARK]: true });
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
 * Kept in the stored progress, beside the stars: how many times Reset progress has been pressed.
 * In the app it orders the two copies without a clock: the copy reset more often holds the newer progress, whatever
 * the other holds. On the website it tells a reset in another tab from a save that the browser lost
 * (`saveAgainIfLost` in progress.ts). Left out while it is 0, so a player who never reset stores exactly what they did.
 * `loadProgress` leaves it out: the game never sees it, and every save keeps the count stored.
 */
export const RESETS = 'resets';
/**
 * Put beside either mark: a one-time name for it, made when the mark is first put on. The read that brings the
 * copies together lists it as settled (`SETTLED`), in both stores.
 */
export const MARK_ID = 'markId';
/**
 * Kept in the stored progress, beside the stars, in the app only: the names of the last marks that a read of the
 * copy has brought together, in both stores, and kept by every save. If web storage later loses the read's save
 * and the ones after it, an old marked save comes back; its mark is then settled already, and it is read as a
 * plain save, so that it can't undo a later reset or drop newer stars from the copy. `loadProgress` leaves it out.
 */
export const SETTLED = 'settledMarks';
/** How many settled names the stored progress keeps, the newest last. */
const SETTLED_KEEP = 16;
/** Every field of the stored progress that is the storage's own business, and never the game's. */
export const PROGRESS_BOOKKEEPING = [MERGE_MARK, REPLACE_MARK, MARK_ID, RESETS, SETTLED] as const;

/** A new one-time name for a mark. Only needs to differ from every other made on this device. */
function newMarkId(): string {
  const bytes = new Uint8Array(8);
  try {
    globalThis.crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Set (or, with null, drop) the second copy. Only the app does this. */
export function setBackup(b: Backup | null): void {
  backup = b;
  if (!b) held.clear();
}

/**
 * Entries held on the page, so that the game reads what it last saved, or what the start put back from the second copy,
 * and not an older entry or none:
 * - everywhere, one that localStorage refused to take (a full device: WebKit throws QuotaExceededError). Without this, a
 *   start that could not put the copy's stars back into a full localStorage showed none, and the next save wrote that
 *   lesser progress over the copy's stars;
 * - in the app, every one, from the start on (`holdBackupUntilRead`). The web view's storage can fall back to an older
 *   entry, or to none, while the game is open: when WebKit's storage process ends before the last saves reached the
 *   disk. Read back then, it took the stars won since out of both stores with the next win, or brought the stars
 *   erased by Reset progress back into both. There is one window, so nothing else writes these entries meanwhile. On
 *   the website another tab does, so there localStorage is always read.
 * An entry is held as it was meant for localStorage, marks and all, so that the start's read of the copy
 * (`reconcileStored`) settles it as it would the stored one.
 */
const held = new Map<StoredKey, string>();

/** After localStorage took an entry: the app goes on holding it, the website reads localStorage again. */
function taken(key: StoredKey, text: string): void {
  if (copyInUse()) held.set(key, text);
  else held.delete(key);
}

/**
 * Called once at the app's start, before the first screen and before any save: from now on, a save of an entry
 * goes to the copy only once the copy of that entry has been read back (`reconcileStored`). So a start that
 * stops waiting for a slow read never writes over the copy with less than it holds.
 */
export function holdBackupUntilRead(local: { getItem(key: string): string | null } = localStorage): void {
  held.clear();
  for (const key of STORED_KEYS) {
    unread.add(key);
    const text = readLocal(local, key);
    if (text !== null) held.set(key, text);
  }
  const progress = readLocal(local, PROGRESS_KEY);
  replaceProgressOnRead = progress !== null && hasMark(progress, REPLACE_MARK);
  mergeProgressOnRead = !replaceProgressOnRead && (progress === null || hasMark(progress, MERGE_MARK));
  // A mark kept from before a quit keeps its name, so that the read can tell whether it was settled already.
  progressMarkId = progress === null ? newMarkId() : replaceProgressOnRead || mergeProgressOnRead ? markIdOf(parseObject(progress)) : null;
}

/** Whether a second copy is in use in this run: one is set, or the start is still reading it. Never on the website. */
export function copyInUse(): boolean {
  return backup !== null || unread.size > 0;
}

/**
 * The app has no copy to read after all (no native shell, or no Preferences plugin): the hold ends, and a mark
 * put on the progress, the settings or the level save meanwhile is taken off. Nothing is copied.
 */
export function endHoldWithoutCopy(local: { getItem(key: string): string | null; setItem(key: string, value: string): void } = localStorage): void {
  unread.clear();
  mergeProgressOnRead = false;
  replaceProgressOnRead = false;
  progressMarkId = null;
  try {
    const progress = readLocal(local, PROGRESS_KEY);
    if (progress !== null && hasAnyMark(progress)) putLocal(local, PROGRESS_KEY, withoutMarks(progress));
    for (const key of [SETTINGS_KEY, LEVEL_KEY]) {
      const text = readLocal(local, key);
      if (text && hasMark(text, LEVEL_HELD_MARK)) putLocal(local, key, newerStoredText(key, text, null));
    }
    // What localStorage has is read from there again, as on the website.
    for (const [key, text] of [...held]) if (local.getItem(key) === text) held.delete(key);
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
    // It keeps every mark already settled, also through Reset progress, which stores nothing else.
    text = withSettledFrom(text, readStoredQuietly(key));
    if (unread.has(key)) {
      if (opts.replacesCopy) {
        // A reset pressed now is newer than anything the copy holds: a fresh mark, never one settled before. The
        // mark it takes the place of is settled by this save: should web storage lose it and fall back to an
        // earlier save with the old mark, a read that has listed it in the copy reads that save as a plain one.
        const v = progressMarkId === null ? null : parseObject(text);
        if (v) text = JSON.stringify(withSettled(v, settledUnion(settledOf(v), [progressMarkId as string])));
        mergeProgressOnRead = false;
        replaceProgressOnRead = true;
        progressMarkId = newMarkId();
      }
      if (replaceProgressOnRead) text = withMark(text, REPLACE_MARK, progressMarkId);
      else if (mergeProgressOnRead) text = withMark(text, MERGE_MARK, progressMarkId);
    }
  } else if (unread.has(key)) {
    // The settings or a level save, saved while the copy is unread: marked, so that the read keeps them over the
    // copy (`newerStoredText`). A cleared level save carries the mark alone (`HELD_CLEARED`), which the level
    // save's reader drops as a save of no format, as it does an empty entry.
    text = key === LEVEL_KEY && text === '' ? HELD_CLEARED : withMark(text, LEVEL_HELD_MARK, null);
  }
  try {
    localStorage.setItem(key, text);
    taken(key, text);
  } catch {
    /* private mode or a full device: the page holds it for this visit, and the second copy below still keeps it */
    held.set(key, text);
  }
  if (unread.has(key)) return;
  try {
    backup?.set(key, text);
  } catch {
    /* ignore */
  }
}

/** Reads an entry: one held on the page (`held`), else from localStorage. The game reads only this; the second copy is read back once, at start. */
export function readStored(key: StoredKey): string | null {
  return held.get(key) ?? readLocalStorage(key);
}

/** What localStorage itself has, whatever the page holds: null for no entry, or where it can't be read. */
export function readLocalStorage(key: StoredKey): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Whether the page alone holds the progress it shows: localStorage refused the last save of it (a full device, or
 * storage blocked in the browser's settings), and there is no second copy. It is gone once the page is closed. Never
 * in the app, whose copy takes the save. False again once a save has been taken.
 */
export function progressOnPageOnly(): boolean {
  return !copyInUse() && held.has(PROGRESS_KEY);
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
 * - the settings and an unfinished level's save held in both but differently go by the copy (`newerStoredText`),
 *   which is written in the same call as localStorage and reaches the device at once, while the web view's storage
 *   can lag: unless localStorage holds a save made while the copy was unread (`LEVEL_HELD_MARK`), which the copy
 *   can't have, and which wins;
 * - an entry in localStorage that the second copy lacks (an install from before the second copy), or that won over
 *   it, is copied to it.
 * Why the two can differ: every save writes both, but in the app the web view's storage reaches the device a moment
 * after the page writes it, so an app ended within that moment (a swipe-away, or iOS ending it) can come back with
 * localStorage one save behind, while the app's copy kept the save. Taken from a simulator: closes made up to about
 * 255 ms after a save came back without it in localStorage, and with it in the copy.
 * Only once an entry's copy has been read are saves of it copied again. A read that fails leaves the copy of that
 * entry alone for the rest of the run, and its marks for the next start. Resolves with the keys that were put back.
 * Never rejects.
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
        // An entry localStorage refused this visit (a full device) is the one the game has: compared with the copy
        // in place of the older one localStorage kept, so that a save made while the read was out isn't dropped.
        const local = readLocal(sides.local, key);
        let next = local;
        if (local === null) {
          if (kept !== null) {
            next = kept;
            restored.push(key);
          }
        } else if (key === PROGRESS_KEY) {
          next = newerProgressText(local, kept);
        } else {
          next = newerStoredText(key, local, kept);
        }
        if (next !== local && next !== null) {
          putLocal(sides.local, key, next);
          changes++;
        }
        // From here on, saves of this entry go to the copy too.
        unread.delete(key);
        if (key === PROGRESS_KEY) {
          mergeProgressOnRead = replaceProgressOnRead = false;
          progressMarkId = null;
        }
        if (next !== local) for (const l of [...listeners]) l(key);
        if (next !== null && next !== kept) {
          try {
            await sides.set(key, next);
          } catch (e) {
            // A save held from the copy won over it, but the copy didn't take it: localStorage keeps its mark (unless
            // the game saved this entry again meanwhile), and saves of the entry are held again for the rest of the
            // run, so that the next start keeps them over the copy, as it would have before this read.
            if (local !== null && next !== local && key !== PROGRESS_KEY && hasMark(local, LEVEL_HELD_MARK)) {
              unread.add(key);
              if (readLocal(sides.local, key) === next) putLocal(sides.local, key, local);
            }
            throw e;
          }
        }
      } catch {
        /* one entry that can't be read or written doesn't stop the other */
      }
    }),
  );
  return restored;
}

/** Reads an entry at start: one held on the page (`held`), else from `local`. */
function readLocal(local: { getItem(key: string): string | null }, key: StoredKey): string | null {
  const kept = held.get(key);
  if (kept !== undefined) return kept;
  try {
    return local.getItem(key);
  } catch {
    return null; /* blocked storage counts as missing */
  }
}

/** Puts an entry into localStorage at start; on a full device the page holds it, as `writeStored` does. */
function putLocal(local: { setItem(key: string, value: string): void }, key: StoredKey, text: string): void {
  try {
    local.setItem(key, text);
    taken(key, text);
  } catch {
    held.set(key, text);
  }
}

/**
 * The settings or an unfinished level's save to keep at start when localStorage holds `local` and the app's copy
 * holds `kept` (null: none). Every save writes localStorage and, in the same call, the copy, so the two differ only
 * when one of them missed a write. Which one did is told by what they hold, never by a clock:
 * - localStorage holds a save made while the copy was unread (`LEVEL_HELD_MARK`): the copy can't have it, so
 *   localStorage wins, without the mark (a cleared level save held so, `HELD_CLEARED`, is stored as cleared). That
 *   is a start that drew before its read of the copy answered, or one whose read never answered, kept across a quit;
 * - else the copy wins wherever it has the entry: it lands at once, while the web view's storage can come back one
 *   save behind (a move closed 255 ms after it was made came back one move short in the simulator, and a level won,
 *   restarted or left just before the app was ended came back with its moves). A copy that isn't a stored object
 *   (nor, for the level save, its cleared entry) is damaged, and gives way;
 * - with no copy of the entry (an install from before the copy), localStorage, which is then copied to it.
 * What this can't tell:
 * - a save whose write to the copy failed, or that the app was ended before it reached the copy (one bridge message,
 *   much sooner than the web view stores), when localStorage kept it: the copy's older one wins;
 * - a marked save that comes back after it was settled: if the web view's storage loses the read's own write that
 *   took the mark off, and the saves after it, the old marked save wins over the copy's newer one. Progress guards
 *   against this with its marks' names (`MARK_ID`, `SETTLED`); these two keep no such list. It takes a read slower
 *   than the start's wait (a second), then a save and a close within the web view's lag after it.
 * Returns `local` itself when nothing changes. Exported for tests.
 */
export function newerStoredText(key: StoredKey, local: string, kept: string | null): string {
  const v = local === '' ? null : parseObject(local);
  if (v && v[LEVEL_HELD_MARK] === true) {
    const { [LEVEL_HELD_MARK]: _held, ...rest } = v;
    return key === LEVEL_KEY && Object.keys(rest).length === 0 ? '' : JSON.stringify(rest);
  }
  if (kept === null || kept === local) return local;
  if (!(key === LEVEL_KEY && kept === '') && !parseObject(kept)) return local;
  return kept;
}

/** `newerStoredText` for the unfinished level's save. Exported for tests. */
export function newerLevelSaveText(local: string, kept: string | null): string {
  return newerStoredText(LEVEL_KEY, local, kept);
}

/** True when an entry is missing from localStorage, so that the start must first ask the second copy. */
export function anyStoredMissing(local: { getItem(key: string): string | null } = localStorage): boolean {
  try {
    return STORED_KEYS.some((k) => readLocal(local, k) === null);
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
  return !!v && (MERGE_MARK in v || REPLACE_MARK in v || MARK_ID in v);
}

function withMark(text: string, mark: string, id: string | null): string {
  const v = parseObject(text);
  return v ? JSON.stringify({ ...v, [mark]: true, ...(id ? { [MARK_ID]: id } : {}) }) : text;
}

/** The stored progress without either mark or its name: what is stored once the copy has been read. */
function marksOff(v: Record<string, unknown>): Record<string, unknown> {
  const { [MERGE_MARK]: _merge, [REPLACE_MARK]: _replace, [MARK_ID]: _id, ...rest } = v;
  return rest;
}

function isMarked(v: Record<string, unknown>): boolean {
  return v[MERGE_MARK] === true || v[REPLACE_MARK] === true;
}

/** A mark's name; null when it has none (a save from a version that gave none). */
function markIdOf(v: Record<string, unknown> | null): string | null {
  const id = v?.[MARK_ID];
  return typeof id === 'string' && id.length > 0 && id.length <= 64 ? id : null;
}

/** The names of the settled marks in stored progress, the newest last. One that is missing or damaged: none. */
function settledOf(v: Record<string, unknown> | null): string[] {
  const list = v?.[SETTLED];
  return Array.isArray(list) ? list.filter((i): i is string => typeof i === 'string' && i.length > 0 && i.length <= 64) : [];
}

/** Both lists of settled names in one, each once, the newest last, at most `SETTLED_KEEP`. */
function settledUnion(...lists: string[][]): string[] {
  const all: string[] = [];
  for (const list of lists) for (const id of list) if (!all.includes(id)) all.push(id);
  return all.slice(-SETTLED_KEEP);
}

/** Sets the list of settled names, leaving it out when it is empty. */
function withSettled(v: Record<string, unknown>, list: string[]): Record<string, unknown> {
  const { [SETTLED]: _s, ...rest } = v;
  return list.length ? { ...rest, [SETTLED]: list } : rest;
}

/** `text` keeping also the settled names of `stored`. Unchanged when it has them all already. */
function withSettledFrom(text: string, stored: string | null): string {
  const extra = stored === null ? [] : settledOf(parseObject(stored));
  if (!extra.length) return text;
  const v = parseObject(text);
  if (!v) return text;
  const mine = settledOf(v);
  if (extra.every((id) => mine.includes(id))) return text;
  return JSON.stringify(withSettled(v, settledUnion(extra, mine)));
}

function readStoredQuietly(key: StoredKey): string | null {
  try {
    return readLocal(localStorage, key);
  } catch {
    return null;
  }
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
  const a0 = parseObject(local);
  const b = kept === null ? null : parseObject(kept);
  if (!a0) return b ? (kept as string) : local;
  // This read settles the mark that localStorage carries: its name goes on the settled list of both stores.
  const id = isMarked(a0) ? markIdOf(a0) : null;
  const settled = settledUnion(settledOf(b), settledOf(a0), id ? [id] : []);
  // A mark that a read has settled already came back with an old save that web storage fell back to: it is a
  // plain save now, ordered by its count like any other.
  const stale = id !== null && (settledOf(b).includes(id) || settledOf(a0).includes(id));
  const a = stale ? marksOff(a0) : a0;
  const aText = stale ? JSON.stringify(a) : local;
  let v: Record<string, unknown>;
  if (!b) v = marksOff(a);
  else if (a[REPLACE_MARK] === true) v = withResets(marksOff(a), Math.max(resetsOf(a), resetsOf(b) + 1));
  else if (a[MERGE_MARK] === true) v = parseObject(mergeProgressText(aText, kept as string)) as Record<string, unknown>;
  else if (resetsOf(a) > resetsOf(b)) v = a;
  else if (resetsOf(b) > resetsOf(a)) v = b;
  else v = parseObject(mergeProgressText(aText, kept as string)) as Record<string, unknown>;
  v = withSettled(v, settled);
  if (sameJson(v, a0)) return local;
  if (b && sameJson(v, b)) return kept as string;
  return JSON.stringify(v);
}

/**
 * A level's stored star count, as the merge reads it: a number as it is, as before. A count saved as text (the game
 * never writes one) is read as its number if that is a whole star count, 1 to 3, as loading reads it (progress.ts);
 * any other text is dropped, so the other store's count for that level stands. Up to the first update, every text
 * count was dropped here: with the same "3" in both stores, the start's merge wrote the level as unsolved.
 */
function starCountOf(n: unknown): number | null {
  if (typeof n === 'number') return Number.isFinite(n) ? n : null;
  if (typeof n !== 'string' || n.trim() === '') return null;
  const count = Number(n);
  return Number.isInteger(count) && count >= 1 && count <= 3 ? count : null;
}

const starsOf = (v: Record<string, unknown>): Record<string, number> => {
  const s = v.stars;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return {};
  const kept: Record<string, number> = {};
  for (const [id, n] of Object.entries(s as Record<string, unknown>)) {
    const count = starCountOf(n);
    if (count !== null) kept[id] = count;
  }
  return kept;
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
  const merged: Record<string, unknown> = withSettled(
    withResets({ ...theirs, ...mine, stars }, Math.max(resetsOf(a), resetsOf(b))),
    settledUnion(settledOf(b), settledOf(a)),
  );
  const guides = [...new Set([...listOf(b.guidesSeen), ...listOf(mine.guidesSeen)])];
  if (guides.length) merged.guidesSeen = guides;
  const wins = [b.firstWin, mine.firstWin].filter((d): d is string => typeof d === 'string').sort();
  if (wins.length) merged.firstWin = wins[0];
  const asked = [b.ratingAsked, mine.ratingAsked].filter((r): r is { day: string; solved: number } => !!r && typeof r === 'object' && typeof (r as { day?: unknown }).day === 'string');
  if (asked.length) merged.ratingAsked = asked.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0))[asked.length - 1];
  return JSON.stringify(merged);
}
