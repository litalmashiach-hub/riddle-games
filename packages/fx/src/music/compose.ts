import type { Piece } from './pieces';

/**
 * Turns a piece (pieces.ts) into notes, one bar at a time. Pure and deterministic: the same piece and bar
 * number always give the same notes, so the music can be tested, rendered offline, and picked up anywhere.
 *
 * Form. A cycle is 32 bars: four blocks of eight, each block a progression of four chords of two bars.
 *   1. the motif: a two-bar figure, an answer, the figure again on the third chord, a held close;
 *   2. an answer: free phrases over the second progression;
 *   3. the motif again, varied;
 *   4. a breath: pad and low notes, with a single high note now and then.
 * Every cycle varies the motif a little and draws new free phrases, so the piece never plays the same
 * cycle twice, and since the music is made bar by bar there is no loop point at all, so no seam.
 */

export type Voice = 'pad' | 'bell' | 'bass';

export interface NoteEvent {
  voice: Voice;
  /** When the note starts, in beats from the start of its bar. */
  beat: number;
  /** How long it is held, in beats. */
  beats: number;
  midi: number;
  /** Loudness, 0 to 1, before the voice's own level. */
  vel: number;
  /** Place between the speakers, -1 (left) to 1 (right). */
  pan: number;
}

export const BARS_PER_CHORD = 2;
export const BARS_PER_BLOCK = 8;
export const BARS_PER_CYCLE = 32;

type BlockKind = 'motif' | 'answer' | 'varied' | 'breath';
const BLOCKS: readonly BlockKind[] = ['motif', 'answer', 'varied', 'breath'];

/** A small, fast, seeded random number generator (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const midiToHz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** Seconds a bar lasts. */
export const barSeconds = (p: Piece) => (60 / p.bpm) * p.beatsPerBar;

/** The MIDI note of a scale degree counted from `tonic` (degree 7 is the octave above). */
export function degreeToMidi(p: Piece, tonic: number, degree: number) {
  const oct = Math.floor(degree / 7);
  const step = ((degree % 7) + 7) % 7;
  return tonic + 12 * oct + p.scale[step];
}

/** The low note's tonic: the piece's tonic one or two octaves down, between C2 and B2. */
export function bassTonic(p: Piece) {
  let t = p.root - 12;
  while (t > 47) t -= 12;
  return t;
}

/** Where a bar stands in the form. */
export function placeOf(p: Piece, bar: number) {
  const cycle = Math.floor(bar / BARS_PER_CYCLE);
  const inCycle = ((bar % BARS_PER_CYCLE) + BARS_PER_CYCLE) % BARS_PER_CYCLE;
  const block = Math.floor(inCycle / BARS_PER_BLOCK);
  const inBlock = inCycle % BARS_PER_BLOCK;
  const kind = BLOCKS[block];
  // The answer uses the second progression; the closing breath alternates, so the cycles differ in harmony too.
  const prog = kind === 'answer' ? 1 : kind === 'breath' ? cycle % 2 : 0;
  const chords = p.progressions[prog % p.progressions.length];
  const chord = chords[Math.floor(inBlock / BARS_PER_CHORD) % chords.length];
  return { cycle, block, inBlock, kind, chord, chordStarts: inBlock % BARS_PER_CHORD === 0 };
}

/**
 * The pad's notes for a chord on `degree`, voiced close around a point an octave and a half above the tonic:
 * about 300 to 700 Hz, which a phone's own speaker plays well (it gives little below 250 Hz).
 */
export function chordNotes(p: Piece, degree: number) {
  const centre = p.root + 18;
  const degrees = [degree, degree + 2, degree + 4, ...(p.sevenths ? [degree + 6] : [])];
  return degrees.map((d) => {
    let m = degreeToMidi(p, p.root, d);
    while (m - centre > 6) m -= 12;
    while (centre - m > 6) m += 12;
    return m;
  });
}

interface MotifNote {
  beat: number;
  beats: number;
  /** Steps on the scale above the chord's root, in the melody's register. */
  step: number;
}

/** The piece's two-bar figure, as first heard. */
function baseMotif(p: Piece): MotifNote[] {
  const r = rng(p.seed);
  const length = p.beatsPerBar * 2;
  const notes: MotifNote[] = [];
  let beat = 0;
  let step = [0, 2, 4][Math.floor(r() * 3)];
  while (beat < length - 1) {
    const beats = [1, 1, 1.5, 2, 0.5][Math.floor(r() * 5)];
    notes.push({ beat, beats: Math.min(beats, length - beat), step });
    beat += beats + (r() < 0.25 ? 1 : 0);
    step += [-2, -1, -1, 1, 1, 2, 3][Math.floor(r() * 7)];
    step = Math.max(-2, Math.min(7, step));
  }
  return notes;
}

