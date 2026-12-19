/**
 * How long each gag of level 8 lasts, and how long it holds the next tap. Plain numbers, with no React or
 * Three.js, so that the tests can read them too (e2e/taps/tests/level-8-gag-taps.spec.ts).
 */

export type GagKind = 'burp' | 'empty';

/** A full flask burps: it squashes and stretches for this long. */
export const BURP_MS = 900;
/** An empty flask flips over and shakes for this long. */
export const EMPTY_MS = 1350;
/** When, inside the "empty" gag, the flask hangs upside down and the drop falls. */
export const EMPTY_DROP_AT = 520;

/** How long the flask moves in a gag of this kind, with Reduce Motion off. */
export const gagMs = (kind: GagKind) => (kind === 'burp' ? BURP_MS : EMPTY_MS);

/**
 * Whether a gag still holds the next tap. A tap is held off only while the gag's flask moves: a tap then
 * would pick a flask that is upside down or squashed. With Reduce Motion on the flask stays still through
 * the gag (FlaskActor in Scene.tsx), so the next tap is taken at once. The gag's sound, words and the
 * alchemist's quip go on; they take no tap.
 */
export function gagHoldsTaps(gags: readonly { kind: GagKind; t0: number }[], now: number, reduceMotion: boolean): boolean {
  if (reduceMotion) return false;
  return gags.some((g) => now - g.t0 < gagMs(g.kind));
}
