import { readStored, writeStored } from '@riddle/engine';
import { create } from 'zustand';

export type Quality = 'high' | 'low';

interface Settings {
  quality: Quality;
  sound: boolean;
  /** The background music (music.ts). The sound switch silences it too. */
  music: boolean;
  setQuality(q: Quality): void;
  toggleSound(): void;
  toggleMusic(): void;
}

const KEY = 'riddle-games:settings:v1';

type Stored = Pick<Settings, 'quality' | 'sound' | 'music'>;

/** Remembered choices, so a player's HD/SD, sound and music picks survive closing the app. */
const saved = (): Partial<Stored> => {
  try {
    const v: unknown = JSON.parse(readStored(KEY) ?? '{}');
    // A damaged entry that is JSON but no object (a null there left a blank screen at every start) counts as none.
    return v && typeof v === 'object' ? (v as Partial<Stored>) : {};
  } catch {
    return {};
  }
};

const remember = (s: Stored) => {
  writeStored(KEY, JSON.stringify({ quality: s.quality, sound: s.sound, music: s.music }));
};

const guessQuality = (): Quality => {
  if (typeof window === 'undefined') return 'high';
  const q = new URLSearchParams(window.location.search).get('quality');
  if (q === 'low' || q === 'high') return q;
  const s = saved().quality;
  if (s === 'low' || s === 'high') return s;
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const touch = 'ontouchstart' in window;
  return small && touch ? 'low' : 'high';
};

/** Player settings shared by the shell and every level. */
export const useSettings = create<Settings>((set, get) => ({
  quality: guessQuality(),
  sound: typeof window === 'undefined' ? true : saved().sound !== false,
  // On unless turned off: an entry saved before there was music has no word on it.
  music: typeof window === 'undefined' ? true : saved().music !== false,
  setQuality: (quality) => {
    set({ quality });
    remember(get());
  },
  toggleSound: () => {
    set((s) => ({ sound: !s.sound }));
    remember(get());
  },
  toggleMusic: () => {
    set((s) => ({ music: !s.music }));
    remember(get());
  },
}));

/**
 * Reads the remembered choices again. The app calls it once at start, when it has just put the settings entry
 * back from its second copy (apps/web/src/backup.ts), since the store above read them before that.
 */
export function reloadSettings() {
  const s = saved();
  useSettings.setState({ quality: guessQuality(), sound: s.sound !== false, music: s.music !== false });
}
