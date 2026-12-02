import { setMusicScene } from '@riddle/fx';
import { hasSeenGuide, loadProgress, markGuideSeen, recordStars, saveProgress, type Progress } from '@riddle/engine';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { finaleLine } from './hint';
import { EndlessJugs } from './endless/EndlessJugs';
import { finishesGame } from './journey';
import { LEVELS } from './levels';
import { AboutScreen } from './screens/AboutScreen';
import { LevelMap } from './screens/LevelMap';
import { PlayScreen } from './screens/PlayScreen';
import { clearLevelSave, savedLevelId } from '@riddle/engine';

/** `#/level/wolf-two-sheep` opens a level directly (handy when building one). */
const levelFromHash = () => {
  const m = location.hash.match(/^#\/level\/([\w-]+)/);
  return m ? (LEVELS.find((l) => l.id === m[1] && l.level)?.id ?? null) : null;
};

/** `#/endless` is Endless Jugs: generated riddles, one after another (endless/EndlessJugs.tsx). */
const endlessFromHash = () => /^#\/endless\b/.test(location.hash);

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
  return id;
};

export function App() {
  const [progress, setProgress] = useState<Progress>(() => loadProgress());
  const [playing, setPlaying] = useState<string | null>(firstLevel);
  const [about, setAbout] = useState(aboutFromHash);
  const [endless, setEndless] = useState(endlessFromHash);

  // Leaving a level, for the map, the About screen or another level, ends its run: its save is cleared, so it
  // opens fresh next time. Opening it again is a new start, as before.
  useEffect(() => {
    const saved = savedLevelId();
    if (saved && saved !== playing) clearLevelSave();
  }, [playing]);

  useEffect(() => {
    const onHash = () => {
      setPlaying(levelFromHash());
      setAbout(aboutFromHash());
      setEndless(endlessFromHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const open = useCallback((id: string | null) => {
    location.hash = id ? `#/level/${id}` : '#/';
    setPlaying(id);
    setAbout(false);
    setEndless(false);
  }, []);

  const openEndless = useCallback(() => {
    location.hash = '#/endless';
    setPlaying(null);
    setAbout(false);
    setEndless(true);
  }, []);

  const openAbout = useCallback((show: boolean) => {
    location.hash = show ? '#/about' : '#/';
    setPlaying(null);
    setAbout(show);
    setEndless(false);
  }, []);

  /**
   * Clears the stars, on the device and on screen, and with them the note that level 1's first-play guide was
   * seen, so the guide shows again. The sound, music and graphics choices are kept apart and stay.
   */
  const resetProgress = useCallback(() => {
    const empty: Progress = { stars: {} };
    saveProgress(empty);
    setProgress(empty);
  }, []);

  const entry = LEVELS.find((l) => l.id === playing);
  // The music of the level's world, or the map's (also under About & settings).
  const scene = entry?.level?.world ?? (endless ? 'meadow' : 'map');
  useEffect(() => setMusicScene(scene), [scene]);
  const nextBuilt = entry ? LEVELS.find((l) => l.number > entry.number && l.level) : undefined;
  // The last level, with every other one solved: its win finishes the game, and its card says so.
  const finale = entry && finishesGame(LEVELS, entry.id, progress) ? finaleLine(LEVELS.filter((l) => l.level).length) : undefined;

  // Reduce Motion on the device: Motion's moves, swells and spins on the page are left out, its fades kept.
  return (
    <MotionConfig reducedMotion="user">
    <AnimatePresence mode="wait">
      {entry?.level ? (
        <motion.div key={entry.id} className="h-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
          <PlayScreen
            level={entry.level}
            onExit={() => open(null)}
            onNext={nextBuilt ? () => open(nextBuilt.id) : undefined}
            finale={finale}
            onSolved={(stars) => setProgress((p) => recordStars(p, entry.id, stars))}
            guideSeen={hasSeenGuide(progress, entry.id)}
            onGuideSeen={() => setProgress((p) => markGuideSeen(p, entry.id))}
          />
        </motion.div>
      ) : endless ? (
        <motion.div key="endless" className="h-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
          <EndlessJugs onExit={() => open(null)} />
        </motion.div>
      ) : about ? (
        <motion.div key="about" className="h-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          <AboutScreen progress={progress} onBack={() => openAbout(false)} onReset={resetProgress} />
        </motion.div>
      ) : (
        <motion.div key="map" className="h-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
          <LevelMap progress={progress} onPlay={open} onAbout={() => openAbout(true)} onEndless={openEndless} />
        </motion.div>
      )}
    </AnimatePresence>
    </MotionConfig>
  );
}
