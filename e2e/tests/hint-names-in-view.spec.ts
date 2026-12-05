import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { placeNames } from '../../apps/web/src/placeNames';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * The hint's words never lie over what they name (docs/larger-text.md, "Hint, over what it names").
 *
 * At the largest text size the hint's toast is a third of an iPhone's screen held sideways. Where it stood, it hid
 * the very thing it spoke of: in level 17 the pond's front row with the ringed crystal and the column numbers the
 * words count by, on a small iPhone the cabbage's ring in level 2 and the jug's in level 3, and so on in most
 * levels. Now the toast takes a place clear of them (apps/web/src/hintPlace.ts, `seatClear`).
 *
 * This plays every level at the largest text size, taking Hint before each move of the win that Hint itself leads
 * to, and checks each time, once the toast has come to rest:
 *
 * - it covers none of Hint's marks: the meshes named "hint-mark" that came up with the hint (a ring that was there
 *   before, round a pick, is not Hint's), each taken at the top of its pulse, and every hint has one;
 * - it covers no board number or letter that its words name (the "place-label" discs; on a board that numbers both
 *   its rows and its columns, the one the words mean: column numbers stand in a line across, row numbers in a line
 *   from back to front);
 * - it covers no button, of the scene or of the play screen's bars, and stays whole on the screen, under the top bar;
 * - its words are no smaller than the standard size.
 *
 * What is read here is read from the scene and the page as drawn, not from what the game says it avoids: the file
 * runs as it is against the game before the fix, and fails there. Every cover along the way is gathered, so one run
 * names them all. A picture of each cover, and of each new way the
 * toast was placed, is saved under `test-results/hints/<project>/`, up to eight a level (one for a level's covers).
 *
 * The moves are played through the debug hook, so nothing is ever picked up on the way. A hint that takes a pick
 * first ("Fill the 5 L jug at the pump": the jug, then the pump) shows its second mark only once the piece is
 * picked, with the toast still up. The second group below taps the piece that each level's first hint rings, and
 * looks at the toast again where that brings a new mark.
 *
 * Runs at 667 by 375 (iPhone SE, no safe area), 852 by 393 and 956 by 440 (largest iPhone), each with its safe
 * area. Every move is played, so the whole file takes about as long as the play-through of every level.
 */

/** The safe area that each iPhone size gives the page held sideways (Dynamic Island on the left), in points. */
const SAFE: Record<number, { left: number; right: number; bottom: number }> = {
  667: { left: 0, right: 0, bottom: 0 },
  852: { left: 59, right: 59, bottom: 21 },
  956: { left: 62, right: 62, bottom: 21 },
};

/** The standard size of the hint's words on a phone held sideways, in CSS pixels. */
const STANDARD_PX = 16;

const safeOf = (page: Page) => SAFE[page.viewportSize()!.width] ?? SAFE[667];

async function phoneSafeArea(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, ...safeOf(page) } });
}

/** The safe area as the page itself sees it: the sizes above mean nothing if the browser did not take them. */
async function expectSafeArea(page: Page) {
  const seen = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right);padding-bottom:env(safe-area-inset-bottom)';
    document.body.append(probe);
    const c = getComputedStyle(probe);
    const out = { left: parseFloat(c.paddingLeft), right: parseFloat(c.paddingRight), bottom: parseFloat(c.paddingBottom) };
    probe.remove();
    return out;
  });
  expect(seen, 'the page has the safe area of this iPhone').toEqual(safeOf(page));
}

/**
 * The places a hint's words name: those the game's own `placeNames` reads (it was there before the hint kept clear
 * of anything), and the ones a leap goes on to with no word of their own ("Leap from burrow 4 over 2 into 1").
 */
