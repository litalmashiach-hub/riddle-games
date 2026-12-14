import { MusicPlayer } from './music/player';
import type { MusicScene } from './music/pieces';
import { useSettings } from './settings';
import { gameAudio, soundSafe } from './sfx';
import { keepThroughTakeBack, onSoundCut, onSoundStart, soundsHeard } from './soundLife';

export { PIECES, type MusicScene, type Piece } from './music/pieces';
export { MusicEngine } from './music/engine';
export { MusicPlayer } from './music/player';

/**
 * The game's background music, made in code: see music/pieces.ts for what plays, music/engine.ts for how,
 * and music/player.ts for when. This file only plugs the player into the page.
 */
let player: MusicPlayer | null = null;

/** Runs the player's work so that a sound engine that throws stops nothing else: a switch, a touch, a return. */
const safely = soundSafe((work: () => void) => work());

/**
 * Call once at start, after startSoundLife. Safe to call again, and where there is no sound engine at all.
 * `expose` hands the player to the page's tests as `window.__music` (the website's `?debug` only).
 */
export function startMusic(expose = false) {
  if (player || typeof window === 'undefined' || typeof document === 'undefined') return;
  const watched = new WeakSet<AudioContext>();
  const p = (player = new MusicPlayer({
    audio: () => {
      const ctx = gameAudio();
      // The engine stops or runs again (a call, an alarm): the player looks at once, not at its timer's next turn.
      if (ctx && !watched.has(ctx)) {
        watched.add(ctx);
        ctx.addEventListener('statechange', () => p.look());
      }
      return ctx;
    },
    sound: () => useSettings.getState().sound,
    music: () => useSettings.getState().music,
    visible: () => document.visibilityState !== 'hidden',
    heard: soundsHeard,
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (h) => window.clearTimeout(h as number),
    // An Undo silences the move it takes back, not the music.
    ownNote: keepThroughTakeBack,
  }));

  // The first touch or key lets sound start (iOS asks for a touch); the music waits for it.
  const first = (e: Event) => {
    // Shift, Control, Alt and Meta alone don't count as the player's act: a browser starts no sound for them.
    if (e instanceof KeyboardEvent && ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    for (const type of FIRST) window.removeEventListener(type, first, true);
    safely(() => p.unlock());
  };
  const FIRST = ['pointerdown', 'touchend', 'keydown'];
  for (const type of FIRST) window.addEventListener(type, first, { capture: true, passive: true });

  // A switch is saved after its listeners have run (settings.ts): a sound engine that throws here must not stop it.
  useSettings.subscribe((now, before) => {
    if (now.sound !== before.sound || now.music !== before.music) safely(() => p.update());
  });
  document.addEventListener('visibilitychange', () => safely(() => p.update()));
  onSoundStart(soundSafe((node: AudioScheduledSourceNode) => p.heardSound(node)));
  onSoundCut(soundSafe((ctx?: BaseAudioContext) => p.soundCut(ctx)));
  if (expose) (window as unknown as { __music: MusicPlayer }).__music = p;
}

/** The screen shows the level map (or About), or a level of this world. A sound engine that throws stops no screen. */
export const setMusicScene = soundSafe((scene: MusicScene) => {
  player?.setScene(scene);
});

/** A level ended: the music dips under the win or loss card's sound. A sound engine that throws stops no win. */
export const musicLevelEnded = soundSafe(() => {
  player?.levelEnded();
});
