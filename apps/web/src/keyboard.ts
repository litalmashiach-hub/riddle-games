import { useSyncExternalStore } from 'react';

/**
 * Is a keyboard likely to be at hand? A level's lines on keys (the arrow keys of levels 15 and 24) show on its
 * rules card only then, so a card on an iPhone never speaks of keys the player doesn't have.
 *
 * Likely means: a fine pointer is attached (a computer, or an iPad with a trackpad or a mouse, which mostly comes
 * with a keyboard), or a key has been pressed on this page (an iPad or iPhone with a keyboard and no trackpad).
 * A phone or tablet used by touch alone has neither, and VoiceOver's gestures press no keys.
 */
export function keyboardLikely(finePointer: boolean, keyPressed: boolean): boolean {
  return finePointer || keyPressed;
}

const FINE_POINTER = '(any-pointer: fine)';
const media = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(FINE_POINTER) : null;
const listeners = new Set<() => void>();
let keyPressed = false;

if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (e) => {
      // A key typed into a word being composed (an on-screen keyboard's suggestions) is no sign of a keyboard.
      if (keyPressed || e.isComposing) return;
      keyPressed = true;
      for (const f of listeners) f();
    },
    true,
  );
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  media?.addEventListener?.('change', onChange);
  return () => {
    listeners.delete(onChange);
    media?.removeEventListener?.('change', onChange);
  };
}

const snapshot = () => keyboardLikely(media?.matches ?? false, keyPressed);

/** Whether a keyboard is likely, kept up to date: a key pressed while a card is up shows its lines on keys at once. */
export function useKeyboardLikely(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
