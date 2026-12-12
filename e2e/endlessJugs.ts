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
 *
 * `live`: how many of the buttons over that jug must be live (not greyed). At a riddle's start the hint is a Fill, and
 * with both jugs empty Pour and Empty are greyed, so the hinted button would look unlike the others with or without its
 * gold. Asked for 2 or more, this plays the hinted move by a tap on its button, and asks again, until the hinted jug's
 * buttons give that choice (at most `MOST_MOVES_FOR_A_CHOICE` moves): there gold alone tells the hinted move apart.
 */
export async function hintedJugButton(page: Page, { live = 1 }: { live?: number } = {}): Promise<{ said: string; button: Locator }> {
  const hint = page.getByTestId('hint-spoken');
  await watchFirstLooks(page);
  for (let moves = 0; ; moves++) {
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Hint' }).filter({ visible: true }).tap();
    await expect(hint, 'the hint names a jug by its size').toContainText(/the \d+ litre jug/);
    const said = (await hint.innerText()).replace(/^\W+/, '').trim();
    await pickUp(page, await jugOfSize(page, Number(said.match(/the (\d+) litre jug/)![1])));
    const name = jugButtonFor(said);
    const button = jugButtons(page).and(page.getByRole('button', { name }));
    await expect(button, `the hinted move's button, ${name} (the hint said "${said}")`).toBeVisible({ timeout: 20_000 });
    const lit = await jugButtons(page).evaluateAll((bs) => bs.filter((b) => b.getAttribute('aria-disabled') !== 'true').length);
    if (lit >= live) return { said, button };
    expect(moves, `a position within ${MOST_MOVES_FOR_A_CHOICE} hinted moves where the hinted jug has ${live} live buttons (now ${lit}, the hint said "${said}")`).toBeLessThan(MOST_MOVES_FOR_A_CHOICE);
    // The hinted move, by a tap on its button: the position moves on, and the hint's words go with it. The gold button
    // pulses (with Reduce Motion off), so it is never still enough for Playwright's wait: it is tapped where it stands.
    const before = await page.evaluate(() => window.__riddle!.getState().moves.length);
    await button.tap({ force: true });
    await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length), { message: `the tap on ${name} made the move` }).toBe(before + 1);
    await expect(hint, 'the hint\'s words go with the move').not.toContainText(said);
  }
}

/** How many hinted moves `hintedJugButton` may play to reach a choice of buttons. From the start one is enough: a Fill. */
const MOST_MOVES_FOR_A_CHOICE = 4;

/** A CSS colour (`rgb(…)` or `rgba(…)`) is gold: a warm yellow or amber, strongly coloured, neither dark nor washed out. */
function isGold(color: string): boolean {
  const n = color.match(/[\d.]+/g)?.map(Number);
  if (!n || n.length < 3 || (n.length > 3 && n[3] === 0)) return false;
  const [r, g, b] = n.slice(0, 3).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return false;
  const s = (max - min) / (1 - Math.abs(2 * l - 1));
  const h = max === r ? 60 * (((g - b) / (max - min) + 6) % 6) : max === g ? 60 * ((b - r) / (max - min) + 2) : 60 * ((r - g) / (max - min) + 4);
  return h >= 30 && h <= 60 && s >= 0.6 && l >= 0.4 && l <= 0.85;
}

/** How a button over a held jug is drawn, as the player sees it. */
export type JugButtonLook = {
  name: string;
  live: boolean;
  gold: boolean;
  background: string;
  ring: string;
  pulse: string;
  moving: boolean;
  /** Each animation that runs now inside the button, on what it holds or on its ::before and ::after ("span: jugs-pulse"). */
  inside: string[];
  /**
   * What dims or greys its colours, as the player sees them: a filter or an opacity below 1 on the button or on any box
   * that holds it (opacities multiply down to the button), and a background colour that lets the scene through. None: [].
   */
  veils: string[];
};

/** What the page reads of one button: `JugButtonLook` before its colours are judged. */
type RawJugLook = Omit<JugButtonLook, 'gold' | 'background' | 'veils'> & { image: string; color: string; holders: string[] };

/**
 * Puts `window.__jugLook`, the reader of one button's look, in the page, once per page load, so that `jugButtonLooks`
 * and the first-look watch (`watchFirstLooks`) read alike.
 */
