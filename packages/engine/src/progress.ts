import { readStored, writeStored } from './backup';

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
    if (raw) return readProgress(JSON.parse(raw));
  } catch {
    /* private mode, blocked storage or an entry that isn't JSON: start fresh */
  }
  return { stars: {} };
}

/**
 * A stored entry as progress. A damaged part is dropped alone, so that the rest is kept and the game still opens:
 * stars that aren't a map of level ids (a null there left a blank screen at every start) count as none, a level whose
 * count isn't a number above 0 counts as unsolved, and a count above 3 counts as 3. Every other field is kept as it
 * is: its readers check it (`hasSeenGuide`, rating.ts).
 */
function readProgress(v: unknown): Progress {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { stars: {} };
  const { stars, ...rest } = v as Record<string, unknown>;
  const kept: Record<string, number> = {};
  if (stars && typeof stars === 'object' && !Array.isArray(stars)) {
    for (const [id, n] of Object.entries(stars)) {
      const count = typeof n === 'string' ? Number(n) : n;
      if (typeof count === 'number' && Number.isFinite(count) && count >= 1) kept[id] = Math.min(3, Math.floor(count));
    }
  }
  return { stars: kept, ...rest } as Progress;
}

export function saveProgress(p: Progress): void {
  writeStored(KEY, JSON.stringify(p));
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
