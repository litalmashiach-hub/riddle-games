import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { MINUTES, NAMES, TRAVELLERS, type Move as Move9, type Traveller } from '../../levels/09-bridge-five/src/rules';
import { PEOPLE, rules as rules11, type Move as Move11, type Person, type State as State11 } from '../../levels/11-family-crossing/src/rules';
import { expect, expectClean, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Levels 9 (Bridge of Five) and 11 (Family Crossing): a touch on a name label right after a move.
 *
 * After a move the labels come back one at a time, about a frame apart, since each label is drawn by its own root.
 * In level 9 a label is drawn all the while but switched off until its turn comes; in level 11 a label is gone
 * during the crossing and comes back already on. A touch on a label that is still off was moved by the browser to
 * the nearest label that was on (touch adjustment), which picked that label's owner: a fast player tapped Tuk and got
 * Zip. Here each touch lands while some labels are still off or still missing, and it must pick the owner of the
 * label under the finger, or nobody, never anyone else.
 *
 * Drawn in software here, the page makes about 15 frames a second, so the labels come back over a few hundred
 * milliseconds, as on a slow phone, and the touches land in that gap. Slowing the page further (CPU throttling)
 * slows the touches more than the labels, and they miss it. Every tap is a touch on the screen, not a click made by
 * script.
 */

const level9 = LEVELS.find((l) => l.id === 'bridge-five')!;
const level11 = LEVELS.find((l) => l.id === 'family-crossing')!;

const SPOKEN9: Record<Traveller, string> = Object.fromEntries(
  TRAVELLERS.map((t) => [t, `${NAMES[t]}, ${MINUTES[t]} ${MINUTES[t] === 1 ? 'minute' : 'minutes'}`]),
) as Record<Traveller, string>;
const SPOKEN11: Record<Person, string> = {
  father: 'Dad',
  mother: 'Mom',
  sonA: 'First son',
  sonB: 'Second son',
  daughterA: 'First daughter',
  daughterB: 'Second daughter',
  guard: 'Guard',
  thief: 'Thief',
};

async function open(page: Page, id: string, number: number, names: Record<string, string>) {
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, number - 1).map((x) => [x.id, 3])));
  await page.goto(`?debug&quality=low#/level/${id}`);
  await waitForSession(page, id);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  for (const n of Object.values(names)) await expect(page.getByRole('button', { name: n, exact: true })).toBeVisible();
  // Notes, at each touch, which labels were off or missing, so the test knows the touch landed in the gap.
  await page.evaluate((all) => {
    const w = window as unknown as { __gap: { aim: string | null; offAtDown: string[] | null; onAim: boolean; seen: string[] } };
    w.__gap = { aim: null, offAtDown: null, onAim: false, seen: [] };
    // Where the aimed label is drawn, and which element took the event: for a failure's message.
    const where = (e: Event) => {
      const p = e as PointerEvent;
      const pill = w.__gap.aim ? document.querySelector(`button[aria-label="${w.__gap.aim}"] > span:not([aria-hidden])`) : null;
      const r = pill?.getBoundingClientRect();
      const to = (e.target as Element).closest('button')?.getAttribute('aria-label') ?? (e.target as Element).tagName.toLowerCase();
      return `${e.type} at ${Math.round(p.clientX)},${Math.round(p.clientY)} to ${to}; aimed label ${r ? `${Math.round(r.left)}-${Math.round(r.right)} x ${Math.round(r.top)}-${Math.round(r.bottom)}` : 'gone'}`;
    };
    window.addEventListener(
      'pointerdown',
      (e) => {
        w.__gap.offAtDown = all.filter((n) => {
          const b = document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`);
          return !b || b.disabled;
        });
        // Was the finger on the aimed label's drawing? A label can slide (a walker still walking off, or the labels
        // making room for one that came back) between the test's look and its touch.
        const p = e as PointerEvent;
        const pill = w.__gap.aim ? document.querySelector(`button[aria-label="${w.__gap.aim}"] > span:not([aria-hidden])`) : null;
        const r = pill?.getBoundingClientRect();
        w.__gap.onAim = !!r && p.clientX >= r.left && p.clientX <= r.right && p.clientY >= r.top && p.clientY <= r.bottom;
        w.__gap.seen.push(where(e));
      },
      true,
    );
    window.addEventListener('click', (e) => w.__gap.seen.push(where(e)), true);
  }, Object.values(names));
}

/**
 * Right after a move, as soon as the game takes picks again: the label of one of `candidates` that is drawn while
 * some label is still off or missing, and that has held still for a frame (labels slide as they make room for one
 * that came back, and a touch aimed at a sliding label can miss it). A label drawn but still off comes first (the last
 * of them, which stays off longest); else the one that came back last. Null if every label was back before one could
 * be chosen.
 */
async function labelInGap(page: Page, names: Record<string, string>, candidates: string[]) {
  return page.evaluate(
    ({ all, cands }) =>
      new Promise<{ who: string; x: number; y: number; off: boolean } | null>((done) => {
        const start = performance.now();
        // Each label's box in the frame before, and the labels in the order they came back on.
        let before: Record<string, string> = {};
        const arrived: string[] = [];
        const look = () => {
          const s = (window as unknown as { __riddle: { getState(): { busy: boolean } } }).__riddle.getState();
          const drawn = (n: string) => {
            const b = document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`);
            const pill = b?.querySelector<HTMLElement>(':scope > span:not([aria-hidden])');
            if (!b || !pill || pill.closest('[data-off]')) return null;
            const r = pill.getBoundingClientRect();
            return r.width > 0 ? { b, r, key: `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}` } : null;
          };
          const still = (n: string) => {
            const d = drawn(n);
            return !!d && before[n] === d.key;
          };
          const back = all.filter((n) => {
            const d = drawn(n);
            return d && !d.b.disabled;
          });
          for (const n of back) if (!arrived.includes(n)) arrived.push(n);
          if (!s.busy) {
            if (back.length === all.length) return done(null);
            const off = cands.filter((n) => {
              const d = drawn(n);
              return d && d.b.disabled && still(n);
            });
            const newest = arrived.filter((n) => cands.includes(n) && back.includes(n) && still(n));
            const who = off.at(-1) ?? newest.at(-1);
            if (who) {
              const { b, r } = drawn(who)!;
              return done({ who, x: r.left + r.width / 2, y: r.top + r.height / 2, off: b.disabled });
            }
          }
          before = Object.fromEntries(all.flatMap((n) => {
            const d = drawn(n);
            return d ? [[n, d.key]] : [];
          }));
          if (performance.now() - start > 20_000) return done(null);
          requestAnimationFrame(look);
        };
        look();
      }),
    { all: Object.values(names), cands: candidates.map((c) => names[c]) },
  );
}

