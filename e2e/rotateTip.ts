import type { LevelCase } from './levels';

/** The words of the website's turn-your-phone tip (apps/web/src/screens/PlayScreen.tsx). */
export const ROTATE_TIP = 'Turn your phone sideways for a bigger view';

/**
 * Where the tip gives way on an upright phone, and the next level shows it instead (apps/web/src/tipPlace.ts). Checked,
 * with the reason, by rotate-tip-clear.spec.ts. `text` is "standard" or "largest".
 * - Level 12 at the largest text: its ledger's column leaves the tip no clear place.
 * - Level 5, but at the standard text on a tall phone: under the torch clock the tip would cover the explorers' name
 *   tags, with their minutes.
 */
export function tipGivesWay(level: LevelCase, size: { height: number }, text: string): 'panel' | 'tags' | null {
  if (level.id === 'twelve-coins' && text === 'largest') return 'panel';
  if (level.id === 'bridge-and-torch' && (text === 'largest' || size.height < 700)) return 'tags';
  return null;
}
