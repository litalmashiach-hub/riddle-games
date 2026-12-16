import type { LevelEntry } from './levels';

/*
 * Loading on demand (docs/level-loading.md). The game's first script holds the map, the About screen and what
 * they share. Two more kinds of file come when they are needed:
 *
 * - the play screen, once: the 3D layer (three.js and its React binding) and what every level is drawn with;
 * - each level's own code, when the level is opened (levels.ts).
 *
 * All of them are files of the build itself, fetched from where the game was loaded: from the app's own
 * bundle in the iPhone and iPad app, from the same address on the website. Nothing here reaches another host.
 */

type PlayScreenModule = typeof import('./screens/PlayScreen');
let playScreen: PlayScreenModule['PlayScreen'] | undefined;
let playScreenLoading: Promise<PlayScreenModule['PlayScreen']> | undefined;

/** The play screen, once its code is here. Calls share one load; a load that failed is forgotten, and the next call tries anew. */
export function loadPlayScreen(): Promise<PlayScreenModule['PlayScreen']> {
  return (playScreenLoading ??= import('./screens/PlayScreen').then(
    (m) => (playScreen = m.PlayScreen),
    (e) => {
      playScreenLoading = undefined;
      throw e;
    },
  ));
}

/** The play screen if its code is already here, else undefined. Never starts a load. */
export const playScreenLoaded = () => playScreen;

type EndlessModule = typeof import('./endless/EndlessJugs');
let endless: EndlessModule['EndlessJugs'] | undefined;
let endlessLoading: Promise<EndlessModule['EndlessJugs']> | undefined;

/**
 * Endless Jugs, once its code is here: with it come the play screen and level 3, whose scene it plays in.
 * Calls share one load; a load that failed is forgotten.
 */
export function loadEndless(): Promise<EndlessModule['EndlessJugs']> {
  return (endlessLoading ??= import('./endless/EndlessJugs').then(
    (m) => (endless = m.EndlessJugs),
    (e) => {
      endlessLoading = undefined;
      throw e;
    },
  ));
}

/** Endless Jugs if its code is already here, else undefined. Never starts a load. */
export const endlessLoaded = () => endless;

/** As `preloadLevel`, for Endless Jugs: when its card is touched, and when it is opened. */
export function preloadEndless(): void {
  void loadEndless().catch(() => {});
}

/**
 * Starts fetching all that opening this level needs, and says nothing if it fails: whoever opens the level asks
 * again, and is told (screens/LevelGate.tsx). Cheap to call again, so it is called wherever a level is likely
 * to be opened next: when its card is touched, and when the level before it is won.
 */
export function preloadLevel(entry: LevelEntry | undefined): void {
  if (!entry?.level) return;
  void loadPlayScreen().catch(() => {});
  void entry.level.load().catch(() => {});
}

type Idle = { requestIdleCallback?: (run: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };

/** Runs `run` when the page next has nothing to do (or, where the browser can't say, after a short wait). Returns the cancel. */
function whenIdle(run: () => void): () => void {
  const w = window as unknown as Idle;
  if (w.requestIdleCallback && w.cancelIdleCallback) {
    const id = w.requestIdleCallback(run, { timeout: 2000 });
    return () => w.cancelIdleCallback!(id);
  }
  // Safari has no idle callback: a wait does instead.
  const t = setTimeout(run, 200);
  return () => clearTimeout(t);
}

/** How long the map is left alone, to draw itself and play its entrance, before anything is fetched ahead. */
const SETTLE_MS = 1200;

/**
 * For the map: fetches the play screen, and then the level the player is most likely to open, in the pauses
 * after the map has settled, so that a tap on a level finds it ready. One file at a time, each in an idle
 * moment, so the map's scrolling is not held up. Returns the cancel, for when the map is left.
 */
export function preloadWhenIdle(entry: LevelEntry | undefined): () => void {
  let cancel = () => {};
  let live = true;
  const step = (run: () => void) => {
    if (live) cancel = whenIdle(() => live && run());
  };
  const t = setTimeout(
    () =>
      step(() => {
        void loadPlayScreen().then(
          () => step(() => void entry?.level?.load().catch(() => {})),
          () => {},
        );
      }),
    SETTLE_MS,
  );
  return () => {
    live = false;
    clearTimeout(t);
    cancel();
  };
}
