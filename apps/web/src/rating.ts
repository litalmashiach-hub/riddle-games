import { loadProgress, recordStars, saveProgress, type Progress } from '@riddle/engine';
import { ASK_FOR_RATING } from './about/appInfo';
import { APP_SHELL } from './appShell';

/**
 * Apple's own request for an App Store rating, in the iPhone and iPad app only. See docs/ios-app.md, "Asking for a
 * rating", for the why of each part of the rule.
 *
 * When. Over the win card, a moment after it has come up, and only when all of these hold:
 * - the riddle just solved was solved for the first time (a replay shows nothing new);
 * - it makes at least `firstAfter` riddles solved in all;
 * - it is not the day of the first riddle ever solved here (the day is the device's own calendar day);
 * - the game has never asked, or it asked at least `daysApart` days ago and `moreSolved` riddles have been solved since;
 * - the card is still up and the game is in front when the moment comes. Never during a riddle, never on the map.
 * Apple's guidance (Human Interface Guidelines, "Ratings and reviews"): ask "when they complete a game level", not "on
 * first launch or during onboarding", not while "playing a game", and "allowing at least a week or two between
 * requests, prompting again after people demonstrate additional engagement". iOS itself then shows the card at most
 * three times in 365 days, and may show nothing at all. The game asks with no card of its own first: Apple's
 * guideline 5.6.1 allows only its own prompt.
 *
 * What is kept. Two dates, in the progress entry beside the stars (Progress.firstWin and Progress.ratingAsked), so
 * that Reset progress clears them with the stars, and the app's second copy keeps them as it keeps the stars. The
 * number of riddles solved is read from the stars. Nothing is sent: the request goes to iOS (RatingPlugin.swift),
 * and a rating, if the player gives one, goes from iOS to Apple. The privacy policy names both dates.
 *
 * Where. Only in the app build (`APP_SHELL`), only where Capacitor runs natively and the app's Rating plugin is
 * there, and only while ASK_FOR_RATING (about/appInfo.ts, the one switch) is on. The website build writes no date,
 * loads no plugin and never asks.
 */
export const RATING_RULE = { firstAfter: 5, moreSolved: 5, daysApart: 14, afterCardMs: 2000 } as const;

/** True when this build asks at all: the app, with the switch on. */
export const RATING_ON = APP_SHELL && ASK_FOR_RATING;

