import { describe, expect, it } from 'vitest';
import { flyLow } from './flyButton';

/** iPhone screens held sideways, iPads and iPad windows, in points; and the growth at iOS's text sizes (textSize.ts: twice at most). */
const ZOOMED_SE = { width: 568, height: 320 };
const OTHERS = [
  [667, 375], [693, 320], [736, 414], [812, 375], [844, 390], [852, 393], [874, 402], [896, 414], [912, 420], [956, 440],
  [678, 466], [951, 669], [1024, 768], [1133, 744], [1366, 1024], [486, 375], [486, 457], [589, 491],
].map(([width, height]) => ({ width, height }));
const GROWTHS = [1, 19, 21, 23, 28, 33, 40, 47, 53].map((body) => Math.min(2, Math.max(1, body / 17)));

describe('the Fly button on the narrowest iPhone screen', () => {
  it('stands low where its words need two lines: from the second accessibility size up', () => {
    expect(GROWTHS.map((g) => flyLow(ZOOMED_SE, g))).toEqual([false, false, false, false, false, true, true, true, true]);
  });

  it('stands where it always did on every other screen, at every text size', () => {
    for (const s of OTHERS) for (const g of GROWTHS) expect(flyLow(s, g), `${s.width} by ${s.height}, growth ${g.toFixed(2)}`).toBe(false);
  });
});
