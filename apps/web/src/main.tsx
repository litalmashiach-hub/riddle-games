// Before React loads: it goes on drawing after WebKit has closed the page's message channels (steadyScheduler.ts).
import './steadyScheduler';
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
import { AGE_CHECK_ON } from './ageCheckSwitch';
import { hasTestFlag } from './appShell';
import { restoreBackup } from './backup';
import './index.css';
import { startNativeFeel } from './nativeFeel';
import { guardPressOrigin } from './pressOrigin';
import { lockZoom, registerPwa } from './pwa/register';
import { startTextSize } from './textSize';

// First of the page's listeners: a button is pressed only by a touch that began on it or beside it (pressOrigin.ts).
guardPressOrigin();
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
// On the website this draws at once, as before.
onStoredRestored((key) => {
  if (key === 'riddle-games:settings:v1') reloadSettings();
});
const restoring = restoreBackup();
if (restoring) {
  void restoring.then(draw);
} else {
  draw();
}

// The optional age check (ageCheck.ts), in the app with its switch on only. The switch is off, the build fixes
// AGE_CHECK_ON to false, and this line and the whole file it loads are left out of the built game.
if (AGE_CHECK_ON) void import('./ageCheck').then((m) => m.startAgeCheck());
