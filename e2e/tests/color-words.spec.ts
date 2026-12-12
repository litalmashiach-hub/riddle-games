import type { Page } from '@playwright/test';
import { ENDLESS_URL, expectGoldWithWords, firstJugButtonLooks, hintedJugButton, type JugButtonLook, type JugId, jugButtonFor, jugButtonLooks, jugButtons, jugOfSize, passRiddleCard, pickUp, pourInto, riddleOf, watchHintArrival, winningMoves, winRiddle } from '../endlessJugs';
import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test } from './fixtures';

/**
 * Cues that once leaned on colour alone now say it in words too, for a player who can't tell some colours apart
 * (a color-blind check of every level, 11 Dec 2026):
 *
 * - Level 11: the Cast off button turns pink when the crew aboard breaks a rule, and gold when it can go. To a player
 *   who can't tell blue from yellow those look the same, so the button also says "✕ can’t go", and VoiceOver says
 *   "can’t go" with it. Its spoken name starts with the words it shows, then says which son or daughter
 *   rides ("Cast off, Son + Guard (the first son)"), so two of a kind aboard are told apart.
 * - Levels 13 and 23: green and orange frogs look alike to a player who can't tell red from green. The rules card
 *   names each team's badge too, the green frogs' flower and the orange frogs' crown, as do Hint's words.
 *
 * - Endless Jugs: its two jugs differ by the colour of their feet, green and red, which look alike to a player who
 *   can't tell red from green; the jug that reaches the goal turns its label gold; the move Hint points to is the gold
 *   one of the buttons over a jug; and a move that would do nothing is greyed. Each is said in words as well: the label
 *   over each jug says its size and what it holds, the goal's pill says the litres, Hint's words name the move and the
 *   jugs by their sizes, and a greyed move says why when it is tapped. Run 7 (`?seed=7`) is played, so the same riddles
 *   come every time.
 *
 * Level 10's cog names and the frogs' hint words are pinned by the levels' own unit tests.
 */

const level = (n: number) => LEVELS.find((l) => l.number === n)!;

/** An iPad held sideways, its smallest window. */
const IPAD = { width: 1024, height: 768 };

/**
 * When the hinted jug button's looks are read, in ms after its buttons show: at once, and twice more while the
 * player looks for it, so that gold or a pulse that fades, or comes late, is seen.
 */
const READS = [0, 3000, 6000];

async function open(page: Page, n: number) {
  const l = level(n);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((x) => x.number < n).map((x) => [x.id, 3])));
  await page.goto(`?quality=low#/level/${l.id}`);
  return l;
}

/** Presses a button as VoiceOver would: focus on it, then Enter. */
async function press(page: Page, name: string) {
  const b = page.getByRole('button', { name, exact: true });
  await expect(b).toBeVisible();
  await b.focus();
  await b.press('Enter');
}

test('level 11: the Cast off button says in words when the crew aboard can’t go', async ({ page }) => {
  const l = await open(page, 11);
  await passRulesCard(page, l.title);
  const castOff = page.getByRole('button', { name: /^Cast off, / });
  await expect(castOff).toHaveAccessibleName('Cast off, tap people to board');
  await expect(castOff).not.toContainText('can’t go');

  // A son can't steer: the raft can't go with him alone.
  await press(page, 'Son, the first');
  await expect(castOff).toHaveAccessibleName('Cast off, can’t go: Son (the first son)');
  await expect(castOff.locator('div')).toHaveText('✕ can’t go: Son');

  // With the guard to steer, it can.
  await press(page, 'Guard');
  await expect(castOff).toHaveAccessibleName('Cast off, Son + Guard (the first son)');
  await expect(castOff.locator('div')).toHaveText('Son + Guard');

  // The longest crew that can't go, the two daughters, still fits on the screen in one line. Both daughters
  // aboard need no word on which: the spoken name is the shown words.
  await press(page, 'Son, the first');
  await press(page, 'Guard');
  await expect(castOff).toHaveAccessibleName('Cast off, tap people to board');
  await press(page, 'Daughter, the first');
  await press(page, 'Daughter, the second');
  await expect(castOff).toHaveAccessibleName('Cast off, can’t go: Daughter + Daughter');
  await expect(castOff.locator('div')).toHaveText('✕ can’t go: Daughter + Daughter');
  await expect(castOff).toBeInViewport({ ratio: 1 });
  const lines = await castOff.locator('div').evaluate((d) => Math.round(d.getBoundingClientRect().height / parseFloat(getComputedStyle(d).lineHeight)));
  expect(lines, 'lines of the crew under Cast off').toBe(1);

  // A press still gives the reason, and casts nothing off.
  await castOff.focus();
  await castOff.press('Enter');
  await expect(page.getByText('Only Dad, Mom or the guard can steer.')).toBeVisible();
});