const pickedNow = (page: Page, names: Record<string, string>) =>
  page.evaluate(
    (all) => Object.entries(all).filter(([, n]) => document.querySelector(`button[aria-label="${n}"]`)?.getAttribute('aria-pressed') === 'true').map(([k]) => k).sort(),
    names,
  );

/** Waits until every label is back on, then for the picks to show, and returns who is picked. */
async function pickedOnceBack(page: Page, names: Record<string, string>) {
  await page.waitForFunction(
    (all) => all.every((n) => document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`)?.disabled === false),
    Object.values(names),
    { timeout: 30_000 },
  );
  await page.waitForTimeout(600);
  return pickedNow(page, names);
}

/**
 * Plays `moves`; after each, touches a label of the side that may move next while labels are still coming back,
 * and expects its owner picked, or nobody. Returns how many touches landed on the label while some label was still
 * off or missing.
 */
async function touchAfterEachMove<K extends string>(page: Page, names: Record<K, string>, moves: unknown[], movers: (afterMove: number) => K[]) {
  let inGap = 0;
  const lines: string[] = [];
  for (const [i, m] of moves.entries()) {
    await playMove(page, m, i + 1);
    const aim = await labelInGap(page, names, movers(i + 1));
    if (!aim) {
      lines.push(`move ${i + 1}: every label was back before a touch`);
      continue;
    }
    await page.evaluate((who) => Object.assign((window as unknown as { __gap: object }).__gap, { aim: who, offAtDown: null, onAim: false, seen: [] }), aim.who);
    await page.touchscreen.tap(aim.x, aim.y);
    const { offAtDown, onAim, seen } = await page.evaluate(
      () => (window as unknown as { __gap: { offAtDown: string[] | null; onAim: boolean; seen: string[] } }).__gap,
    );
    const who = (Object.keys(names) as K[]).find((k) => names[k] === aim.who)!;
    const picked = await pickedOnceBack(page, names);
    lines.push(
      `move ${i + 1}: touched ${aim.who} (${aim.off ? 'drawn, still off' : 'just back'})${onAim ? '' : ', but it had slid from under the finger'}; ` +
        `off at the touch: [${offAtDown?.join(', ') ?? 'no touch seen'}]; picked [${picked.join(', ')}]; ${seen.join('; ')}`,
    );
    // A touch that missed the label (it slid away) is a touch on the scene, which picks the figure under the finger:
    // only a touch on the label is judged here.
    if (onAim) {
      if (offAtDown && offAtDown.length > 0) inGap++;
      expect(picked.filter((p) => p !== who), `after move ${i + 1}, a touch on ${aim.who}'s label picks no one else\n${lines.join('\n')}`).toEqual([]);
    }
    // Put the picks back, so the next move starts with nobody picked.
    for (const k of picked) {
      await page.waitForTimeout(500);
      await page.getByRole('button', { name: names[k as K], exact: true }).tap();
    }
    await expect.poll(() => pickedNow(page, names)).toEqual([]);
  }
  console.log(lines.join('\n'));
  return inGap;
}

