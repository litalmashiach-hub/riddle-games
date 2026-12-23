/**
 * How loud the whole game plays: set once, where all of its sound goes out.
 *
 * The effects, the music and the levels' own sounds are written at quiet levels, in balance with each other: a
 * level played through comes to about -35 LUFS, which leaves a player at half volume with little to hear. This
 * lifts the finished mix, every sound by the same amount, so the balance stays as it is written: to about -25 LUFS
 * over a level, and about -15 in its loudest usual moment, the win fanfare. docs/music.md ("How loud the game is")
 * says why there and not louder.
 *
 * Behind the gain stands a limiter, for one thing: many copies of a sound in the same instant. All fifteen tiles of
 * level 19 click together after a Restart, and up to eight coins of level 12 land together after a weighing: the
 * copies add up, and would clip once lifted. Single sounds, the fanfare over the music too, pass it as they are, but
 * for level 12's clank of metal (1.5 dB less) and the first tap after the game opens, while the limiter starts.
 */

/** How much louder the whole mix plays than it is written, in decibels. */
export const GAME_GAIN_DB = 10;

/** The limiter: nothing happens below the threshold, and what is above it is held about 2 dB under full scale. */
export const LIMIT = { threshold: -8, knee: 0, ratio: 20, attack: 0.001, release: 0.1 } as const;

/**
 * A browser's compressor also turns everything up, by an amount that follows from its settings (the Web Audio
 * standard's "makeup gain": the full-range gain to the power of -0.6). The gain in front of it leaves this much out.
 */
export const LIMIT_MAKEUP_DB = 0.6 * -LIMIT.threshold * (1 - 1 / LIMIT.ratio);

/**
 * Puts the game's gain and its limiter in front of an engine's speakers, and makes them the engine's `destination`.
 * Every sound, in this package and in each level's own folder, connects itself to `destination`: so none is left
 * behind at its written level, a new level's neither.
 *
 * Throws where a browser has no limiter or refuses it, and has then changed nothing of the engine: `destination` is
 * set last, so the engine still plays, at the written level. sfx.ts, which makes the engine, catches it.
 */
export function liftOutput<C extends BaseAudioContext>(ctx: C): C {
  const lift = ctx.createGain();
  lift.gain.value = 10 ** ((GAME_GAIN_DB - LIMIT_MAKEUP_DB) / 20);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = LIMIT.threshold;
  limiter.knee.value = LIMIT.knee;
  limiter.ratio.value = LIMIT.ratio;
  limiter.attack.value = LIMIT.attack;
  limiter.release.value = LIMIT.release;
  lift.connect(limiter).connect(ctx.destination);
  Object.defineProperty(ctx, 'destination', { configurable: true, value: lift });
  return ctx;
}
