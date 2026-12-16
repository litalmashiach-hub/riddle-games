import type { WorldId } from '@riddle/engine';

/**
 * The game's background music, written as data: one short description per piece, played by compose.ts and
 * engine.ts with the browser's own synthesiser. No audio file, sample or outside code is used.
 *
 * Every piece is composed here for this game. Each is a slow chord progression in one mode (a "colour" per
 * world), a soft pad, a low note under each chord, and a sparse bell-like melody that is made afresh from a
 * short motif of its own each time round. The harmony is a common-practice building block (stacked thirds of
 * a scale); nothing quotes or imitates another game's, film's or song's music.
 */
export type MusicScene = WorldId | 'map';

export interface Piece {
  id: MusicScene;
  /** What the piece is, in a few words, for the docs and the report. */
  name: string;
  /** Beats a minute. Kept slow: thinking music. */
  bpm: number;
  beatsPerBar: 3 | 4;
  /** MIDI note of the tonic (60 is middle C). The pad sits about an octave above it, the low note one or two below. */
  root: number;
  /** The mode, as semitones above the tonic: seven notes. */
  scale: readonly number[];
  /** Chord roots, as scale degrees (0 is the tonic). Each chord lasts two bars; each row is eight bars. */
  progressions: readonly (readonly number[])[];
  /** Add the chord's seventh to the pad. */
  sevenths: boolean;
  pad: { wave: OscillatorType; cutoff: number; level: number };
  /** The melody's voice: its overtone (times the note's pitch), how long it rings, and its octave above the pad. */
  bell: { partial: number; decay: number; level: number; octave: number };
  bass: { level: number };
  /** Chance of a melody note on a beat, in a free phrase. */
  density: number;
  /** Feedback echo on the melody: its time in beats, how much comes back, and how loud it is. */
  echo: { beats: number; feedback: number; wet: number };
  /** Seeds the piece's motif and phrases: a piece always sounds like itself. */
  seed: number;
  /**
   * The piece's overall level: set so that every piece plays at about the same loudness (RMS -38 dBFS, measured
   * offline), well under the game's effects (their peaks are -17 to -27 dBFS).
   */
  level: number;
}

const IONIAN = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];

export const PIECES: Record<MusicScene, Piece> = {
  map: {
    id: 'map',
    level: 0.146,
    name: 'Harbour Lanterns: C major, unhurried, open sevenths',
    bpm: 66,
    beatsPerBar: 4,
    root: 60,
    scale: IONIAN,
    progressions: [
      [0, 3, 5, 4],
      [5, 3, 1, 4],
    ],
    sevenths: true,
    pad: { wave: 'triangle', cutoff: 1500, level: 0.05 },
    bell: { partial: 4, decay: 1.6, level: 0.24, octave: 0 },
    bass: { level: 0.042 },
    density: 0.42,
    echo: { beats: 0.75, feedback: 0.32, wet: 0.28 },
    seed: 11,
  },
  meadow: {
    id: 'meadow',
    level: 0.174,
    name: 'Reed Boat: G major in three, light and swaying',
    bpm: 72,
    beatsPerBar: 3,
    root: 55,
    scale: IONIAN,
    progressions: [
      [0, 2, 3, 0],
      [5, 3, 1, 4],
    ],
    sevenths: false,
    pad: { wave: 'triangle', cutoff: 1800, level: 0.05 },
    bell: { partial: 4, decay: 1.1, level: 0.26, octave: 12 },
    bass: { level: 0.042 },
    density: 0.5,
    echo: { beats: 1, feedback: 0.28, wet: 0.24 },
    seed: 23,
  },
  temple: {
    id: 'temple',
    level: 0.12,
    name: 'Sandstone Steps: D Dorian, slow, a low drone and gong-like bells',
    bpm: 56,
    beatsPerBar: 4,
    root: 50,
    scale: DORIAN,
    progressions: [
      [0, 3, 0, 6],
      [2, 3, 6, 0],
    ],
    sevenths: false,
    pad: { wave: 'sine', cutoff: 1100, level: 0.06 },
    bell: { partial: 2.76, decay: 2.2, level: 0.22, octave: 12 },
    bass: { level: 0.048 },
    density: 0.34,
    echo: { beats: 1.5, feedback: 0.36, wet: 0.3 },
    seed: 37,
  },
  sky: {
    id: 'sky',
    level: 0.117,
    name: 'Cloud Ferry: F Lydian, airy, high glassy bells',
    bpm: 62,
    beatsPerBar: 4,
    root: 53,
    scale: LYDIAN,
    progressions: [
      [0, 1, 0, 4],
      [5, 1, 2, 0],
    ],
    sevenths: true,
    pad: { wave: 'sine', cutoff: 2200, level: 0.055 },
    bell: { partial: 5.4, decay: 1.8, level: 0.2, octave: 12 },
    bass: { level: 0.033 },
    density: 0.36,
    echo: { beats: 0.75, feedback: 0.42, wet: 0.34 },
    seed: 41,
  },
  citadel: {
    id: 'citadel',
    level: 0.15,
    name: 'Lamplit Halls: A minor, the slowest, warm and low',
    bpm: 54,
    beatsPerBar: 4,
    root: 57,
    scale: AEOLIAN,
    progressions: [
      [0, 5, 2, 6],
      [3, 0, 5, 4],
    ],
    sevenths: false,
    pad: { wave: 'triangle', cutoff: 1000, level: 0.055 },
    bell: { partial: 3, decay: 1.7, level: 0.22, octave: 0 },
    bass: { level: 0.048 },
    density: 0.32,
    echo: { beats: 1, feedback: 0.34, wet: 0.28 },
    seed: 53,
  },
  lagoon: {
    id: 'lagoon',
    level: 0.108,
    name: 'Tide Pools: E-flat Mixolydian, rippling echoes',
    bpm: 60,
    beatsPerBar: 4,
    root: 51,
    scale: MIXOLYDIAN,
    progressions: [
      [0, 6, 3, 0],
      [5, 3, 6, 4],
    ],
    sevenths: true,
    pad: { wave: 'sine', cutoff: 1400, level: 0.06 },
    bell: { partial: 4, decay: 1.4, level: 0.22, octave: 12 },
    bass: { level: 0.042 },
    density: 0.4,
    echo: { beats: 0.5, feedback: 0.48, wet: 0.34 },
    seed: 67,
  },
  hollow: {
    id: 'hollow',
    level: 0.14,
    name: 'Ember Lanterns: E Dorian, a slow fireside sway',
    bpm: 63,
    beatsPerBar: 4,
    root: 52,
    scale: DORIAN,
    progressions: [
      [0, 3, 6, 0],
      [5, 3, 1, 4],
    ],
    sevenths: true,
    pad: { wave: 'triangle', cutoff: 1300, level: 0.055 },
    bell: { partial: 3, decay: 1.3, level: 0.23, octave: 12 },
    bass: { level: 0.042 },
    density: 0.44,
    echo: { beats: 0.75, feedback: 0.36, wet: 0.3 },
    seed: 79,
  },
};