function namesIn(text: string): { word: string; name: string }[] {
  const out = placeNames(text).map((p) => ({ word: String(p.word), name: p.name }));
  for (const p of [...out]) {
    const on = text.match(new RegExp(String.raw`\b[${p.word[0]}${p.word[0].toUpperCase()}]${p.word.slice(1)}s?\s+${p.name}((?:\s+(?:over|into)\s+(?:\d+|[A-Z])\b)+)`));
    for (const name of on?.[1].match(/\d+|\b[A-Z]\b/g) ?? []) out.push({ word: p.word, name });
  }
  return out;
}

/** How far one of Hint's marks swells at the top of its pulse (HINT_SWELL in packages/props), as a share of its size. */
const SWELL = 0.08;

const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

/** Hooks the renderer so the level's own scene (the biggest one drawn) can be read. */
async function watchScene(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    const gl = w.__stage.gl;
    if (gl.__hintWatched) return;
    gl.__hintWatched = true;
    const render = gl.render;
    w.__hintScenes = new Set();
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__hintScenes.add(scene);
      return render.call(this, scene, camera);
    };
  });
  await page.waitForFunction(() => (window as any).__hintScenes.size > 0, null, { timeout: 20_000 });
}

/** Remembers the marks in view now, before Hint is tapped: a ring round a pick is not one of Hint's. */
async function noteMarks(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    const count = (sc: any) => {
      let n = 0;
      sc.traverse(() => n++);
      return n;
    };
    const scene = ([...w.__hintScenes] as any[]).reduce((a, b) => (count(b) > count(a) ? b : a));
    const before = new Set<string>();
    scene.traverse((o: any) => {
      if (o.isMesh && o.name === 'hint-mark') before.add(o.uuid);
    });
    w.__marksBefore = before;
  });
}

interface Look {
  text: string;
  /** The toast's box on the page, and the size of its words. */
  toast: { left: number; top: number; right: number; bottom: number };
  px: number;
  /** True once the toast is fully there: sprung in, at its place. */
  rest: boolean;
  /** What the toast covers of what the hint names, each as a line of words. */
  covers: string[];
  /** The buttons it covers, and where it leaves the screen or runs under the top bar. */
  faults: string[];
  /** How many of Hint's marks and named labels were looked at, and which marks (their ids in the scene). */
  marks: number;
  labels: number;
  ids: string[];
  /** Where each of those marks is on the page. */
  boxes: { id: string; left: number; top: number; right: number; bottom: number }[];
  /** The middle of the first of Hint's marks on the page: where a player would tap what the hint rings. */
  spot: { x: number; y: number } | null;
  /** How the game says it placed the toast, where it moved it ("lane 120 533, words 28"). Only for the pictures. */
  placed: string;
}

/**
 * The toast against Hint's marks, the labels its words name, and the page's buttons. Null once the toast is gone.
 *
 * `picked`: the player has picked a piece since the hint came, so a ring that came up since may be the pick's own
 * (a green ring round what is held), not Hint's. Only the game can say which: a ring it marks as a pick's
 * (`userData.hintOwn === false`) is left out then. Before the hint kept clear of anything, no ring said so.
 */
