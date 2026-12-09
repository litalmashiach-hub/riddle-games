/**
 * TEST ONLY, branch test/ios-accessibility-audit, never for merging.
 * Imported first by main.tsx in the app build, before the game reads its saved data. It saves stars for every
 * level, so all 30 are open (level 1's first-play guide is left unseen, as a new player meets it), then starts the
 * audit director once the game is up. Graphics and sound are left to the game's own first-run choice.
 */
import { APP_SHELL } from '../appShell';
import { LEVELS } from '../levels';

if (APP_SHELL) {
  const stars: Record<string, number> = {};
  for (const l of LEVELS) if (l.level) stars[l.id] = 3;
  try {
    localStorage.setItem('riddle-games:progress:v1', JSON.stringify({ stars }));
  } catch {
    /* ignore */
  }
  setTimeout(() => {
    void import('./director').then((d) => d.runAudit());
  }, 4000);
}
