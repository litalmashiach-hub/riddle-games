import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { MINUTES, NAMES, TRAVELLERS, type Move as Move9, type Traveller } from '../../levels/09-bridge-five/src/rules';
import { PEOPLE, rules as rules11, type Move as Move11, type Person, type State as State11 } from '../../levels/11-family-crossing/src/rules';
import { expect, expectClean, seedProgress, test, waitForSession } from './fixtures';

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
  sonA: 'Son, the first',
  sonB: 'Son, the second',
  daughterA: 'Daughter, the first',
  daughterB: 'Daughter, the second',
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
    const w = window as unknown as { __gap: { aim: string | null; offAtDown: string[] | null; onAim: boolean; downTo: string | null; seen: string[] } };
    w.__gap = { aim: null, offAtDown: null, onAim: false, downTo: null, seen: [] };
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
        // Whose label button the finger came down on, if any: in level 9 a touch on a label still off can show the
        // old fault only if it went to another traveller's label.
        w.__gap.downTo = (e.target as Element).closest('button')?.getAttribute('aria-label') ?? null;
        w.__gap.seen.push(where(e));
        // Every label under the finger, drawn or by its unseen pad, and how it stood: for a failure's message.
        const near = all.flatMap((n) => {
          const b = document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`);
          const pill = b?.querySelector<HTMLElement>(':scope > span:not([aria-hidden])');
          const pad = b?.querySelector<HTMLElement>(':scope > span[aria-hidden]');
          if (!b || !pill || !pad) return [];
          const box = (r: DOMRect) => `${Math.round(r.left)}-${Math.round(r.right)} x ${Math.round(r.top)}-${Math.round(r.bottom)}`;
          const has = (r: DOMRect) => p.clientX >= r.left && p.clientX <= r.right && p.clientY >= r.top && p.clientY <= r.bottom;
          const r = pill.getBoundingClientRect();
          const q = pad.getBoundingClientRect();
          if (!has(r) && !has(q)) return [];
          const wrap = pill.closest<HTMLElement>('[data-off]') ? 'off' : getComputedStyle(b).visibility;
          return [`${n} drawn ${box(r)}${has(r) ? ' (under finger)' : ''}, pad ${box(q)} clip ${pad.style.clipPath || 'none'}, ${b.disabled ? 'disabled' : 'on'}, ${wrap}`];
        });
        w.__gap.seen.push(`under the finger: ${near.join(' | ') || 'no label'}`);
      },
      true,
    );
    window.addEventListener('click', (e) => w.__gap.seen.push(where(e)), true);
  }, Object.values(names));
}

/**
 * Plays `move` through the debug hook and, in the same look at the page, waits until the game takes picks again and
 * chooses the label to touch: one of `candidates` that is drawn while some label is still off or missing, and that has
 * held still for a frame (labels slide as they make room for one that came back, and a touch aimed at a sliding label
 * can miss it). A label drawn but still off comes first (the last of them, which stays off longest); else the one
 * that came back last. If none of `candidates` will do, any other label, by the same rule. The aim is noted for the touch before this returns. Null if every label was back before one
 * could be chosen.
 *
 * With `edge` (level 9), a label still off comes first where a point of its drawing lies under another label that is
 * on (its unseen touch pad reaches over), and off every lit label's drawing: the touch is made there. That is where a
 * player's touch on a label still off went to the neighbour before the fix. Such a point is on the label's own
 * drawing, so the player aimed at that label. Until there is one, it waits; null if every label came back first.
 *
 * All of it is one call into the page, so that the only wait between the end of the move and the touch is a single
 * trip from the page to the test and back: with three browsers at once, each trip is slow, and the labels are all
 * back within a few of them.
 */
async function moveThenAim(page: Page, names: Record<string, string>, move: unknown, moveNumber: number, candidates: string[], edge: boolean) {
  const { taken, aim, partial } = await page.evaluate(
    ({ all, cands, move, edge }) =>
      new Promise<{ taken: boolean; aim: { who: string; x: number; y: number; off: boolean } | null; partial: number }>((done) => {
        const session = (window as unknown as { __riddle: { getState(): { busy: boolean; moves: unknown[]; play(m: unknown): void } } }).__riddle;
        const made = session.getState().moves.length + 1;
        session.getState().play(move);
        if (session.getState().moves.length !== made) return done({ taken: false, aim: null, partial: 0 });
        const start = performance.now();
        const choose = (aim: { who: string; x: number; y: number; off: boolean } | null) => {
          if (aim) Object.assign((window as unknown as { __gap: object }).__gap, { aim: aim.who, offAtDown: null, onAim: false, downTo: null, seen: [] });
          done({ taken: true, aim, partial });
        };
        // Each label's box in the frame before, and the labels in the order they came back on.
        let before: Record<string, string> = {};
        const arrived: string[] = [];
        // Frames in which the game took picks while some label was still off or missing.
        let partial = 0;
        const look = () => {
          const s = session.getState();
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
          // A point of `n`'s drawing, at least 2 pixels in from its edge, that another label on would take (the page's own hit
          // test lands on that label's button) and that is on no lit label's drawing; or null.
          const under = (n: string) => {
            const r = drawn(n)!.r;
            const lit = back.filter((m) => m !== n).map((m) => drawn(m)!.r);
            for (let y = r.top + 2; y <= r.bottom - 2; y += 3)
              for (let x = r.left + 2; x <= r.right - 2; x += 3) {
                if (lit.some((o) => x >= o.left - 1 && x <= o.right + 1 && y >= o.top - 1 && y <= o.bottom + 1)) continue;
                const to = document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label');
                if (to && to !== n && back.includes(to)) return { x, y };
              }
            return null;
          };
          if (s.moves.length === made && !s.busy) {
            if (back.length === all.length) return choose(null);
            partial++;
            const off = (pool: string[]) =>
              pool.filter((n) => {
                const d = drawn(n);
                return d && d.b.disabled && still(n);
              });
            const choice = (pool: string[]) => {
              const newest = arrived.filter((n) => pool.includes(n) && back.includes(n) && still(n));
              return off(pool).at(-1) ?? newest.at(-1);
            };
            const atEdge = (pool: string[]) => {
              for (const n of off(pool).reverse()) {
                const at = under(n);
                if (at) return { who: n, ...at };
              }
              return null;
            };
            // Someone who may move comes first. Else any label that has held still: a touch on someone who may not
            // move picks nobody, and must not go to a neighbour who may.
            const sharp = edge ? (atEdge(cands) ?? atEdge(all)) : null;
            if (sharp) return choose({ ...sharp, off: true });
            // With `edge`, only such a touch can tell the fix from the old code, so it waits for one, frame by frame,
            // until every label is back.
            const who = edge ? undefined : (choice(cands) ?? choice(all));
            if (who) {
              const { b, r } = drawn(who)!;
              return choose({ who, x: r.left + r.width / 2, y: r.top + r.height / 2, off: b.disabled });
            }
          }
          before = Object.fromEntries(all.flatMap((n) => {
            const d = drawn(n);
            return d ? [[n, d.key]] : [];
          }));
          if (performance.now() - start > 30_000) return choose(null);
          requestAnimationFrame(look);
        };
        look();
      }),
    { all: Object.values(names), cands: candidates.map((c) => names[c]), move, edge },
  );
  expect(taken, `move ${moveNumber} (${JSON.stringify(move)}) was accepted`).toBe(true);
  return { aim, partial };
}

const pickedNow = (page: Page, names: Record<string, string>) =>
  page.evaluate(
    (all) => Object.entries(all).filter(([, n]) => document.querySelector(`button[aria-label="${n}"]`)?.getAttribute('aria-pressed') === 'true').map(([k]) => k).sort(),
    names,
  );

/** Waits until the game takes picks and every label is back on, then for the picks to show, and returns who is picked. */
async function pickedOnceBack(page: Page, names: Record<string, string>) {
  await page.waitForFunction(
    (all) =>
      !(window as unknown as { __riddle: { getState(): { busy: boolean } } }).__riddle.getState().busy &&
      all.every((n) => document.querySelector<HTMLButtonElement>(`button[aria-label="${n}"]`)?.disabled === false),
    Object.values(names),
    { timeout: 30_000 },
  );
  await page.waitForTimeout(600);
  return pickedNow(page, names);
}

/**
 * Plays the moves of `round` one by one; after each, touches a label while labels are still coming back (one of the
 * side that may move next, if one will do), and expects its owner picked, or nobody. When the round is played out,
 * the level starts again (the game's own restart) and the round is played again. It goes on until `want` judged touches have landed in the
 * gap, or `cap` moves have been made, and returns how many landed.
 *
 * In level 9 a touch counts as in the gap only if it could show the old fault: the touched label itself was still off
 * when the finger came down, and the touch went to another traveller's label button. Before the fix that neighbour
 * took it, and was picked. A touch that went to the scene, or came while every label was off, was judged the same
 * by the old code and the new, so it proves nothing, however it ends. In level 11 a label is never drawn while off,
 * so a touch counts if some label was still missing.
 *
 * The number of moves is not fixed, since how many touches land in the gap depends on how busy the machine is: alone,
 * nearly every touch lands there; with three browsers at once, a third of them or fewer can. A fixed six or eight
 * moves then failed the guard below for no fault of the game.
 */
async function touchUntilInGap<K extends string>(
  page: Page,
  names: Record<K, string>,
  round: unknown[],
  movers: (afterMove: number) => K[],
  { want, cap, aimOff }: { want: number; cap: number; aimOff: boolean },
) {
  let inGap = 0;
  const lines: string[] = [];
  let n = 0;
  for (let made = 1; inGap < want && made <= cap; made++) {
    if (n === round.length) {
      await page.evaluate(() => (window as unknown as { __riddle: { getState(): { restart(): void } } }).__riddle.getState().restart());
      await page.waitForFunction(() => (window as unknown as { __riddle: { getState(): { moves: unknown[] } } }).__riddle.getState().moves.length === 0);
      expect(await pickedOnceBack(page, names), 'nobody is picked after the level starts again').toEqual([]);
      lines.push('(the level starts again)');
      n = 0;
    }
    const { aim, partial } = await moveThenAim(page, names, round[n], made, movers(n + 1), aimOff);
    n++;
    if (!aim) {
      lines.push(`move ${made}: every label was back before a touch (${partial} frames with some still off or missing)`);
      await pickedOnceBack(page, names);
      continue;
    }
    await page.touchscreen.tap(aim.x, aim.y);
    const { offAtDown, onAim, downTo, seen } = await page.evaluate(
      () => (window as unknown as { __gap: { offAtDown: string[] | null; onAim: boolean; downTo: string | null; seen: string[] } }).__gap,
    );
    const who = (Object.keys(names) as K[]).find((k) => names[k] === aim.who)!;
    const picked = await pickedOnceBack(page, names);
    const toNeighbour = !!downTo && downTo !== aim.who && Object.values(names).includes(downTo);
    const landed = !!offAtDown && (aimOff ? offAtDown.includes(aim.who) && toNeighbour : offAtDown.length > 0);
    lines.push(
      `move ${made}: touched ${aim.who} (${aim.off ? 'drawn, still off' : 'just back'})${onAim ? '' : ', but it had slid from under the finger'}; ` +
        `off at the touch: [${offAtDown?.join(', ') ?? 'no touch seen'}]${onAim && landed ? ' (in the gap)' : ''}; picked [${picked.join(', ')}]; ${seen.join('; ')}`,
    );
    // A touch that missed the label (it slid away) is a touch on the scene, which picks the figure under the finger:
    // only a touch on the label is judged here.
    if (onAim) {
      if (landed) inGap++;
      expect(picked.filter((p) => p !== who), `after move ${made}, a touch on ${aim.who}'s label picks no one else\n${lines.join('\n')}`).toEqual([]);
    }
    // Put the picks back, so the next move starts with nobody picked.
    for (const k of picked) {
      await page.waitForTimeout(500);
      await page.getByRole('button', { name: names[k as K], exact: true }).tap();
    }
    await expect.poll(() => pickedNow(page, names)).toEqual([]);
  }
  console.log(lines.join('\n'));
  return { inGap, lines };
}