for (const [n, count] of [
  [13, 'Three'],
  [23, 'Four'],
] as const) {
  test(`level ${n}: the rules card names each frog team's badge as well as its colour`, async ({ page }) => {
    const l = await open(page, n);
    const card = page.getByRole('dialog', { name: `Rules: level ${n}, ${l.title}` });
    await expect(card).toBeVisible();
    await expect(card).toContainText(`${count} green frogs with flowers and ${count.toLowerCase()} orange frogs with crowns want to swap sides of the lagoon.`);
  });
}

test.describe('Endless Jugs', () => {
  /** The riddle's goal, as its rules card says it. */
  let goal = 0;
  test.beforeEach(async ({ page }) => {
    await page.goto(ENDLESS_URL);
    const card = page.getByRole('dialog', { name: 'Rules: riddle 1, Endless Jugs' });
    await expect(card).toBeVisible({ timeout: 60_000 });
    goal = Number((await card.innerText()).match(/Get exactly (\d+) litres? of water into one jug\./)?.[1]);
    expect(goal, 'the goal on the rules card').toBeGreaterThan(0);
    await passRiddleCard(page, 1);
  });

  const label = (page: Page, litres: number) => page.getByRole('img', { name: new RegExp(`^${litres} litre jug: `) });

  test('each jug says its size and what it holds in words, and so do the gold label and the pill of the jug that reaches the goal', async ({ page }) => {
    const { small, big } = await riddleOf(page);
    for (const cap of [small, big]) {
      await expect(label(page, cap), `the label over the ${cap} litre jug`).toHaveAccessibleName(`${cap} litre jug: empty`);
      await expect(label(page, cap)).toHaveText(`0 / ${cap} L`);
      await expect(label(page, cap)).toBeVisible();
    }
    await winRiddle(page);
    // One jug holds the goal: its label says so in numbers, and the pill over it in words.
    const held = await page.evaluate(() => {
      const { history } = window.__riddle!.getState() as any;
      return history[history.length - 1] as { small: number; big: number };
    });
    const winner = held.small === goal ? small : big;
    expect([held.small, held.big], 'the jugs at the win').toContain(goal);
    await expect(label(page, winner), `the label over the ${winner} litre jug, at the goal`).toHaveText(`${goal} / ${winner} L`);
    await expect(page.getByRole('img', { name: `${goal} ${goal === 1 ? 'litre' : 'litres'}!`, exact: true }), 'the pill over the jug at the goal').toHaveText(`${goal} L! 🎉`);
  });

  /**
   * How the hinted move's button `named` stands out over the jug, read again at each time in `READS` from now (with
   * the hint's words up all along): it is drawn gold, and no other button is, live or greyed; no other wears its ring;
   * and the pulse sits on it alone. This spec runs with Reduce Motion off, so the hinted button must pulse: a hint whose
   * pulse has left its button, or gone to another, fails, as does gold that fades or comes late. Gold greyed by a filter,
   * or faded by opacity on the button or a box that holds it, is no gold, and nothing pulses inside another button.
   * Before the reads, the buttons' look as they were put on the page is checked too: gold from the first frame, which
   * a read after the button shows can't tell from gold a second late where the page is slow (an iPad's size). That is
   * for buttons put on the page with the hint already given; `asPut: false` leaves it out, where Hint came with the
   * buttons already up (its gold's arrival is checked by `expectGoldWithWords` there). Returns the last read.
   */
  async function expectHintedLooks(page: Page, named: string, { asPut = true }: { asPut?: boolean } = {}) {
    if (asPut) {
      const first = await firstJugButtonLooks(page, named);
      const firstSeen = `the buttons over the jug, as they were put on the page: ${JSON.stringify(first)}`;
      const firstOwn = first.find((l) => l.name === named);
      expect(firstOwn?.gold, `"${named}", the hinted move's button, is gold as it is put on the page (${firstSeen})`).toBe(true);
      expect(firstOwn?.veils, `what greys or fades the gold of "${named}" as it is put on the page (${firstSeen})`).toEqual([]);
      expect(first.filter((l) => l.name !== named && l.gold).map((l) => l.name), `other buttons drawn gold as they are put on the page (${firstSeen})`).toEqual([]);
    }
    let last: { looks: JugButtonLook[]; own: JugButtonLook; seen: string } | undefined;
    let waited = 0;
    for (const at of READS) {
      await page.waitForTimeout(at - waited);
      waited = at;
      const when = at ? `${at / 1000} s on` : 'at once';
      const looks = await jugButtonLooks(page);
      const seen = `the buttons over the jug, ${when}: ${JSON.stringify(looks)}`;
      const own = looks.find((l) => l.name === named);
      expect(own, `"${named}" over the jug (${seen})`).toBeDefined();
      expect(own!.gold, `"${named}", the hinted move's button, is drawn gold, ${when} (${seen})`).toBe(true);
      expect(own!.veils, `what greys or fades the gold of "${named}", ${when} (${seen})`).toEqual([]);
      expect(looks.filter((l) => l.name !== named && l.gold).map((l) => l.name), `other buttons drawn gold, ${when} (${seen})`).toEqual([]);
      expect(looks.filter((l) => l.name !== named && l.ring === own!.ring).map((l) => l.name), `other buttons with the gold one's ring, ${own!.ring}, ${when} (${seen})`).toEqual([]);
      // Where the pulse sits: on the hinted button, running, and on no other button, by any name.
      expect(own!.pulse, `"${named}", the hinted move's button, has the pulse, ${when} (${seen})`).not.toBe('none');
      expect(own!.moving, `"${named}", the hinted move's button, pulses, ${when} (${seen})`).toBe(true);
      expect(looks.filter((l) => l.name !== named && (l.pulse !== 'none' || l.moving)).map((l) => l.name), `other buttons that pulse, ${when} (${seen})`).toEqual([]);
      // Nor inside another button: on its words, its emoji or its ::before and ::after.
      expect(looks.filter((l) => l.name !== named && l.inside.length).map((l) => `${l.name} (${l.inside.join('; ')})`), `other buttons with something pulsing inside, ${when} (${seen})`).toEqual([]);
      last = { looks, own: own!, seen };
    }
    return last!;
  }

  // At the project's iPhone size, and once at an iPad's smallest window held sideways, where the buttons stand one above
  // the other (in the `iphone-landscape` project alone, so it runs once).
  for (const ipad of [false, true]) {
    test.describe(ipad ? 'on an iPad' : 'at the project\'s size', () => {
      if (ipad) test.use({ viewport: IPAD });
      test(`the move Hint points to is said in words, and its gold button is the one the words name${ipad ? ', on an iPad' : ''}`, async ({ page }) => {
        test.skip(ipad && test.info().project.name !== 'iphone-landscape', 'the iPad size is set here: one project is enough');
        // Asked where two or more of the jug's buttons are live: at a riddle's start the hint is a Fill and the jug's other
        // buttons are greyed, so there the hinted button looks unlike the rest with or without its gold.
        const { said, button } = await hintedJugButton(page, { live: 2 });
        const named = (await button.getAttribute('aria-label'))!;
        // The gold and the pulse, at once and again while the player looks for the button (six seconds).
        const { looks, own, seen } = await expectHintedLooks(page, named);
        // The words stay up while the player looks for the button: until a move, or their own ✕.
        await expect(page.getByTestId('hint-toast'), 'the hint\'s words, six seconds on').toContainText(said);
        expect(looks.filter((l) => l.live).length, `live buttons over the jug (${seen})`).toBeGreaterThanOrEqual(2);
        // And it is drawn unlike every other button over the jug.
        expect(looks.filter((l) => l.background === own.background).map((l) => l.name), `buttons with the background of "${named}" (${seen})`).toEqual([named]);
      });

      test(`the riddle's first hint, a Fill, is said in words and its own button is drawn gold${ipad ? ', on an iPad' : ''}`, async ({ page }) => {
        test.skip(ipad && test.info().project.name !== 'iphone-landscape', 'the iPad size is set here: one project is enough');
        // At the start, before any move. The jug's other buttons are greyed here, so the hinted one would look unlike
        // them with or without its gold: what is checked is that its own background is gold, every colour of it.
        const { said, button } = await hintedJugButton(page);
        expect(said, 'the first hint, with both jugs empty').toMatch(/^Fill the \d+ litre jug$/);
        expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'moves made before the first hint').toBe(0);
        const named = (await button.getAttribute('aria-label'))!;
        const { own, seen } = await expectHintedLooks(page, named);
        expect(own.live, `"${named}", the hinted move's button, is live (${seen})`).toBe(true);
        expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'moves made while the hint was read').toBe(0);
      });

      test(`Hint tapped with a jug already held turns that jug's button gold with its words${ipad ? ', on an iPad' : ''}`, async ({ page }) => {
        test.skip(ipad && test.info().project.name !== 'iphone-landscape', 'the iPad size is set here: one project is enough');
        // The jug the first hint will name: the first move of the fewest that win, by the same search as the game's
        // Hint (the engine's `solve`). It is held, its buttons up and none gold, and then Hint is tapped: the gold
        // comes to a button already on the page, which no first look sees.
        const [first] = (await winningMoves(page)) as { jug: JugId }[];
        await page.waitForTimeout(1500);
        await pickUp(page, first.jug);
        const before = await jugButtonLooks(page);
        expect(before.filter((l) => l.gold).map((l) => l.name), `buttons drawn gold before Hint is tapped (${JSON.stringify(before)})`).toEqual([]);
        await watchHintArrival(page);
        await page.getByRole('button', { name: 'Hint' }).filter({ visible: true }).tap();
        const hint = page.getByTestId('hint-spoken');
        await expect(hint, 'the hint names a jug by its size').toContainText(/the \d+ litre jug/);
        const said = (await hint.innerText()).replace(/^\W+/, '').trim();
        expect(await jugOfSize(page, Number(said.match(/the (\d+) litre jug/)![1])), `the jug the hint names ("${said}") is the one held`).toBe(first.jug);
        await expect(jugButtons(page), 'the held jug\'s buttons, still up after the tap on Hint').toHaveCount(3);
        const button = jugButtons(page).and(page.getByRole('button', { name: jugButtonFor(said) }));
        await expect(button, `the hinted move's button (the hint said "${said}")`).toBeVisible();
        const named = (await button.getAttribute('aria-label'))!;
        // The gold comes with the words, whole, and then holds as in the tests above.
        await expectGoldWithWords(page, named);
        await expectHintedLooks(page, named, { asPut: false });
        await expect(page.getByTestId('hint-toast'), 'the hint\'s words, six seconds on').toContainText(said);
        expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'moves made while the hint was read').toBe(0);
      });
    });
  }

  test('a greyed move says in words why it can\'t be made', async ({ page }) => {
    const { small, big } = await riddleOf(page);
    await page.waitForTimeout(1000);
    const button = (name: RegExp) => jugButtons(page).and(page.getByRole('button', { name }));
    // An empty jug: nothing to empty, nothing to pour. VoiceOver says such a button is dimmed.
    for (const [name, why] of [
      [/^Empty in river$/, "It's already empty!"],
      [pourInto(big), 'Nothing to pour!'],
    ] as const) {
      // A refused move puts the jug down: it is picked up again for each.
      await pickUp(page, 'small');
      await expect(button(name), `${name} over the empty ${small} litre jug`).toHaveAttribute('aria-disabled', 'true');
      // A greyed button still takes a tap (Playwright would wait for it to be enabled first).
      await button(name).tap({ force: true });
      await expect(page.getByText(why), `the words when ${name} is tapped`).toBeVisible();
    }
    // A full jug: nothing to fill.
    await playMove(page, { kind: 'fill', jug: 'small' }, 1);
    await page.waitForTimeout(800);
    await pickUp(page, 'small');
    await expect(button(/^Fill at pump$/), `"Fill at pump" over the full ${small} litre jug`).toHaveAttribute('aria-disabled', 'true');
    await button(/^Fill at pump$/).tap({ force: true });
    await expect(page.getByText(`It's already full! ${small} of ${small} litres`)).toBeVisible();
  });
});
