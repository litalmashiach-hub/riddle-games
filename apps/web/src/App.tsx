import { setMusicScene } from '@riddle/fx';
import { hasSeenGuide, loadProgress, markGuideSeen, onStoredRestored, progressOnPageOnly, resetSavedProgress, storedRestoreCount, type Progress } from '@riddle/engine';
import { AnimatePresence, MotionConfig, motion, useIsPresent } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { keepPressedPlace, pressedPlace, type KeptPlace, type Place } from './cardLeave';
import { freeWhenLeft } from './freeLeftScreens';
import { finaleLine } from './hint';
import { ENDLESS_TITLE } from './endless/card';
import { finishesGame } from './journey';
import { preloadEndless, preloadLevel, preloadWhenIdle } from './levelPreload';
import { LEVELS } from './levels';
import { askOverCard, keepWin, type KeptWin } from './rating';
import { AboutScreen } from './screens/AboutScreen';
import { LevelMap } from './screens/LevelMap';
import { EndlessGate, LevelGate } from './screens/LevelGate';
import { clearLevelSave, savedLevelId } from '@riddle/engine';

/** `#/level/wolf-two-sheep` opens a level directly (handy when building one). */
const levelFromHash = () => {
  const m = location.hash.match(/^#\/level\/([\w-]+)/);
  const entry = m ? LEVELS.find((l) => l.id === m[1] && l.level) : undefined;
  // Its code is asked for at once, ahead of the screen that will show it (levelPreload.ts).
  preloadLevel(entry);
  return entry?.id ?? null;
};

/** `#/endless` is Endless Jugs: generated riddles, one after another (endless/EndlessJugs.tsx). */
const endlessFromHash = () => {
  const endless = /^#\/endless\b/.test(location.hash);
  // Its code, the play screen's and level 3's are asked for at once (levelPreload.ts).
  if (endless) preloadEndless();
  return endless;
};

/** `#/about` is the About and settings screen. */
const aboutFromHash = () => /^#\/about\b/.test(location.hash);

/**
 * The screen to open first. An address that names a screen opens it (a reloaded web page keeps its address). One
 * that names none, as when the app is opened again after iOS ended it, opens the level the player left
 * unfinished, if there is one (levelSave.ts in the engine); else the map.
 */
const firstLevel = () => {
  if (location.hash && location.hash !== '#') return levelFromHash();
  const id = savedLevelId();
  if (!id || !LEVELS.some((l) => l.id === id && l.level)) return null;
  history.replaceState(null, '', `#/level/${id}`);
  return levelFromHash();
};

export function App() {
  const [progress, setProgress] = useState<Progress>(() => loadProgress());
  // In the app, stars that come back from the app's own copy after the first screen was drawn (a slow read of
  // the copy, backup.ts) are put on screen: also one that came back between this screen's first draw and now.
  const restoresSeen = useRef(storedRestoreCount());
  useEffect(() => {
    const reload = () => {
      restoresSeen.current = storedRestoreCount();
      setProgress(loadProgress());
    };
    const stop = onStoredRestored((key) => key === 'riddle-games:progress:v1' && reload());
    if (storedRestoreCount() !== restoresSeen.current) reload();
    return stop;
  }, []);
  const [playing, setPlaying] = useState<string | null>(firstLevel);
  const [about, setAbout] = useState(aboutFromHash);
  const [endless, setEndless] = useState(endlessFromHash);
  // Counts the screens opened. Each one opened is a new screen, also the same level opened again while it still
  // fades out: never the old one brought back, with its old gate and session (the keys below).
  const [opened, setOpened] = useState(0);
  const shown = useRef({ playing, about, endless });
  // The win kept at its move, by the level screen's key, for its card to come (onWon, onSolved below).
  const keptWin = useRef<{ key: string; kept: KeptWin } | null>(null);
  shown.current = { playing, about, endless };
  // The level screen, by its key, whose win card says that the browser can't save the stars; said on one card a visit.
  const [saysUnsaved, setSaysUnsaved] = useState<string | null>(null);
  const saidUnsaved = useRef(false);

  // Leaving a level, for the map, the About screen or another level, ends its run: its save is cleared, so it
  // opens fresh next time. Opening it again is a new start, as before.
  //
  // Only a level that opened has a run to end. One whose code didn't come (its "This level didn't open" card, or
  // its loading sign's way back) was never played: leaving it keeps the moves saved, and they come back when
  // the level opens. A level that opens in place of the one saved ends that run (`levelOpened`).
  /**
   * The level screen in use, by its key (`${level}:${opened}`), as of this render; the one the last change of
   * screen left; and the last level screen whose play screen showed while it was the one in use.
   */
  const currentKey = useRef<string | null>(null);
  currentKey.current = playing ? `${playing}:${opened}` : null;
  const shownKey = useRef<string | null>(null);
  const openedKey = useRef<string | null>(null);
  useEffect(() => {
    const left = shownKey.current;
    shownKey.current = playing ? `${playing}:${opened}` : null;
    const saved = savedLevelId();
    if (saved && saved !== playing && left !== null && left === openedKey.current) clearLevelSave();
  }, [playing, opened]);
  const levelOpened = useCallback((id: string, key: string) => {
    // A level whose code came only once the player had left it, as its screen fades out, was never shown: it
    // ends no run.
    if (key !== currentKey.current) return;
    openedKey.current = key;
    const saved = savedLevelId();
    if (saved && saved !== id) clearLevelSave();
  }, []);

  useEffect(() => {
    const onHash = () => {
      const next = { playing: levelFromHash(), about: aboutFromHash(), endless: endlessFromHash() };
      // A change of address made by the game itself (below) finds its screen already open; one made by the
      // browser's back or forward buttons opens a new screen.
      const now = shown.current;
      if (next.playing !== now.playing || next.about !== now.about || next.endless !== now.endless) setOpened((n) => n + 1);
      setPlaying(next.playing);
      setAbout(next.about);
      setEndless(next.endless);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const open = useCallback((id: string | null) => {
    // The level's code is asked for with the tap, so it loads while the screen before it fades.
    preloadLevel(LEVELS.find((l) => l.id === id));
    setOpened((n) => n + 1);
    shown.current = { playing: id, about: false, endless: false };
    location.hash = id ? `#/level/${id}` : '#/';
    setPlaying(id);
    setAbout(false);
    setEndless(false);
  }, []);

  const openEndless = useCallback(() => {
    preloadEndless();
    setOpened((n) => n + 1);
    shown.current = { playing: null, about: false, endless: true };
    location.hash = '#/endless';
    setPlaying(null);
    setAbout(false);
    setEndless(true);
  }, []);

  const openAbout = useCallback((show: boolean) => {
    setOpened((n) => n + 1);
    shown.current = { playing: null, about: show, endless: false };
    location.hash = show ? '#/about' : '#/';
    setPlaying(null);
    setAbout(show);
    setEndless(false);
  }, []);

  /**
   * Clears the stars, on the device and on screen, and with them the note that level 1's first-play guide was
   * seen, so the guide shows again, and, in the app, the two dates kept for the rating request (rating.ts). The sound, music and graphics choices are kept apart and stay.
   */
  const resetProgress = useCallback(() => setProgress(resetSavedProgress()), []);

  // The screen the player was last on, other than the map: a level's id, 'endless' or 'about'. Back on the map,
  // VoiceOver goes on from that level's card (or Endless Jugs', or About's button), not from the top (LevelMap).
  const lastLeft = useRef<string | null>(null);
  useEffect(() => {
    if (playing) lastLeft.current = playing;
    else if (endless) lastLeft.current = 'endless';
    else if (about) lastLeft.current = 'about';
  }, [playing, endless, about]);

  const entry = LEVELS.find((l) => l.id === playing);
  // The music of the level's world, or the map's (also under About & settings).
  const scene = entry?.level ? entry.world : endless ? 'meadow' : 'map';
  useEffect(() => setMusicScene(scene), [scene]);
  const nextBuilt = entry ? LEVELS.find((l) => l.number > entry.number && l.level) : undefined;
  // On the map and the About screen, the play screen and the level the player is up to (the first one without
  // a star) are fetched in idle moments, so that the next tap on a level opens it at once. Not while a level or
  // an endless riddle is up: the page is busy with its scene.
  const idle = !entry?.level && !endless;
  const upTo = idle ? LEVELS.find((l) => l.level && !(progress.stars[l.id] > 0)) : undefined;
  useEffect(() => (idle ? preloadWhenIdle(upTo) : undefined), [idle, upTo]);

  // The last level, with every other one solved: its win finishes the game, and its card says so.
  const finale = entry && finishesGame(LEVELS, entry.id, progress) ? finaleLine(LEVELS.filter((l) => l.level).length) : undefined;

  const level = entry?.level ? entry : undefined;
  const onMap = !level && !endless && !about;

  // Reduce Motion on the device: Motion's moves, swells and spins on the page are left out, its fades kept.
  //
  // The map fades on its own layer, under the other screens, so a level opened from it starts at once: the
  // level fades in over the map as the map fades out, and the scene is built meanwhile. Before, the level was
  // only put on the screen once the map had faded away, which added 0.4 s to every start from the map.
  // The screens over it come one after another (mode="wait"): two play screens never share the one 3D context
  // (docs/one-3d-context.md), so a level leaves before the next one, or Endless Jugs, is built.
  return (
    <MotionConfig reducedMotion="user">
    <div className="relative h-full">
      <AnimatePresence>
        {onMap && (
          <Screen key="map" duration={0.4}>
            <LevelMap progress={progress} onPlay={open} onAbout={() => openAbout(true)} onEndless={openEndless} backFrom={lastLeft.current} backAt={opened} />
          </Screen>
        )}
      </AnimatePresence>
      <AnimatePresence mode="wait">
        {level ? (
          <Screen key={`${level.id}:${opened}`} duration={0.4}>
            <LevelGate
              entry={level}
              onOpened={() => levelOpened(level.id, `${level.id}:${opened}`)}
              onExit={() => open(null)}
              // The last level has no next level: its win card leads on to Endless Jugs, the one mode with no last
              // riddle, which a player who has just finished the game would otherwise have to find at the far end of the map.
              onNext={nextBuilt ? () => open(nextBuilt.id) : openEndless}
              nextLabel={nextBuilt ? undefined : `Play ${ENDLESS_TITLE}`}
              finale={finale}
              unsaved={saysUnsaved === `${level.id}:${opened}`}
              onWon={(stars) => {
                // At the winning move itself: the stars, and in the app the first win's day, are saved now, so a game
                // closed in the celebration before the card keeps them (rating.ts, keepWin).
                const key = `${level.id}:${opened}`;
                const kept = keepWin(setProgress, progress, level.id, stars);
                // A second win of the same run (after an Undo of the first) never takes back a rating request due.
                const before = keptWin.current?.key === key ? keptWin.current : null;
                keptWin.current = { key, kept: before?.kept.ask ? before.kept : kept };
                setSaysUnsaved(!saidUnsaved.current && progressOnPageOnly() ? key : null);
                // "Next level" is the likely tap now: its code is fetched while the win is celebrated.
                preloadLevel(nextBuilt);
              }}
              onSolved={(stars) => {
                // The win card is up. The win was kept at its move; else (never, as the play screen calls onWon
                // first) it is kept now. In the app, the App Store rating request when its rule says so (rating.ts).
                const key = `${level.id}:${opened}`;
                const kept = keptWin.current?.key === key ? keptWin.current.kept : keepWin(setProgress, progress, level.id, stars);
                keptWin.current = null;
                if (saysUnsaved === key) saidUnsaved.current = true;
                askOverCard(setProgress, kept);
                preloadLevel(nextBuilt);
              }}
              guideSeen={hasSeenGuide(progress, level.id)}
              onGuideSeen={() => setProgress((p) => markGuideSeen(p, level.id))}
            />
          </Screen>
        ) : endless ? (
          <Screen key={`endless:${opened}`} duration={0.4}>
            <EndlessGate onExit={() => open(null)} />
          </Screen>
        ) : about ? (
          <Screen key={`about:${opened}`} duration={0.25}>
            <AboutScreen progress={progress} onBack={() => openAbout(false)} onReset={resetProgress} />
          </Screen>
        ) : null}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}

/**
 * One screen of the game: it fades in, and out when another takes its place. All of them fill the page, one
 * over another. A screen on its way out takes no taps and is hidden from VoiceOver (`inert`, and `aria-hidden`
 * for tools that read the page by roles): the screen coming in is the one in use, also during the fade.
 */
function Screen({ children, duration }: { children: ReactNode; duration: number }) {
  const present = useIsPresent();
  // Once it has faded out and left the page, the screen is taken apart, so that Safari's Reader check can't keep
  // it whole (freeLeftScreens.ts). Each screen does this itself, so it holds wherever the screens sit.
  const self = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const screen = self.current;
    return () => {
      if (screen) freeWhenLeft(screen);
    };
  }, []);
  const notePress = useKeptLeavingPress(present);
  return (
    <motion.div ref={self} className="absolute inset-0" inert={!present} aria-hidden={present ? undefined : true} onClickCapture={notePress} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration }}>
      {children}
    </motion.div>
  );
}

/** The screen's own corner: a button's place on the screen is its place in the page, which the screens fill. */
const PAGE: Place = { left: 0, top: 0, width: 0, height: 0 };

/**
 * The place of the button that made the screen leave, kept for a double tap's second touch, as a leaving card keeps
 * its pressed button's place (cardLeave.ts). The screen under it takes touches at once: the map comes in under the
 * play screen as that fades, and the play screen leaving takes no touch (`inert`). So the second touch of a double
 * tap on the win card's "All levels" landed on the map and opened the level card that lay there (level 35, on a
 * small phone held sideways, with every level solved: QA's look at #373, 19 December 2026). The same goes for the
 * top bar's "Back to levels", a level's card on the map, and About's and Endless Jugs' ways back.
 *
 * The leaving card's own guard never saw these: the card leaves with the whole screen, and is never "not present".
 * So the screen keeps the place itself, by the same rules (`keepPressedPlace`). It counts as out of sight from the
 * press: the screen under it shows through from the first frame, and its fade is drawn by the screen's compositor,
 * on time even while the page is busy building the next level. So a touch on the place is kept if it was made within
 * a double tap's time of the press (`DOUBLE_TAP`, by the touches' own times). Counted from the screen's leaving the
 * page instead, the place would take deliberate taps for as long as a busy page kept the faded screen in it: "Let's
 * go!" under the place a map card had, say. Where a touch's time can't be used, the frames count from the screen's
 * leaving the page, as for a card. A touch anywhere else counts at once. A screen brought back before it had gone (a
 * quick tap back to the map) keeps nothing more.
 *
 * Only the press that makes the screen leave is kept: its click's update is drawn before the next frame, so a press
 * still noted then has left nothing (a leave by the browser's back keeps no place). Nor does a click from a key or
 * from VoiceOver (`detail` 0): no finger is there to come down twice.
 */
function useKeptLeavingPress(present: boolean) {
  const pressed = useRef<{ box: Place; at: number } | null>(null);
  const kept = useRef<KeptPlace | null>(null);
  const notePress = (e: MouseEvent) => {
    const button = e.detail > 0 ? (e.target as Element).closest?.('button') : null;
    const press = button ? { box: pressedPlace(button.getBoundingClientRect(), PAGE), at: e.timeStamp } : null;
    pressed.current = press;
    if (press)
      requestAnimationFrame(() => {
        if (pressed.current === press) pressed.current = null;
      });
  };
  useLayoutEffect(() => {
    if (present) {
      kept.current?.dispose();
      kept.current = null;
    } else if (pressed.current) {
      kept.current = keepPressedPlace(pressed.current.box, pressed.current.at);
      kept.current.outOfSight();
    }
    pressed.current = null;
  }, [present]);
  // Out of the page: the frames that show the screen under it are counted from here.
  useLayoutEffect(() => () => kept.current?.left(), []);
  return notePress;
}
