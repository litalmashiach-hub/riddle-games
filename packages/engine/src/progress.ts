import { PROGRESS_BOOKKEEPING, RESETS, copyInUse, mergeProgressText, progressOnPageOnly, readLocalStorage, readStored, resetsIn, writeStored } from './backup';
import { clearLevelSave } from './levelSave';

/** Saved progress, kept in the browser's localStorage (and, in the app, a second copy: see backup.ts). */
export interface Progress {
  /** Best star count per level id. */
  stars: Record<string, number>;
  /**
   * Ids of the levels whose first-play guide has been shown, so it never shows again.
   * Kept in the same entry as the stars: resetting progress brings the guide back.
   */
  guidesSeen?: string[];
  /**
   * The app only (apps/web/src/rating.ts), for when to ask for an App Store rating: the day of the first riddle
   * solved, as YYYY-MM-DD on the device's own calendar. Kept here, beside the stars, so that Reset progress clears
   * it with them. The website never writes it.
   */
  firstWin?: string;
  /** The app only, with firstWin: the last time the game asked iOS for a rating, and how many riddles were solved then. */
  ratingAsked?: { day: string; solved: number };
}

const KEY = 'riddle-games:progress:v1';
/** What Reset progress stored on the website before it counted resets there: the launch version. */
const NOTHING = '{"stars":{}}';

export function loadProgress(): Progress {
  return storedProgress() ?? { stars: {} };
}

/** The progress stored now, or null when there is none to read: no entry, blocked storage, or an entry that isn't a JSON object. */
function storedProgress(): Progress | null {
  try {
    const v = JSON.parse(readStored(KEY) ?? 'null') as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    // The marks of a save made before the app's copy was read, the count of resets and the settled marks are the
    // storage's own business (backup.ts): every save keeps what is stored of them.
    const p = readProgress(v as Record<string, unknown>) as Progress & Record<string, unknown>;
    for (const k of PROGRESS_BOOKKEEPING) delete p[k];
    return p;
  } catch {
    return null;
  }
}

/**
 * A stored entry as progress. A damaged part is dropped alone, so that the rest is kept and the game still opens:
 * stars that aren't a map of level ids (a null there left a blank screen at every start) count as none, a level whose
 * count isn't a number above 0 counts as unsolved, and a count above 3 counts as 3. Every other field is kept as it
 * is: its readers check it (`hasSeenGuide`, rating.ts).
 */
function readProgress(v: Record<string, unknown>): Progress {
  const { stars, ...rest } = v;
  const kept: Record<string, number> = {};
  if (stars && typeof stars === 'object' && !Array.isArray(stars)) {
    for (const [id, n] of Object.entries(stars)) {
      const count = typeof n === 'string' ? Number(n) : n;
      if (typeof count === 'number' && Number.isFinite(count) && count >= 1) kept[id] = Math.min(3, Math.floor(count));
    }
  }
  return { stars: kept, ...rest } as Progress;
}

/**
 * Saves progress. A save only ever adds: a level's stars that are stored already are never lowered, and a guide
 * noted as seen stays seen, so that a screen holding older progress (one drawn before the app's copy came back,
 * backup.ts) can never write over newer stars. Only `resetSavedProgress` takes them away. All that `p` holds is
 * saved, so on the website `p` must come from what is stored now, or a reset made in another tab is undone (`latest`).
 */
export function saveProgress(p: Progress): void {
  const text = JSON.stringify(p);
  const stored = readStored(KEY);
  store(stored ? mergeProgressText(text, stored) : text);
}

/**
 * Stores progress, for a win, a guide or a reset. On the website it also looks after the save (`saveAgainIfLost`); the app has its copy.
 * A lost save leaves what localStorage itself had before it. Where the page still holds an earlier save that was refused, that is
 * older than what the game reads (`readStored`). A save that is refused can't be lost so: the page holds it, and the next one takes it along.
 */
function store(text: string, opts?: { replacesCopy: boolean }): void {
  const before = readLocalStorage(KEY);
  writeStored(KEY, text, opts);
  if (!copyInUse() && !progressOnPageOnly()) saveAgainIfLost(before, text);
}