async function defineJugLook(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __jugLook?: (b: Element) => unknown };
    if (w.__jugLook) return;
    w.__jugLook = (b: Element) => {
      const st = getComputedStyle(b);
      const own = (a: Animation) => {
        const e = a.effect as KeyframeEffect | null;
        return e?.target === b && !e.pseudoElement;
      };
      const running = b.getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
      const inside = running.filter((a) => !own(a)).map((a) => {
        const e = a.effect as KeyframeEffect | null;
        const where = e?.target ? `${e.target.tagName.toLowerCase()}${e.pseudoElement ?? ''}` : 'no element';
        return `${where}: ${(a as CSSAnimation).animationName ?? (a.id || 'a script animation')}`;
      });
      // Filters and opacities, on the button and on every box that holds it, up to the page itself.
      const holders: string[] = [];
      let opacity = 1;
      for (let e: Element | null = b; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        const who = e === b ? 'the button' : `a box that holds it (${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? `.${e.className.trim().split(/\s+/).join('.')}` : ''})`;
        if (s.filter !== 'none') holders.push(`filter on ${who}: ${s.filter}`);
        if (Number(s.opacity) !== 1) holders.push(`opacity on ${who}: ${s.opacity}`);
        opacity *= Number(s.opacity);
      }
      if (opacity !== 1) holders.push(`drawn at ${Math.round(opacity * 1000) / 1000} opacity in all`);
      return {
        name: b.getAttribute('aria-label') ?? '',
        live: b.getAttribute('aria-disabled') !== 'true',
        image: st.backgroundImage,
        color: st.backgroundColor,
        ring: st.borderTopColor,
        pulse: st.animationName,
        moving: running.some(own),
        inside,
        holders,
      };
    };
  });
}

/** A CSS colour's alpha: 1 for `rgb(…)`. */
const alphaOf = (color: string) => {
  const n = color.match(/[\d.]+/g)?.map(Number) ?? [];
  return n.length > 3 ? n[3] : 1;
};

function judgeLook({ image, color, holders, ...rest }: RawJugLook): JugButtonLook {
  const stops = image === 'none' ? [] : (image.match(/rgba?\([^)]*\)/g) ?? []);
  const gold = stops.length ? stops.every(isGold) : isGold(color);
  const clear = (stops.length ? stops : [color]).filter((c) => alphaOf(c) < 1);
  const veils = [...holders, ...(clear.length ? [`a background that lets the scene through: ${clear.join(', ')}`] : [])];
  return { ...rest, gold, background: image === 'none' ? color : image, veils };
}

/**
 * How each button over the held jug is drawn. `gold`: its background is gold, every colour of its gradient (or its
 * plain colour when it has no gradient). `ring` is its border's colour, and `pulse` its animation's name ("none" if
 * it has none). `moving`: an animation runs on the button itself now, by CSS or by script, whatever its name (with
 * Reduce Motion on, the page's rule runs each CSS animation once, at once, so none runs on). `inside`: the animations
 * that run on what the button holds, and `veils`, what greys or fades its colours (see `JugButtonLook`).
 */
export async function jugButtonLooks(page: Page): Promise<JugButtonLook[]> {
  await defineJugLook(page);
  const raw = await jugButtons(page).evaluateAll((bs) => bs.map((b) => (window as unknown as { __jugLook: (b: Element) => unknown }).__jugLook(b)));
  return (raw as RawJugLook[]).map(judgeLook);
}

/**
 * From now on, records how the buttons over a jug look the moment they are put on the page, in the same task that puts
 * them there and before any frame draws them: the first look a player can see, however slowly the test reads after it.
 * A read made after the button shows comes later on a slower page (at an iPad's size, drawn in software, a second or
 * more after the buttons appear), so gold that comes a second late passes it; this does not depend on time at all.
 */
export async function watchFirstLooks(page: Page) {
  await defineJugLook(page);
  await page.evaluate(() => {
    const w = window as unknown as { __jugLook: (b: Element) => unknown; __jugFirstLooks?: unknown[][] };
    if (w.__jugFirstLooks) return;
    const seen: unknown[][] = (w.__jugFirstLooks = []);
    new MutationObserver((records) => {
      const added = new Set<Element>();
      for (const r of records)
        for (const n of r.addedNodes) {
          if (!(n instanceof Element)) continue;
          if (n.matches('.jugs-act')) added.add(n);
          n.querySelectorAll('.jugs-act').forEach((b) => added.add(b));
        }
      if (added.size) seen.push([...added].filter((b) => b.isConnected).map((b) => w.__jugLook(b)));
    }).observe(document.documentElement, { childList: true, subtree: true });
  });
}

/**
 * The look of the buttons over a jug as they were put on the page, the last time `name` was among them
 * (`watchFirstLooks` must have run before they were).
 */
export async function firstJugButtonLooks(page: Page, name: string): Promise<JugButtonLook[]> {
  const all = (await page.evaluate(() => (window as unknown as { __jugFirstLooks?: unknown[][] }).__jugFirstLooks ?? [])) as RawJugLook[][];
  const last = all.filter((batch) => batch.some((l) => l.name === name)).at(-1);
  expect(last, `"${name}" was seen as it was put on the page (${all.length} sets of buttons seen)`).toBeDefined();
  return last!.map(judgeLook);
}
