import './audit/boot'; // TEST ONLY: accessibility audit (task 92JeU), never for merging
// First: a cancelled Web Animation must let go of its screen (freeCancelledAnimations.ts).
import './freeCancelledAnimations';
import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import '@fontsource/nunito/latin-500.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import { startMusic, startSoundLife } from '@riddle/fx';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { reloadSettings } from '@riddle/fx';
import { onStoredRestored } from '@riddle/engine';
import { App } from './App';
import { hasTestFlag } from './appShell';
import { restoreBackup } from './backup';
import './index.css';
import { startNativeFeel } from './nativeFeel';
import { lockZoom, registerPwa } from './pwa/register';
import { startTextSize } from './textSize';

lockZoom();
registerPwa();
startNativeFeel();
startTextSize();
startSoundLife();
startMusic(hasTestFlag('debug'));

const draw = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

// In the app, progress lost from the web view's storage comes back from the app's own copy before the first
// screen (backup.ts), or, if the copy is slow to answer, as soon as it does: settings here, stars in App.tsx.
// On the website, and on a usual app start, this draws at once, as before.
onStoredRestored((key) => {
  if (key === 'riddle-games:settings:v1') reloadSettings();
});
const restoring = restoreBackup();
if (restoring) {
  void restoring.then(draw);
} else {
  draw();
}