/**
 * The website only. WebKit writes a save to the disk half a second after the page made it. If its storage process ends
 * before that, what is stored goes back to what it was before the save, and nothing tells the page. So the page looks
 * a second after a save, and again a second after that. One look isn't enough: a page that slept and has just woken
 * can still read its own save, until it hears that the process ended meanwhile. A page that slept looks when it wakes,
 * and always once more. If exactly the older progress is stored again, it saves once more, and starts again with two
 * looks. Anything else was stored since, perhaps by another tab, and stays.
 *
 * The same text nearly always means a lost save, also when a player was in another tab while this page slept: between
 * two resets progress only grows, and a reset made there has raised the count that is stored with it (`RESETS`). It
 * means something else, and a star that was erased comes back, in three rare cases:
 * - that reset was itself lost with the storage process, so the stars it erased from the storage are back already;
 * - that tab still runs a version that doesn't count resets, and the same progress was made again there;
 * - nothing was stored before this save, and the browser's storage was cleared after it with the game open.
 *
 * Two saves are left alone:
 * - one made onto the launch version's reset, which has no count, so that a second one can't be told from the first;
 * - a reset, once a look comes late, over two seconds after the save or the look before it: a level solved again
 *   elsewhere with no more stars than before stores nothing, and would be erased with the rest. So a reset that was
 *   lost while the page slept that long stays undone.
 *
 * A win stays lost if the page is closed or discarded before it could look, or if another tab stored something else
 * before that.
 */
function saveAgainIfLost(before: string | null, saved: string, looked = false): void {
  if (before === saved || before === NOTHING) return;
  const at = Date.now();
  setTimeout(() => {
    const late = Date.now() - at > 2000;
    if (late && resetsIn(saved) !== resetsIn(before)) return;
    if (readStored(KEY) === before) {
      writeStored(KEY, saved);
      // Not where the browser takes no save at all: that would go on for as long as the page is open.
      if (readStored(KEY) === saved) saveAgainIfLost(before, saved);
    } else if (late || !looked) {
      saveAgainIfLost(before, saved, true);
    }
  }, 1000);
}

/**
 * Reset progress: no stars, and the guides show again. This replaces the stars in the app's copy too, also when
 * the copy has not been read back yet: it is never merged with them (backup.ts). The settings are kept apart, and stay.
 * The stored progress counts the reset (`RESETS` in backup.ts). In the app, the start can then tell the reset from an
 * older copy of the stars, whichever of the two stores missed it; on the website, a page can tell it from a save of its
 * own that was lost (`saveAgainIfLost`).
 */
export function resetSavedProgress(): Progress {
  const empty: Progress = { stars: {} };
  store(JSON.stringify({ ...empty, [RESETS]: resetsIn(readStored(KEY)) + 1 }), { replacesCopy: true });
  return empty;
}

/**
 * What a win or a guide is added to; the save then joins it with what is stored (`saveProgress`).
 * - On the website, the progress stored now, not `p`, the progress on the page. The game can be open in two tabs, and
 *   an older tab's page still holds the stars from before a Reset progress made in the other: saved with its next win,
 *   they all came back. The page's progress counts only when none can be read, as after the browser cleared its storage
 *   with the game open: a reset stores progress with no stars, never nothing.
 * - In the app, the page's own progress. There is one window, so no other tab's reset can be missed, but the web
 *   view's storage can go back to an older entry while the game is open: when WebKit's storage process ends before the
 *   last saves reached the disk, which on a full device they never do. The page then holds the wins made since, and
 *   saving without them would take them out of the app's second copy too. For the same reason all that the app reads
 *   again after its start is what it last saved, kept on the page (`held` in backup.ts).
 * On the website, a save lost so is made again within two seconds, or when the page wakes (`saveAgainIfLost`, with the
 * few that it leaves alone). One that isn't, as when the page was closed before that, stays lost.
 */
const latest = (p: Progress): Progress => (copyInUse() ? p : (storedProgress() ?? p));

/**
 * Keeps a win's stars if they are the level's best. Returns the progress to show; on the website, with what another tab saved.
 *
 * On the website, when the browser refuses the save for want of room, the unfinished level's moves make room for the
 * stars, and the save is tried once more. The win clears those moves in any case, a moment later (`keepLevelSaved` in
 * levelSave.ts), so nothing is lost by it. If that is refused too, the page alone holds the win, and the win card says
 * so (`progressOnPageOnly`).
 */
export function recordStars(p: Progress, levelId: string, stars: number): Progress {
  const now = latest(p);
  if (stars <= (now.stars[levelId] ?? 0)) return now;
  const next = { ...now, stars: { ...now.stars, [levelId]: stars } };
  saveProgress(next);
  if (progressOnPageOnly()) {
    clearLevelSave();
    saveProgress(next);
  }
  return next;
}

export function hasSeenGuide(p: Progress, levelId: string): boolean {
  return Array.isArray(p.guidesSeen) && p.guidesSeen.includes(levelId);
}

/** Notes that a level's first-play guide has been shown, and saves it. */
export function markGuideSeen(p: Progress, levelId: string): Progress {
  if (hasSeenGuide(p, levelId)) return p;
  const now = latest(p);
  if (hasSeenGuide(now, levelId)) return now;
  const next = { ...now, guidesSeen: [...(Array.isArray(now.guidesSeen) ? now.guidesSeen : []), levelId] };
  saveProgress(next);
  return next;
}
