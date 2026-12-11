/**
 * TEST ONLY (throwaway branch test/whole-update-focus-PA7Mb), never for merging.
 * Imported by main.tsx in the app build, before the game reads its saved data. It saves three stars on level 1
 * only, so the map opens on level 2 (the level the player is up to) and level 1's first-play guide is left unseen.
 * Then it puts up the focus probe: one unpainted element that names, in its accessibility label, where the web
 * page's focus is, which element last took it, and how many times it moved. The UI test reads that label.
 */
import { APP_SHELL } from '../appShell';
import { LEVELS } from '../levels';

if (APP_SHELL) {
  const first = LEVELS.find((l) => l.level)!;
  try {
    localStorage.setItem('riddle-games:progress:v1', JSON.stringify({ stars: { [first.id]: 3 } }));
  } catch {
    /* ignore */
  }
  void import('./probe').then((p) => p.startProbe());
}