async function hintAgainstNamed(page: Page, names: { word: string; name: string }[], picked = false): Promise<Look | null> {
  return page.evaluate(([names, swell, picked]) => {
    const w = window as any;
    const pill = document.querySelector('[data-testid="hint-toast"]') as HTMLElement | null;
    if (!pill) return null;
    const holder = pill.parentElement!;
    const p = pill.getBoundingClientRect();
    const toast = { left: p.left, top: p.top, right: p.right, bottom: p.bottom };
    const style = getComputedStyle(holder);
    const rest = Number(style.opacity) > 0.99 && (style.transform === 'none' || style.transform === 'matrix(1, 0, 0, 1, 0, 0)');
    const { camera } = w.__camera;
    camera.updateMatrixWorld();
    const canvas = document.querySelector('canvas')!;
    const cr = canvas.getBoundingClientRect();
    const count = (sc: any) => {
      let n = 0;
      sc.traverse(() => n++);
      return n;
    };
    const scene = ([...w.__hintScenes] as any[]).reduce((a, b) => (count(b) > count(a) ? b : a));
    scene.updateMatrixWorld();
    const V = camera.position.constructor;
    const toPage = (o: any, x: number, y: number, z: number) => {
      const v = new V(x, y, z).applyMatrix4(o.matrixWorld).project(camera);
      return [cr.left + ((v.x + 1) / 2) * cr.width, cr.top + ((1 - v.y) / 2) * cr.height] as [number, number];
    };
    type B = { left: number; top: number; right: number; bottom: number };
    const boxOf = (pts: [number, number][]): B => ({ left: Math.min(...pts.map((q) => q[0])), right: Math.max(...pts.map((q) => q[0])), top: Math.min(...pts.map((q) => q[1])), bottom: Math.max(...pts.map((q) => q[1])) });
    const over = (a: B, b: B) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const where = (b: B) => `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})`;
    const shown = (o: any) => {
      for (let n = o; n; n = n.parent) if (!n.visible) return false;
      return true;
    };
    const covers: string[] = [];
    const faults: string[] = [];
    const ids: string[] = [];
    const boxes: { id: string; left: number; top: number; right: number; bottom: number }[] = [];
    let spot: { x: number; y: number } | null = null;
    const labels: { text: string; box: B; x: number; z: number }[] = [];
    scene.traverse((o: any) => {
      if (!o.isMesh || !shown(o)) return;
      if (o.name === 'hint-mark' && !w.__marksBefore.has(o.uuid) && !(picked && o.userData.hintOwn === false)) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox;
        // A mark that pulses does so by its own size (0.92 to 1.08 of it): it is taken at the top of that, whenever
        // the look falls. One that holds still (Reduce Motion, or a band that breathes with its plaque) is as drawn.
        const k = Math.abs(o.scale.x - 1) > 1e-6 ? (1 + swell) / o.scale.x : 1;
        const pts: [number, number][] = [];
        for (const x of [bb.min.x, (bb.min.x + bb.max.x) / 2, bb.max.x]) for (const y of [bb.min.y, (bb.min.y + bb.max.y) / 2, bb.max.y]) pts.push(toPage(o, x * k, y * k, 0));
        const box = boxOf(pts);
        ids.push(o.uuid);
        boxes.push({ id: o.uuid, ...box });
        spot ??= { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
        if (over(toast, box)) covers.push(`Hint's mark at ${where(box)}`);
      }
      if (o.name === 'place-label') {
        const pts = Array.from({ length: 24 }, (_, i) => toPage(o, Math.cos((i / 24) * Math.PI * 2) * 0.47, Math.sin((i / 24) * Math.PI * 2) * 0.47, 0));
        const at = new V().setFromMatrixPosition(o.matrixWorld);
        labels.push({ text: o.userData.text, box: boxOf(pts), x: at.x, z: at.z });
      }
    });
    // A number that stands in a line across the board with others is a column's; in a line from back to front, a row's.
    const across = (l: (typeof labels)[number]) => labels.filter((m) => m !== l && Math.abs(m.z - l.z) < 0.05).length;
    const back = (l: (typeof labels)[number]) => labels.filter((m) => m !== l && Math.abs(m.x - l.x) < 0.05).length;
    let named = 0;
    for (const n of names) {
      const all = labels.filter((l) => l.text === n.name);
      let these = all;
      if (these.length > 1 && (n.word === 'row' || n.word === 'column')) these = these.filter((l) => (n.word === 'column' ? across(l) > back(l) : back(l) > across(l)));
      if (all.length && !these.length) faults.push(`the board paints "${n.name}" ${all.length} times and none could be told as the ${n.word}'s`);
      for (const l of these) {
        named++;
        if (over(toast, l.box)) covers.push(`${n.word} ${n.name}'s label at ${where(l.box)}`);
      }
    }
    if (!ids.length) faults.push("none of Hint's marks is in the scene");
    for (const b of document.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) continue;
      let hidden = false;
      for (let e: Element | null = b; e; e = e.parentElement) {
        const c = getComputedStyle(e);
        if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) hidden = true;
      }
      if (!hidden && over(toast, r)) faults.push(`over the button "${b.getAttribute('aria-label') ?? (b.textContent ?? '').trim().slice(0, 24)}" at ${where(r)}`);
    }
    const bar = document.querySelector('button[aria-label="Rules"]')!.getBoundingClientRect();
    if (toast.left < 0 || toast.right > innerWidth || toast.bottom > innerHeight) faults.push('not whole on the screen');
    if (toast.top < bar.bottom) faults.push(`under the top bar, which ends at ${Math.round(bar.bottom)}`);
    // How the game placed it, for the pictures only: in a lane, lifted, stepped aside, or with smaller words.
    const d = holder.dataset;
    const placed = [d.hintLane && `lane ${d.hintLane}`, Number(d.hintLift) && `lift ${d.hintLift}`, Number(d.hintShift) && `shift ${d.hintShift}`, d.hintFit && `words ${d.hintFit}`].filter(Boolean).join(', ');
    return { text: pill.textContent ?? '', toast, px: parseFloat(getComputedStyle(pill).fontSize), rest, covers, faults, marks: ids.length, labels: named, ids, boxes, spot, placed };
  }, [names, SWELL, picked] as const);
}

