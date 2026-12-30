/**
 * The sizes and shapes of Hint's marks in the scene. No React and no Three.js in here, so that a
 * level's unit tests can read the very numbers the scene draws.
 *
 * A hint mark is gold with a dark edge all round: the gold shows on dim ground, the dark edge on pale
 * or yellow ground, so the mark never rests on its colour alone.
 */
export const HINT_GOLD = '#ffd166';
/** The dark edge round a mark, whatever the mark's own colour. */
export const HINT_EDGE = '#3a2108';

export interface RingBands {
  /** The coloured band runs from `inner` to `outer`. */
  inner: number;
  outer: number;
  /** A dark edge this wide lies inside `inner` and outside `outer`. */
  edge: number;
}

/**
 * The band of a ring that is asked for with this radius.
 *
 * The band's inside stays where it always was (78% of the radius), so a ring covers no more of the
 * thing it is drawn around. A wide ring keeps its old width. A small one, round a figure that is a
 * few points wide on an iPhone, gets a band of at least 0.15, which is about twice as wide as before,
 * and grows outward.
 */
export function ringBands(radius: number): RingBands {
  const inner = radius * 0.78;
  const band = Math.max(0.15, radius * 0.22);
  const edge = Math.min(0.06, Math.max(0.035, radius * 0.05));
  return { inner, outer: inner + band, edge };
}

/**
 * A ring that marks a pick (a ring in another colour than Hint's gold) is drawn dashed: broken into
 * short pieces with a clear gap between them, each piece with the dark edge all round it. Hint's own
 * ring stays whole. So the two differ by shape and not by colour alone, and a player who can't tell
 * green from gold (red-green colour-blindness) still sees which is the pick and which is Hint's.
 */
export interface PickDashes {
  /** How many pieces the band is broken into: an even number, at least PICK_DASH_MIN. */
  count: number;
  /** How long each piece's coloured part is, along the middle of the band, in scene units. */
  dash: number;
  /** How long the clear gap between two pieces is, along the middle of the band, dark edges left out. */
  gap: number;
}

/** A dashed ring is broken into this many pieces at least, so it reads as dashes even round a small figure. */
export const PICK_DASH_MIN = 6;
/** And at most this many, so the pieces stay longer than the band is wide on a large ring. */
export const PICK_DASH_MAX = 16;

/** The pieces of a dashed ring asked for with this radius: see PickDashes. */
export function pickDashes(radius: number): PickDashes {
  const b = ringBands(radius);
  const width = b.outer - b.inner;
  const mid = (b.inner + b.outer) / 2;
  const around = 2 * Math.PI * mid;
  // A piece and its gap take about three band widths, rounded to an even count so the ring looks the same both ways.
  const count = Math.min(PICK_DASH_MAX, Math.max(PICK_DASH_MIN, 2 * Math.round(around / (width * 3) / 2)));
  // The clear gap is most of a band width wide: plainly open, not a hairline, on the smallest ring at the small iPhone size.
  const gap = width * 0.75;
  // Each piece's dark end is as wide as the edge even at the inside of the band, so a little wider along its middle.
  const dash = around / count - gap - (2 * b.edge * mid) / b.inner;
  return { count, dash, gap };
}

/**
 * How far a mark's gentle pulse swells and shrinks it: from 1 - HINT_SWELL to 1 + HINT_SWELL of its size,
 * about once in 1.26 seconds. A test that aims at a mark aims where the band lies at both ends of the swell.
 */
export const HINT_SWELL = 0.08;

/** The ring's opacity swings between these, about once in 1.3 seconds: it never fades away. */
export const RING_OPACITY = { low: 0.82, high: 1 };

/**
 * The band of a halo: a ring that stands upright round a figure and faces the camera. It is drawn over
 * the figure, so it is thinner than a ring on the ground and hides little of what it circles.
 */
export function haloBands(radius: number): RingBands {
  return { inner: radius - 0.09, outer: radius, edge: 0.035 };
}

/** The outer dark edge of a hinted label's band lies this many page pixels outside the label. */
export const HINT_LABEL_BAND = 6.5;
/** A hinted label swells to this size and back, in the ring's own rhythm. */
export const HINT_LABEL_SWELL = 1.1;

/**
 * For a name label drawn over the scene (a `<div>` in drei's `<Html>`): spread these over the label's
 * own style while Hint points at its figure. The label gets the ring's look, a gold band with a dark
 * edge inside and outside, and swells a little in the ring's own rhythm. It takes up no more room in
 * the page, so labels that step aside for each other stay where they are.
 * A filled gold or green label means "picked" in some levels: this is a band round the label, not a fill.
 */
export const HINT_LABEL_STYLE = {
  boxShadow: `0 0 0 1.5px ${HINT_EDGE}, 0 0 0 5px ${HINT_GOLD}, 0 0 0 ${HINT_LABEL_BAND}px ${HINT_EDGE}, 0 3px 10px 6px rgba(0,0,0,.3)`,
  animation: 'riddle-hint-label 1.26s ease-in-out infinite',
} as const;

/**
 * How far a hinted label's band reaches past the label's own box, in page pixels, at the top of its
 * swell. The band "takes up no room in the page", so labels that step aside for each other only keep
 * clear of it if they are told: grow the hinted label's box by this much before spreading the labels.
 */
export function hintLabelReach(width: number, height: number): { x: number; y: number } {
  return {
    x: HINT_LABEL_BAND * HINT_LABEL_SWELL + (width * (HINT_LABEL_SWELL - 1)) / 2,
    y: HINT_LABEL_BAND * HINT_LABEL_SWELL + (height * (HINT_LABEL_SWELL - 1)) / 2,
  };
}

// The label's swell. Someone who asked their device for less motion gets the band alone.
if (typeof document !== 'undefined' && !document.getElementById('riddle-hint-label')) {
  const style = document.createElement('style');
  style.id = 'riddle-hint-label';
  style.textContent = `@media (prefers-reduced-motion: no-preference) { @keyframes riddle-hint-label { 0%, 100% { transform: scale(1); } 50% { transform: scale(${HINT_LABEL_SWELL}); } } }`;
  document.head.appendChild(style);
}
