import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * A hint's hyphenated words stay whole on one line.
 *
 * Level 29's hint names its toadstools by four rows, two of them hyphenated: "Leap the striped amber cricket from
 * mid-back left to mid-front right". Where the toast's line ran out inside such a word, the browser broke it at its
 * hyphen, "from mid-" on one line and "back left" on the next (667 by 375 at the standard text size, 852 by 393 at
 * the largest). The toast now keeps each hyphenated word on one line (PlayScreen.tsx, hyphenParts.ts), its words
 * and what VoiceOver reads unchanged.
 *
 * This plays level 29 by the hinted win, at the standard and the largest text size, Hint before each move, and
 * reads every hyphenated word of the toast as the browser laid it out: each must lie on one line. Run at 667 by
 * 375, 852 by 393 and 956 by 440, the three iPhone sizes held sideways.
 */

const LEVEL = LEVELS.find((l) => l.number === 29)!;

const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard },
  { name: 'largest', body: SYSTEM_BODY.ax5 },
];

const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

/** The hyphenated words of the toast, each with the number of lines it is laid out on; once the toast has held still. */
async function hyphenWordsAtRest(page: Page) {
  let last = '';
  for (let same = 0, tries = 0; tries < 60; tries++) {
    await page.waitForTimeout(150);
    const look = await page.evaluate(() => {
      const pill = document.querySelector('[data-testid="hint-toast"]') as HTMLElement | null;
      if (!pill) return null;
      const box = pill.getBoundingClientRect();
      const holder = getComputedStyle(pill.parentElement!);
      const rest = Number(holder.opacity) > 0.99 && (holder.transform === 'none' || holder.transform === 'matrix(1, 0, 0, 1, 0, 0)');
      const words: { word: string; lines: number }[] = [];
      const walker = document.createTreeWalker(pill, NodeFilter.SHOW_TEXT);
      // The toast's text, node by node: a word split into spans would not be found here, so the whole text is joined
      // and each word's range is taken across the nodes it spans.
      const nodes: { node: Text; start: number }[] = [];
      let text = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        nodes.push({ node: n as Text, start: text.length });
        text += (n as Text).data;
      }
      const at = (i: number) => {
        let k = 0;
        while (k + 1 < nodes.length && nodes[k + 1].start <= i) k++;
        return { node: nodes[k].node, offset: i - nodes[k].start };
      };
      for (const m of text.matchAll(/[\p{L}\p{N}]+(?:[-\u2010\u2011][\p{L}\p{N}]+)+/gu)) {
        const range = document.createRange();
        const a = at(m.index!);
        const b = at(m.index! + m[0].length - 1);
        range.setStart(a.node, a.offset);
        range.setEnd(b.node, b.offset + 1);
        const tops: number[] = [];
        for (const r of range.getClientRects()) {
          if (r.width < 0.5 || r.height < 0.5) continue;
          if (!tops.some((t) => Math.abs(t - r.top) < r.height / 2)) tops.push(r.top);
        }
        words.push({ word: m[0], lines: tops.length });
      }
      return { text: text.trim(), words, rest, key: `${Math.round(box.left)},${Math.round(box.top)},${Math.round(box.width)},${Math.round(box.height)}` };
    });
    if (!look) return null;
    const key = `${look.key}|${JSON.stringify(look.words)}`;
    same = look.rest && key === last ? same + 1 : 0;
    last = key;
    if (same >= 3) return look;
  }
  throw new Error('the hint never held still');
}

for (const size of TEXT) {
  test(`level 29: at the ${size.name} text size, no hint splits a hyphenated word across lines`, async ({ page }) => {
    const width = page.viewportSize()!.width;
    test.skip(![667, 852, 956].includes(width), 'the three iPhone sizes held sideways');
    await setSystemBodySize(page, size.body);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < LEVEL.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${LEVEL.id}`);
    await waitForSession(page, LEVEL.id);
    await passRulesCard(page, LEVEL.title);
    await page.waitForTimeout(2500);
    const split: string[] = [];
    let seen = 0;
    let step = 0;
    for (; step < 100; step++) {
      if (!(await page.evaluate(() => window.__riddle!.getState().status.kind === 'playing'))) break;
      await hintButton(page).tap();
      await expect(page.getByTestId('hint-toast')).toBeVisible();
      const look = await hyphenWordsAtRest(page);
      if (!look) throw new Error(`the hint of move ${step + 1} went away before it came to rest`);
      seen += look.words.length;
      for (const w of look.words) if (w.lines !== 1) split.push(`before move ${step + 1}, "${look.text}": "${w.word}" on ${w.lines} lines`);
      const move = await page.evaluate(() => window.__riddle!.getState().hint);
      expect(move, `Hint gave a move before move ${step + 1}`).not.toBeNull();
      await playMove(page, move, step + 1);
    }
    expect(await page.evaluate(() => window.__riddle!.getState().status.kind), 'the hints led to the win').toBe('won');
    expect(seen, 'hyphenated words were read in the hints').toBeGreaterThan(0);
    console.log(`[hyphen] level 29 at ${width}, ${size.name} text: ${step} hints, ${seen} hyphenated words, ${split.length} split`);
    expect(split, `level 29 at ${width} by ${page.viewportSize()!.height}, ${size.name} text`).toEqual([]);
  });
}
