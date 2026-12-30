import { expect, test } from '@playwright/test';
import { LEADS, matchLabel, tokens } from '../labelInName';

/**
 * The Voice Control rule itself (e2e/labelInName.ts), held to W3C's examples and to the names the game once had:
 * a control's spoken name starts with the words it shows, as one unbroken run, and only then may say more. No page
 * is opened: this checks the matcher alone, so that a later change can't loosen it unseen.
 */

const check = (shown: string, name: string, lead?: string[]) => matchLabel(tokens(name), tokens(shown), lead);
const passes = (shown: string, name: string, lead?: string[]) => expect(check(shown, name, lead), `"${name}" for "${shown}"`).toMatchObject({ ok: true });
const fails = (shown: string, name: string, why: RegExp, lead?: string[]) => {
  const v = check(shown, name, lead);
  expect(v.ok, `"${name}" for "${shown}" must fail`).toBe(false);
  if (!v.ok) expect(v.why).toMatch(why);
};

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'no page: one project is enough');
});

test('W3C ACT rule 2ee8b8: passed and failed examples', () => {
  passes('Download specification', 'Download specification');
  passes('Next Page', 'next page');
  passes('Search', 'Search');
  // Failed Example 9: a word put between the shown ones.
  fails('Download specification', 'Download the specification', /between/);
  // F96 Example 2.
  fails('Download specification', 'Download gizmo specification', /between/);
  fails('Next', 'Previous', /missing/);
});

test('the shown words come first: detail may follow them, never stand before them', () => {
  passes('Row across ➜ with wolf', 'Row across, with wolf');
  passes('Pour into 3 L ⬅', 'Pour into 3 L, the 3 litre jug');
  passes('Pick 1 or 2 explorers', 'Pick 1 or 2 explorers first, then cross');
  passes('Cast off ➜ Son + Guard', 'Cast off, Son + Guard (the first son)');
  passes('Son', 'Son, the first');
  passes('Levels', 'Levels, back to the map');
  passes('Sail across ➜ 1 explorer + 1 guardian', 'Sail across, 1 explorer + 1 guardian');
  // The names the first version of the check let through.
  fails('Pour into 3 L ⬅', 'Pour into the 3 litre jug', /between/);
  fails('Sail across ➜ 1 explorer + 1 guardian', 'Sail across, 1 explorer and 1 guardian', /between/);
  fails('Cast off ➜ Son + Guard', 'Cast off, First son and Guard', /between/);
  fails('⬅ Cast off Guard', 'Cast off back, Guard', /between/);
  fails('Pick 1 or 2 explorers', 'Cross, pick 1 or 2 explorers first', /not first/);
  fails('Son', 'First son', /not first/);
  fails('Levels', 'Back to levels', /not first/);
  // A word said otherwise, or only part of one.
  fails('Undo', 'Take back last move', /missing/);
  fails('Play', 'Display settings', /missing/);
  fails('Start', 'Restart', /missing/);
  fails('Cross ➜ 10 min ⚠ too long', 'Cross, 10 minutes, more than the torch has left', /missing/);
});

test('the two listed exceptions, and nothing past them', () => {
  // Units of measure said in full.
  expect(check('Cross ➜ 10 min ⚠ too long', 'Cross, 10 minutes, too long: more than the torch has left')).toEqual({ ok: true, by: ['a unit said in full'] });
  expect(check('Zip · 1 min', 'Zip, 1 minute')).toEqual({ ok: true, by: ['a unit said in full'] });
  fails('Zip · 1 min', 'Zip, about 1 minute', /between/);
  // A map card's "Level" before the number it shows: only with the card's lead, only that word.
  const card = LEADS.find((l) => l.selector === '[data-map-card]')!.words;
  expect(check('7 Three Jealous Couples', 'Level 7: Three Jealous Couples, 2 of 3 stars', card)).toMatchObject({ ok: true, by: [expect.stringMatching(/Level/)] });
  passes('LEVEL 7 Three Jealous Couples', 'Level 7: Three Jealous Couples, 2 of 3 stars', card);
  fails('7 Three Jealous Couples', 'Level 7: Three Jealous Couples, 2 of 3 stars', /not first/);
  fails('7 Three Jealous Couples', 'Open level 7: Three Jealous Couples', /not first/, card);
  fails('7 Three Jealous Couples', 'Level 7: The Three Jealous Couples', /between/, card);
});

test('shown words said in another order fail, and the reason says so', () => {
  // All the shown words, at the start, in another order: still a fault, now named as one.
  fails('Fly over', 'Over fly', /^the shown words are said in another order$/);
  fails('Son + Guard', 'Guard Son', /^the shown words are said in another order$/);
  fails('Cast off ➜ Son + Guard', 'Cast off, Guard + Son (the first son)', /^the shown words are said in another order$/);
  fails('Pour into 3 L ⬅', 'Pour into L 3, the 3 litre jug', /^the shown words are said in another order$/);
  // A unit said in full still counts as its short form when the words are swapped.
  fails('Zip · 1 min', 'Zip, minute 1', /^the shown words are said in another order$/);
  // Two riders swapped where the name says one of them again later: once called "words between".
  fails('Cast off ➜ Son + Guard', 'Cast off, Guard + Son, the first son, and the guard', /^the shown words are said in another order$/);
  // Swapped, and not at the start.
  fails('Son + Guard', 'Cast off, Guard + Son', /^the shown words are said in another order, and not first$/);
  // Swapped, with words of the name's own among them: once called "missing".
  fails('Cast off ➜ Son + Guard', 'Cast off, Guard and Son', /^the shown words are said in another order, with words of the name's own among them$/);
  fails('Fly over', 'Over the river, fly', /another order, with words of the name's own among them$/);
  // On a map card, after its listed lead.
  const card = LEADS.find((l) => l.selector === '[data-map-card]')!.words;
  fails('7 Three Jealous Couples', 'Level 7: Jealous Three Couples', /^the shown words are said in another order$/, card);
  // A word said twice is no reorder: one shown word left out is still "missing".
  fails('Cast off ➜ Son + Guard', 'Cast off, Son + Son', /missing/);
  fails('Son + Guard', 'Guard', /missing/);
});