test('level 9: a touch on a time label as the labels come back after a move picks its own traveller or nobody', async ({ page, faults }) => {
  await open(page, level9.id, level9.number, SPOKEN9);
  // Zip walks each one over: after each move the lantern's side has someone to pick, and Zip's label comes back
  // first, so Zip is the neighbour that took the touches. The six moves take 20 of the lantern's 30 minutes, so the
  // level is still on when they are done, and it starts again for the next round.
  const plan: Move9[] = [{ walkers: ['zip', 'mira'] }, { walkers: ['zip'] }, { walkers: ['zip', 'bo'] }, { walkers: ['zip'] }, { walkers: ['zip', 'elm'] }, { walkers: ['zip'] }];
  const lantern = (n: number): Traveller[] => {
    // Replay the moves: odd moves go over, even moves come back.
    const there = new Set<Traveller>();
    plan.slice(0, n).forEach((m, i) => m.walkers.forEach((w) => (i % 2 === 0 ? there.add(w) : there.delete(w))));
    return n % 2 === 1 ? TRAVELLERS.filter((t) => there.has(t)) : TRAVELLERS.filter((t) => !there.has(t));
  };
  // Two such touches: on the old code the first of them already picked the neighbour, in every run tried. About one move in
  // five gives one with three browsers at once, and 40 moves leave room for a slow run.
  const { inGap, lines } = await touchUntilInGap(page, SPOKEN9, plan, lantern, { want: 2, cap: 40, aimOff: true });
  expect(inGap, `touches on a label that was itself still off when the finger came down, which went to another traveller's label\n${lines.join('\n')}`).toBeGreaterThanOrEqual(2);
  expectClean(faults);
});

/** The moves of the shortest win but its last (which would end the level), and who is on the raft's side after each. */
function movesBeforeWin11(): { moves: Move11[]; side: (n: number) => Person[] } {
  const moves = (level11.moves as Move11[]).slice(0, -1);
  const states: State11[] = [];
  let s: State11 = rules11.initialState;
  for (const m of moves) states.push((s = rules11.apply(s, m)));
  return { moves, side: (n) => PEOPLE.filter((p) => states[n - 1][p] === states[n - 1].raft) };
}

test('level 11: a touch on a name label as the labels come back after a move picks its own person or nobody', async ({ page, faults }) => {
  await open(page, level11.id, level11.number, SPOKEN11);
  const { moves, side } = movesBeforeWin11();
  const { inGap, lines } = await touchUntilInGap(page, SPOKEN11, moves, side, { want: 3, cap: 30, aimOff: false });
  expect(inGap, `touches on the label that landed while some labels were still missing\n${lines.join('\n')}`).toBeGreaterThanOrEqual(3);
  expectClean(faults);
});
