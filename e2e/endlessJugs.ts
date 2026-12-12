import type { Locator, Page } from '@playwright/test';
import { expect, passRulesCard, playMove } from './tests/fixtures';

/**
 * Endless Jugs (docs/endless-jugs.md) in the accessibility checks: reduced-motion, color-words and contrast.
 *
 * Its riddles are made in code, so a run is fixed by `?seed=` (website only): run 7 deals the same riddles every time,
 * its first a 4 and a 7 litre jug, measure 1 litre. Nothing here depends on which riddle is dealt: a riddle is won by a
 * search over the game's own rules, a jug is found by the litres it holds, and a button by the hint's words.
 * `?debug` gives the play session and the camera (fixtures.ts), as the levels' checks use them.
 */
export const ENDLESS_SEED = 7;
export const ENDLESS_URL = `?seed=${ENDLESS_SEED}&debug&quality=low#/endless`;

export type JugId = 'small' | 'big';

/** Waits for riddle `n`'s rules card, taps "Let's go!" and waits until the loading curtain has gone. */
export async function passRiddleCard(page: Page, n: number) {
  await expect(page.getByRole('dialog', { name: `Rules: riddle ${n}, Endless Jugs` })).toBeVisible({ timeout: 60_000 });
  await passRulesCard(page, 'Endless Jugs');
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 60_000 });
}

/** The riddle's jugs, by their size in litres, and its goal: from the game's own rules, filling each jug from empty. */
export async function riddleOf(page: Page): Promise<{ small: number; big: number }> {
  return page.evaluate(() => {
    const { level, history } = window.__riddle!.getState() as any;
    const full = (jug: string) => level.rules.apply(history[0], level.rules.legalMoves(history[0]).find((m: any) => m.kind === 'fill' && m.jug === jug))[jug] as number;
    return { small: full('small'), big: full('big') };
  });
}

/** The fewest moves that win the riddle on the screen from where it stands: a search over the game's own rules. */
export async function winningMoves(page: Page): Promise<unknown[]> {
  const path = await page.evaluate(() => {
    const { level, history } = window.__riddle!.getState() as any;
    const rules = level.rules;
    const key = (s: unknown) => JSON.stringify(s);
    const start = history[history.length - 1];
    const from = new Map<string, { prev: string; move: unknown } | null>([[key(start), null]]);
    let edge = [start];
    while (edge.length) {
      const next: unknown[] = [];
      for (const s of edge) {
        for (const m of rules.legalMoves(s)) {
          const t = rules.apply(s, m);
          if (from.has(key(t))) continue;
          from.set(key(t), { prev: key(s), move: m });
          if (rules.status(t).kind === 'won') {
            const moves: unknown[] = [];
            for (let k = key(t); from.get(k); k = from.get(k)!.prev) moves.unshift(from.get(k)!.move);
            return moves;
          }
          next.push(t);
        }
      }
      edge = next;
    }
    return null;
  });
  expect(path, 'the riddle can be won').not.toBeNull();
  return path!;
}

/** Wins the riddle on the screen in its fewest moves, through the debug hook, and waits for the win card. */
export async function winRiddle(page: Page) {
  for (const [i, move] of (await winningMoves(page)).entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
}

/** Where each jug stands in the yard, the same in every riddle: levels/03-two-jugs/src/layout.ts (HOME, 0.3 above its base). */
const JUG_AT: Record<JugId, [number, number, number]> = { small: [4.15, 0.9, 0.7], big: [5.45, 0.9, 0.7] };

/**
 * Taps a jug in the 3D scene, where the camera draws it, and waits until its buttons show over it. A tap on a held jug
 * would put it down, so this waits until no jug is held (a move, or a refused one, puts it down) and the game takes a
 * touch again.
 */
export async function pickUp(page: Page, jug: JugId) {
  await expect(jugButtons(page), 'no jug is held').toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.__riddle!.getState().busy), { message: 'the game takes a touch again', timeout: 30_000 }).toBe(false);
  await page.waitForTimeout(600);
  const at = await page.evaluate((w) => {
    const { camera } = window.__camera!;
    camera.updateMatrixWorld();
    const v = camera.position.clone().set(w[0], w[1], w[2]).project(camera);
    const r = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, JUG_AT[jug]);
  await page.touchscreen.tap(at.x, at.y);
  await expect(page.getByRole('button', { name: 'Fill at pump', exact: true }), `the ${jug} jug's buttons show`).toBeVisible({ timeout: 20_000 });
}

/** The jug that holds `litres` when full. */
export async function jugOfSize(page: Page, litres: number): Promise<JugId> {
  const r = await riddleOf(page);
  expect([r.small, r.big], `a jug of ${litres} litres`).toContain(litres);
  return r.small === litres ? 'small' : 'big';
}

/**
 * The spoken name of the button over a held jug for a move that the moves list or the hint names ("Pour the 4 litre
 * jug into the 7 litre jug"). A pour's starts with the words it shows, "Pour into 7 L", where Voice Control asks for
 * that ("Pour into 7 L, the 7 litre jug"), or else names the jug alone ("Pour into the 7 litre jug"): both are taken.
 */
export function jugButtonFor(said: string): RegExp {
  if (/^Fill /.test(said)) return /^Fill at pump$/;
  if (/^Empty /.test(said)) return /^Empty in river$/;
  const into = said.match(/ into the (\d+) litre jug$/);
  expect(into, `a move's words: "${said}"`).not.toBeNull();
  return pourInto(Number(into![1]));
}

/** The spoken name of the button that pours the held jug into the one of `litres` (see `jugButtonFor`). */
export const pourInto = (litres: number) => new RegExp(`^Pour into (${litres} L, )?the ${litres} litre jug$`);

/** The buttons that float over a held jug. */
export const jugButtons = (page: Page): Locator => page.locator('.jugs-act');

/**
 * Taps Hint, and then the jug that the hint's words name, so that the jug's buttons show with the hinted one in gold.
 * Returns the hint's words (without the bulb) and the button that they name.
 */
export async function hintedJugButton(page: Page): Promise<{ said: string; button: Locator }> {
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Hint' }).filter({ visible: true }).tap();
  const hint = page.getByTestId('hint-spoken');
  await expect(hint, 'the hint names a jug by its size').toContainText(/the \d+ litre jug/);
  const said = (await hint.innerText()).replace(/^\W+/, '').trim();
  await pickUp(page, await jugOfSize(page, Number(said.match(/the (\d+) litre jug/)![1])));
  const name = jugButtonFor(said);
  const button = jugButtons(page).and(page.getByRole('button', { name }));
  await expect(button, `the hinted move's button, ${name} (the hint said "${said}")`).toBeVisible({ timeout: 20_000 });
  return { said, button };
}