/** A day as YYYY-MM-DD on the device's own calendar. */
export function dayOf(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whole days from day `a` to day `b` (both YYYY-MM-DD); NaN if either is not a day. */
export function daysFrom(a: string, b: string): number {
  const ma = DAY.exec(a);
  const mb = DAY.exec(b);
  if (!ma || !mb) return NaN;
  const utc = (m: RegExpExecArray) => Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((utc(mb) - utc(ma)) / 86_400_000);
}

/** How many riddles have been solved: those with a star. */
export const solvedCount = (p: Progress) => Object.values(p.stars).filter((n) => n > 0).length;

/**
 * Pure. After a win has been recorded (`before`, then `after` = recordStars of it), on `day`: the progress with the
 * day of the first win noted if it was missing, and whether to ask for a rating over this win's card.
 */
export function afterWin(before: Progress, after: Progress, day: string): { progress: Progress; ask: boolean } {
  const progress = after.firstWin ? after : { ...after, firstWin: day };
  const solved = solvedCount(after);
  const firstWin = before.firstWin;
  const asked = before.ratingAsked;
  const ask =
    solved > solvedCount(before) &&
    solved >= RATING_RULE.firstAfter &&
    !!firstWin &&
    daysFrom(firstWin, day) >= 1 &&
    (!asked || (daysFrom(asked.day, day) >= RATING_RULE.daysApart && solved >= asked.solved + RATING_RULE.moreSolved));
  return { progress, ask };
}

/** Pure. The progress with this ask noted. */
export function withAsk(p: Progress, day: string): Progress {
  return { ...p, ratingAsked: { day, solved: solvedCount(p) } };
}

type RatingPlugin = { requestReview(): Promise<{ requested?: boolean } | undefined> };
/**
 * Held inside an object: Capacitor's plugin object answers every name, `then` too, so a promise that resolved to it
 * would call `Rating.then()` and fail with "not implemented".
 */
let plugin: Promise<{ rating: RatingPlugin } | null> | null = null;

/** The app's Rating plugin, or null where there is none (a browser, an older app without it). */
function ratingPlugin(): Promise<{ rating: RatingPlugin } | null> {
  plugin ??= import('@capacitor/core')
    .then(({ Capacitor, registerPlugin }) =>
      Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Rating') ? { rating: registerPlugin<RatingPlugin>('Rating') } : null,
    )
    .catch(() => null);
  return plugin;
}

/** The win card, as PlayScreen shows it after every solved riddle. */
const winCardShown = () => !!document.querySelector('[role="dialog"][aria-label="Solved!"]');

/**
 * Asks iOS for a rating `afterCardMs` after the win card has come up, if the player is still resting on it then: the
 * card is up, the game is in front, the address is still the level's, and nothing has been touched, pressed or
 * clicked since the card came (a tap on "Play again", "Next level" or "All levels" leaves the card, which can still
 * be fading out). Else it asks nothing, and the next new riddle solved may ask. Calls `asked` once the request has
 * gone to iOS.
 */
function askOverWinCard(asked: () => void) {
  const at = location.hash;
  let moved = false;
  const onMove = () => {
    moved = true;
  };
  const EVENTS = ['pointerdown', 'keydown', 'click'] as const;
  for (const e of EVENTS) document.addEventListener(e, onMove, true);
  const resting = () => !moved && winCardShown() && document.visibilityState === 'visible' && location.hash === at;
  setTimeout(() => {
    for (const e of EVENTS) document.removeEventListener(e, onMove, true);
    if (!resting()) return;
    void ratingPlugin()
      .then(async (found) => {
        if (!found || !resting()) return;
        const answer = await found.rating.requestReview();
        if (answer?.requested !== false) asked();
      })
      .catch(() => {});
  }, RATING_RULE.afterCardMs);
}

/** What a win kept at its move leaves for its card: the day it was won on, and whether to ask for a rating over the card. */
export interface KeptWin {
  day: string;
  ask: boolean;
}

/**
 * What App.tsx does at the winning move itself (PlayScreen's `onWon`), before the celebration and the win card:
 * the stars are saved on the device at once, and in the app the first win's day with them. So a game closed in
 * the celebration, as iOS may close an app in the background, keeps the win. `set` is React's state setter for
 * the progress. Returns what the card needs (`askOverCard`). A second call for the same win (after an Undo of it
 * and another winning move) changes nothing: a save keeps a level's best stars, and the riddle is already solved.
 */
export function keepWin(set: (next: (p: Progress) => Progress) => void, current: Progress, levelId: string, stars: number, now = new Date()): KeptWin {
  const day = dayOf(now);
  if (!RATING_ON) {
    // Saved now, not when React next draws: a save only adds to what is stored (progress.ts in the engine).
    recordStars(current, levelId, stars);
    set((p) => recordStars(p, levelId, stars));
    return { day, ask: false };
  }
  const won = recordStars(current, levelId, stars);
  const { progress, ask } = afterWin(current, won, day);
  if (progress !== won) saveProgress(progress);
  // What is now stored: a save only adds to it, so it also holds stars that came back from the app's copy after
  // `current` was drawn. The app reads this from the page (`held` in backup.ts in the engine), never from web storage
  // that fell back to an older entry meanwhile.
  set(() => loadProgress());
  return { day, ask };
}

/** What App.tsx does when the win card comes up for a win kept at its move: asks for a rating, if `keepWin` said to. */
export function askOverCard(set: (next: (p: Progress) => Progress) => void, kept: KeptWin) {
  if (!RATING_ON || !kept.ask) return;
  askOverWinCard(() =>
    set((p) => {
      const next = withAsk(p, kept.day);
      saveProgress(next);
      return next;
    }),
  );
}

/**
 * Both at once, for a win kept only when its card comes up: `keepWin`, then `askOverCard`. On the website, and with
 * the switch off, it is recordStars alone.
 */
export function recordWin(set: (next: (p: Progress) => Progress) => void, current: Progress, levelId: string, stars: number, now = new Date()) {
  askOverCard(set, keepWin(set, current, levelId, stars, now));
}