test('level 9: a touch on a time label as the labels come back after a move picks its own traveller or nobody', async ({ page, faults }) => {
  await open(page, level9.id, level9.number, SPOKEN9);
  // Zip walks each one over: after each move the lantern's side has someone to pick, and Zip's label comes back
  // first, so Zip is the neighbour that took the touches.
  const plan: Move9[] = [{ walkers: ['zip', 'mira'] }, { walkers: ['zip'] }, { walkers: ['zip', 'bo'] }, { walkers: ['zip'] }, { walkers: ['zip', 'elm'] }, { walkers: ['zip'] }];
  const lantern = (n: number): Traveller[] => {
    // Replay the moves: odd moves go over, even moves come back.
    const there = new Set<Traveller>();
    plan.slice(0, n).forEach((m, i) => m.walkers.forEach((w) => (i % 2 === 0 ? there.add(w) : there.delete(w))));
    return n % 2 === 1 ? TRAVELLERS.filter((t) => there.has(t)) : TRAVELLERS.filter((t) => !there.has(t));
  };
  const inGap = await touchAfterEachMove(page, SPOKEN9, plan, lantern);
  expect(inGap, 'touches on the label that landed while some labels were still off').toBeGreaterThanOrEqual(3);
  expectClean(faults);
});

/** The first moves of the shortest win, and who is on the raft's side after each. */
function firstMoves11(count: number): { moves: Move11[]; side: (n: number) => Person[] } {
  const moves = (level11.moves as Move11[]).slice(0, count);
  const states: State11[] = [];
  let s: State11 = rules11.initialState;
  for (const m of moves) states.push((s = rules11.apply(s, m)));
  return { moves, side: (n) => PEOPLE.filter((p) => states[n - 1][p] === states[n - 1].raft) };
}

test('level 11: a touch on a name label as the labels come back after a move picks its own person or nobody', async ({ page, faults }) => {
  await open(page, level11.id, level11.number, SPOKEN11);
  const { moves, side } = firstMoves11(8);
  const inGap = await touchAfterEachMove(page, SPOKEN11, moves, side);
  expect(inGap, 'touches on the label that landed while some labels were still missing').toBeGreaterThanOrEqual(3);
  expectClean(faults);
});