/** The toast once it has sprung in and held its place for three looks. Null if it went away before that. */
async function hintAtRest(page: Page, names: { word: string; name: string }[], picked = false): Promise<Look | null> {
  let look = await hintAgainstNamed(page, names, picked);
  for (let same = 0, tries = 0; look && same < 3 && tries < 30; tries++) {
    await page.waitForTimeout(120);
    const next = await hintAgainstNamed(page, names, picked);
    same = next && next.rest && JSON.stringify(next.toast) === JSON.stringify(look.toast) ? same + 1 : 0;
    look = next;
  }
  return look?.rest ? look : null;
}

type Level = (typeof LEVELS)[number];

/** Opens the level at the largest text size on this iPhone, past its rules card, with its scene watched. */
async function openLevel(page: Page, level: Level) {
  await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await phoneSafeArea(page);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await expectSafeArea(page);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  // The camera lands.
  await page.waitForTimeout(2500);
  await watchScene(page);
}

const sizeOf = (page: Page) => `${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;
const whereIs = (look: Look) => `toast at (${Math.round(look.toast.left)}, ${Math.round(look.toast.top)}) to (${Math.round(look.toast.right)}, ${Math.round(look.toast.bottom)})`;

test.describe('at the largest text size, the hint covers nothing it names', () => {
  for (const level of LEVELS) {
    test(`level ${level.number} ${level.title}`, async ({ page }) => {
      await openLevel(page, level);
      const found: string[] = [];
      let hints = 0;
      let looked = 0;
      // A picture of each new way the toast was placed, and of each cover, up to eight a level.
      const pictured = new Set<string>();
      const shots = join(test.info().project.outputDir, 'hints', test.info().project.name);
      mkdirSync(shots, { recursive: true });
      const picture = async (step: number, what: string) => {
        if (pictured.has(what) || pictured.size >= 8) return;
        pictured.add(what);
        await page.screenshot({ path: join(shots, `${String(level.number).padStart(2, '0')}-before-move-${String(step + 1).padStart(2, '0')}.png`) });
      };
      for (let step = 0; step < 100; step++) {
        const playing = await page.evaluate(() => window.__riddle!.getState().status.kind === 'playing');
        if (!playing) break;
        await noteMarks(page);
        await hintButton(page).tap();
        await expect(page.getByTestId('hint-toast')).toBeVisible();
        const text = (await page.getByTestId('hint-toast').textContent()) ?? '';
        // The toast springs in and takes its place: looked at once it has held still for three looks.
        const look = await hintAtRest(page, namesIn(text));
        if (!look) throw new Error(`the hint of move ${step + 1}, "${text}", went away before it came to rest`);
        hints++;
        looked += look.marks + look.labels;
        const when = `before move ${step + 1}, "${look.text}", ${whereIs(look)}`;
        for (const c of look.covers) found.push(`${when}: covers ${c}`);
        for (const f of look.faults) found.push(`${when}: ${f}`);
        if (look.px < STANDARD_PX) found.push(`${when}: words of ${look.px} pixels, under the standard ${STANDARD_PX}`);
        if (look.covers.length || look.faults.length) await picture(step, 'cover');
        else if (look.placed) await picture(step, look.placed.replace(/\d+/g, (n) => String(Math.round(Number(n) / 40))));
        // On with the move that Hint showed.
        const move = await page.evaluate(() => window.__riddle!.getState().hint);
        expect(move, `Hint gave a move before move ${step + 1}`).not.toBeNull();
        await playMove(page, move, step + 1);
      }
      expect(hints, 'hints were taken').toBeGreaterThan(0);
      expect(looked, "Hint's marks and named labels were looked at").toBeGreaterThan(0);
      expect(await page.evaluate(() => window.__riddle!.getState().status.kind), 'the hints led to the win').toBe('won');
      expect(found, `level ${level.number} at ${sizeOf(page)}, at the largest text size`).toEqual([]);
    });
  }
});

/**
 * The levels whose first hint rings a piece to pick up, and brings a new mark of Hint's or moves one once it is
 * picked, the toast still up: there the second look must happen. In the others the tap plays the move itself, or
 * changes nothing of Hint's.
 */
const PICK_BRINGS_A_MARK: number[] = [2, 3, 4, 6, 10, 16, 25, 30];

test.describe('at the largest text size, the hint covers nothing it names once its piece is picked', () => {
  for (const level of LEVELS) {
    test(`level ${level.number} ${level.title}`, async ({ page }) => {
      await openLevel(page, level);
      await noteMarks(page);
      await hintButton(page).tap();
      await expect(page.getByTestId('hint-toast')).toBeVisible();
      const names = namesIn((await page.getByTestId('hint-toast').textContent()) ?? '');
      const first = await hintAtRest(page, names);
      if (!first) throw new Error('the first hint went away before it came to rest');
      expect(first.spot, "one of Hint's marks is in the scene").not.toBeNull();
      // The player taps what the hint rings.
      const moves = () => page.evaluate(() => window.__riddle!.getState().moves.length);
      const before = await moves();
      await page.touchscreen.tap(first.spot!.x, first.spot!.y);
      await page.waitForTimeout(400);
      const played = (await moves()) !== before;
      const second = played ? null : await hintAtRest(page, names, true);
      // A mark of Hint's that is new, or that has gone somewhere else (the same ring, now round the pump).
      const fresh = (second?.boxes ?? []).filter((b) => {
        const was = first.boxes.find((a) => a.id === b.id);
        return !was || Math.abs(was.left - b.left) + Math.abs(was.top - b.top) + Math.abs(was.right - b.right) + Math.abs(was.bottom - b.bottom) > 8;
      });
      console.log(`[pick] level ${level.number} at ${sizeOf(page)}: ${played ? 'the tap played the move' : !second ? 'the toast went away' : `${fresh.length} mark(s) new or moved, of ${second.ids.length}`}`);
      if (PICK_BRINGS_A_MARK.includes(level.number)) expect(fresh.length, `the pick brought a mark of Hint's, or moved one (${played ? 'the tap played a move' : second ? 'the same marks stayed' : 'the toast went away'})`).toBeGreaterThan(0);
      if (!second || !fresh.length) return;
      const shots = join(test.info().project.outputDir, 'hints', test.info().project.name);
      mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: join(shots, `${String(level.number).padStart(2, '0')}-picked.png`) });
      expect([...second.covers.map((c) => `covers ${c}`), ...second.faults], `level ${level.number} at ${sizeOf(page)}, "${second.text}", once its piece is picked, ${whereIs(second)}`).toEqual([]);
    });
  }
});
