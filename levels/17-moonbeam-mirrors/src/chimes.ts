/**
 * Which chimes the beam plays as it reaches things: a moon-flower's bloom, a crystal's ping. Worked out once per
 * drawn frame by the scene (Scene.tsx), kept here, apart from the drawing, so that it can be tested frame by frame.
 *
 * A thing chimes on the frame on which the beam first reaches it. After an Undo the level is as it was before the
 * move, so nothing chimes while the beam is put back ("quiet relight"): not the flowers that a loss put out and that
 * light again, and not the crystals on the way when the beam grows again from the lantern (an Undo back to the
 * first turn). A Restart is a new start: its beam grows from the lantern with its chimes, as when the level opens.
 */

/** Moves and restarts so far, as the play screen counts them. */
export interface Counts {
  moves: number;
  resets: number;
}

/**
 * Whether the quiet relight is on after the counts changed from `was` to `now`. An Undo turns it on; a new move or a
 * Restart turns it off, so that their chimes are heard even if they come before the beam was back in full.
 */
export function quietAfter(was: Counts, now: Counts, quiet: boolean): boolean {
  if (was.moves === now.moves && was.resets === now.resets) return quiet;
  return now.moves < was.moves && now.resets === was.resets;
}

export interface FrameIn {
  /** How far along the beam it is drawn. */
  reveal: number;
  /** The beam's full length. */
  total: number;
  /** For each flower, how far along the beam it lights (Infinity if the beam misses it). */
  flowerAt: readonly number[];
  /** For each crystal, how far along the beam it bounces the beam (Infinity if the beam misses it). */
  mirrorAt: readonly number[];
  /** Lit on the frame before; updated here. */
  litFlowers: boolean[];
  litMirrors: boolean[];
  /** The level is won or lost. */
  over: boolean;
  /** The toad's sneeze or the setting moon has put the lights out. */
  dark: boolean;
  /** The beam is growing (it has a growth planned or under way). */
  growing: boolean;
  /** The quiet relight after an Undo (quietAfter). */
  quiet: boolean;
}

export interface FrameOut {
  /** The flowers that bloom with a chime on this frame. */
  blooms: number[];
  /** How many crystals ping on this frame. */
  pings: number;
  /** The quiet relight after this frame: it ends on the first frame that shows the whole beam, undimmed. */
  quiet: boolean;
}

export function beamChimes(f: FrameIn): FrameOut {
  const blooms: number[] = [];
  let pings = 0;
  f.flowerAt.forEach((d, i) => {
    const on = f.reveal >= d - 0.01;
    if (on && !f.litFlowers[i] && !f.over && !f.quiet) blooms.push(i);
    f.litFlowers[i] = on && !f.dark;
  });
  f.mirrorAt.forEach((d, i) => {
    const on = f.reveal >= d - 0.01;
    if (on && !f.litMirrors[i] && !f.quiet && (f.growing || f.reveal < f.total)) pings++;
    f.litMirrors[i] = on && !f.dark;
  });
  const quiet = f.quiet && !(!f.dark && f.reveal >= f.total);
  return { blooms, pings, quiet };
}
