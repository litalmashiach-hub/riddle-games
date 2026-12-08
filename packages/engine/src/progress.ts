import { MERGE_MARK, mergeProgressText, readStored, writeStored } from './backup';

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

export function loadProgress(): Progress {
  try {
    const raw = readStored(KEY);
    if (raw) {
      // The mark of a save made before the app's copy was read is the storage's own business (backup.ts).
      const { [MERGE_MARK]: _mark, ...p } = JSON.parse(raw) as Progress & { [MERGE_MARK]?: unknown };
      return { ...p, stars: p.stars ?? {} };
    }
  } catch {
    /* private mode or blocked storage: start fresh */
  }
  return { stars: {} };
}

/**
 * Saves progress. A save only ever adds: a level's stars that are stored already are never lowered, and a guide
 * noted as seen stays seen, so that a screen holding older progress (one drawn before the app's copy came back,
 * backup.ts) can never write over newer stars. Only `resetSavedProgress` takes them away.
 */
export function saveProgress(p: Progress): void {
  const text = JSON.stringify(p);
  const stored = readStored(KEY);
  writeStored(KEY, stored ? mergeProgressText(text, stored) : text);
}

/**
 * Reset progress: no stars, and the guides show again. This replaces the stars in the app's copy too, also when
 * the copy has not been read back yet: it is never merged with them (backup.ts). The settings are kept apart, and stay.
 */
export function resetSavedProgress(): Progress {
  const empty: Progress = { stars: {} };
  writeStored(KEY, JSON.stringify(empty), { replacesCopy: true });
  return empty;
}

export function recordStars(p: Progress, levelId: string, stars: number): Progress {
  const prev = p.stars[levelId] ?? 0;
  if (stars <= prev) return p;
  const next = { ...p, stars: { ...p.stars, [levelId]: stars } };
  saveProgress(next);
  return next;
}

export function hasSeenGuide(p: Progress, levelId: string): boolean {
  return Array.isArray(p.guidesSeen) && p.guidesSeen.includes(levelId);
}

/** Notes that a level's first-play guide has been shown, and saves it. */
export function markGuideSeen(p: Progress, levelId: string): Progress {
  if (hasSeenGuide(p, levelId)) return p;
  const next = { ...p, guidesSeen: [...(Array.isArray(p.guidesSeen) ? p.guidesSeen : []), levelId] };
  saveProgress(next);
  return next;
}