/** The motif of a cycle: the first cycle plays it as it is; later ones change a note or two. */
export function motifFor(p: Piece, cycle: number, varied: boolean): MotifNote[] {
  const notes = baseMotif(p).map((n) => ({ ...n }));
  if (cycle === 0 && !varied) return notes;
  const r = rng(p.seed * 7919 + cycle * 104729 + (varied ? 1 : 0));
  const changes = 1 + Math.floor(r() * 2);
  for (let i = 0; i < changes; i++) {
    const k = 1 + Math.floor(r() * Math.max(1, notes.length - 1));
    if (notes[k]) notes[k].step += r() < 0.5 ? -1 : 1;
  }
  return notes;
}

const clampMelody = (step: number) => Math.max(0, Math.min(11, step));

/** The notes of bar `bar` of a piece: pad, low note and melody. */
export function composeBar(p: Piece, bar: number): NoteEvent[] {
  const place = placeOf(p, bar);
  const { kind, chord, inBlock, cycle } = place;
  const r = rng(p.seed * 1_000_003 + bar * 9973 + 17);
  const bpb = p.beatsPerBar;
  const events: NoteEvent[] = [];
  const melodyTonic = p.root + 12 + p.bell.octave;
  const human = () => (r() - 0.5) * 0.04;

  // Pad and low note: a chord every two bars.
  if (place.chordStarts) {
    for (const midi of chordNotes(p, chord)) {
      events.push({ voice: 'pad', beat: 0, beats: bpb * BARS_PER_CHORD, midi, vel: 0.85 + r() * 0.15, pan: 0 });
    }
  }
  const bassMidi = degreeToMidi(p, bassTonic(p), chord);
  events.push({ voice: 'bass', beat: 0, beats: bpb, midi: bassMidi, vel: place.chordStarts ? 1 : 0.7, pan: 0 });

  const bell = (beat: number, beats: number, step: number, vel: number) =>
    events.push({
      voice: 'bell',
      beat: Math.max(0, beat + human()),
      beats,
      midi: degreeToMidi(p, melodyTonic, clampMelody(step)),
      vel: Math.max(0.2, Math.min(1, vel + (r() - 0.5) * 0.2)),
      pan: (r() - 0.5) * 0.6,
    });
  const chordStep = (k: number) => chord + 2 * k;

  if (kind === 'motif' || kind === 'varied') {
    const motif = motifFor(p, cycle, kind === 'varied');
    if (inBlock === 0 || inBlock === 1 || inBlock === 4 || inBlock === 5) {
      // The figure, starting from this chord's root.
      const offset = (inBlock % 2) * bpb;
      for (const n of motif) {
        if (n.beat < offset || n.beat >= offset + bpb) continue;
        bell(n.beat - offset, n.beats, chord + n.step, n.beat === 0 ? 0.9 : 0.7);
      }
    } else if (inBlock === 7) {
      // A held close on a chord note, or nothing.
      if (r() < 0.75) bell(0, bpb, chordStep(Math.floor(r() * 3)), 0.6);
    } else {
      freeBar(p, r, chord, 0.6, bell);
    }
  } else if (kind === 'answer') {
    freeBar(p, r, chord, 1, bell);
  } else if (inBlock % 4 === 2 && r() < 0.7) {
    // The breath: one high note now and then.
    bell(1, bpb * 1.5, chordStep(1 + Math.floor(r() * 2)) + 7, 0.45);
  }
  return events;
}

/** A free phrase: notes on some beats, a gentle walk on the scale, chord notes on the strong beats. */
function freeBar(p: Piece, r: () => number, chord: number, scale: number, bell: (beat: number, beats: number, step: number, vel: number) => void) {
  let step = chord + 2 * Math.floor(r() * 3);
  for (let beat = 0; beat < p.beatsPerBar; beat++) {
    if (r() > p.density * scale) continue;
    const half = r() < 0.2 && beat < p.beatsPerBar - 1;
    if (beat === 0) step = chord + 2 * Math.floor(r() * 3);
    else step += [-2, -1, 1, 2][Math.floor(r() * 4)];
    bell(beat, half ? 0.5 : 1 + r(), step, beat === 0 ? 0.8 : 0.6);
    if (half) bell(beat + 0.5, 1, step + (r() < 0.5 ? 1 : -1), 0.5);
  }
}
