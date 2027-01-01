/**
 * What VoiceOver says for the parts of the screen whose look alone carries the meaning: a level card's badge,
 * the star total, the move counter. Plain functions, so the unit tests can hold the words. See docs/voiceover.md.
 */

/** The star total as it is spoken: "5 of 90 stars". */
export const starTotal = (stars: number, most: number) => `${stars} of ${most} ${most === 1 ? 'star' : 'stars'}`;

/** `n` of a level's `moveNoun`, a plural ("crossings", "switches"): "1 crossing", "2 crossings". */
export const countedMoves = (n: number, moveNoun: string) => `${n} ${n === 1 ? moveNoun.replace(/(ch)es$|s$/, '$1') : moveNoun}`;

/** The top bar's move counter as it is spoken: "3 moves, best 7". */
export const moveCounterName = (n: number, moveNoun: string, best: number) => `${countedMoves(n, moveNoun)}, best ${best}`;

/**
 * A level card's spoken name: its number and title, then what the card shows for it, so a player who
 * can't see the badge hears it: "Level 7: Three Jealous Couples, 2 of 3 stars", "…, not solved yet", "…, locked".
 */
export function levelCardName(entry: { number: number; title: string; level?: unknown }, stars: number, unlocked: boolean) {
  const state = !entry.level ? 'coming soon' : !unlocked ? 'locked' : stars > 0 ? `${stars} of 3 stars` : 'not solved yet';
  return `Level ${entry.number}: ${entry.title}, ${state}`;
}
