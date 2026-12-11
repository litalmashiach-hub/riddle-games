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
 * - it covers nothing else its words name that Hint draws no mark on: every box the level gives for such a thing
 *   (the objects named "hint-named"), and in level 8, read from the scene as drawn, the glass of both flasks its
 *   words name ("Pour 5 litres from the 8 litre flask into the 5 litre flask" rings the 8 litre flask only), and the number plate in front
 *   of each of the three flasks ("0 / 5 L"): the words tell the flasks apart by their litres, and only the plates
 *   say which empty flask is which;
 * - it covers no button, of the scene or of the play screen's bars, and stays whole on the screen, under the top bar
 *   and inside the iPhone's safe area at the left, the right and the bottom;
 * - its words are no smaller than the standard size.
 *
 * What is read here is read from the scene and the page as drawn, not from what the game says it avoids: the file
 * runs as it is against the game before the fix, and fails there. Every cover along the way is gathered, so one run
 * names them all. A picture of each cover, and of each new way the
 * toast was placed, is saved under `test-results/hints/<project>/`, up to eight a level (one for a level's covers).
 *
 * The moves are played through the debug hook, so nothing is ever picked up on the way. A hint that takes a pick
 * first ("Fill the 5 litre jug": the jug, then the pump) shows its second mark only once the piece is
 * picked, with the toast still up. The second group below taps the piece that each level's first hint rings, and
 * looks at the toast again where that brings a new mark.
 *
 * Runs at 667 by 375 (iPhone SE, no safe area), 852 by 393 and 956 by 440 (largest iPhone), each with its safe
 * area. Every move is played, so the whole file takes about as long as the play-through of every level. Level 8 is
 * played once more at 1133 by 744, an iPad mini held sideways: there the toast stands over the bottom bar, in the
 * middle of the scene, and it lay over the plates of the 5 L and the 3 L flask.
 */

/** The safe area that each iPhone size gives the page held sideways (Dynamic Island on the left), in points. */
const SAFE: Record<number, { left: number; right: number; bottom: number }> = {
  667: { left: 0, right: 0, bottom: 0 },
  // An iPad mini held sideways: its home bar.
  1133: { left: 0, right: 0, bottom: 20 },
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

/**
 * The flasks that the words of a hint of level 8 name, by the litres each holds: "Pour 5 litres from the 8 litre
 * flask into the 5 litre flask" names the 8 and the 5. Hint rings one of them only.
 */
const flasksIn = (text: string) => [...text.matchAll(/\bthe (\d+) litre flask\b/g)].map((m) => Number(m[1]));

/** What is looked at beside Hint's marks and the board's labels: the flasks level 8's words name (with them, all three plates), and this screen's safe area. */
interface Beside {
  flasks: number[];
  safe: { left: number; right: number; bottom: number };
}

/**
 * The levels that give a box of their own (a "hint-named" object) for something their hints name and Hint draws no
 * mark on: level 8's flasks and plates, level 10's pillars, level 22's pancakes. Read here, those boxes are what
 * the game itself keeps clear of, so they show that the toast keeps clear, not that a box is where its thing is:
 * only level 8's are also read from the scene as drawn. Every hint of these levels must show one.
 */
const GIVES_BOXES: number[] = [8, 10, 22];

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
  /** How many boxes the level itself gives for things the words name ("hint-named") were looked at. */
  things: number;
  /** How many of level 8's plates and flasks were found as drawn, and looked at. */
  drawn: number;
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
async function hintAgainstNamed(page: Page, names: { word: string; name: string }[], picked = false, flasks: number[] = []): Promise<Look | null> {
  const beside: Beside = { flasks, safe: safeOf(page) };
  return page.evaluate(([names, swell, picked, beside]) => {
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
    // What the words name that Hint draws no mark on. First the boxes the level itself gives for such things.
    let things = 0;
    let drawn = 0;
    scene.traverse((o: any) => {
      if (o.name !== 'hint-named' || !o.userData.size || !shown(o)) return;
      const [hw, hh, hd] = (o.userData.size as number[]).map((n) => n / 2);
      const pts: [number, number][] = [];
      for (const x of [-hw, hw]) for (const y of [-hh, hh]) for (const z of [-hd, hd]) pts.push(toPage(o, x, y, z));
      const box = boxOf(pts);
      things++;
      if (over(toast, box)) covers.push(`a thing the words name, at ${where(box)}`);
    });
    // Level 8's flasks, as drawn: the plates on the page that say "/ 8 L", "/ 5 L" and "/ 3 L", all three, and
    // the glass that stands over the plate of each flask the words name (the only shapes in that scene turned on a lathe).
    if (beside.flasks.length) {
      const plates = [...document.querySelectorAll('span')]
        .map((sp) => ({ litres: /^\/\s*(\d+)\s*L$/.exec((sp.textContent ?? '').trim())?.[1], plate: sp.parentElement! }))
        .filter((pl) => pl.litres)
        .map((pl) => ({ litres: Number(pl.litres), box: pl.plate.getBoundingClientRect() as B }));
      const glass: B[] = [];
      scene.traverse((o: any) => {
        if (!o.isMesh || o.geometry.type !== 'LatheGeometry' || !shown(o)) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox;
        const pts: [number, number][] = [];
        for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) pts.push(toPage(o, x, y, z));
        glass.push(boxOf(pts));
      });
      if (plates.length !== 3) faults.push(`${plates.length} flask plates are on the page, not three`);
      for (const plate of plates) {
        drawn++;
        if (over(toast, plate.box)) covers.push(`the ${plate.litres} L flask's plate at ${where(plate.box)}`);
      }
      for (const litres of beside.flasks) {
        const plate = plates.find((pl) => pl.litres === litres);
        const mid = plate ? (plate.box.left + plate.box.right) / 2 : NaN;
        const own = glass.filter((g) => g.left < mid && g.right > mid);
        if (!plate || !own.length) {
          faults.push(`the ${litres} L flask the words name was not found in the scene (${plate ? 'its plate only' : 'no plate'})`);
          continue;
        }
        drawn++;
        const flask = boxOf(own.flatMap((g) => [[g.left, g.top], [g.right, g.bottom]] as [number, number][]));
        if (over(toast, flask)) covers.push(`the ${litres} L flask at ${where(flask)}`);
      }
    }
    for (const b of document.querySelectorAll('button')) {
      // The hint's own ✕ ("Close") is part of it, not a button it lies over.
      if (b.closest('[data-testid="hint-toast"]')) continue;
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
    else if (toast.left < beside.safe.left - 0.5 || toast.right > innerWidth - beside.safe.right + 0.5 || toast.bottom > innerHeight - beside.safe.bottom + 0.5)
      faults.push(`outside the safe area (${beside.safe.left} at the left, ${beside.safe.right} at the right, ${beside.safe.bottom} at the bottom)`);
    if (toast.top < bar.bottom) faults.push(`under the top bar, which ends at ${Math.round(bar.bottom)}`);
    // How the game placed it, for the pictures only: in a lane, lifted, stepped aside, or with smaller words.
    const d = holder.dataset;
    const placed = [d.hintLane && `lane ${d.hintLane}`, Number(d.hintLift) && `lift ${d.hintLift}`, Number(d.hintShift) && `shift ${d.hintShift}`, d.hintFit && `words ${d.hintFit}`].filter(Boolean).join(', ');
    return { text: pill.textContent ?? '', toast, px: parseFloat(getComputedStyle(pill).fontSize), rest, covers, faults, marks: ids.length, labels: named, things, drawn, ids, boxes, spot, placed };
  }, [names, SWELL, picked, beside] as const);
}

/** The toast once it has sprung in and held its place for three looks. Null if it went away before that, or never held still. */
async function hintAtRest(page: Page, names: { word: string; name: string }[], picked = false, flasks: number[] = []): Promise<Look | null> {
  let look = await hintAgainstNamed(page, names, picked, flasks);
  let same = 0;
  for (let tries = 0; look && same < 3 && tries < 30; tries++) {
    await page.waitForTimeout(120);
    const next = await hintAgainstNamed(page, names, picked, flasks);
    same = next && next.rest && JSON.stringify(next.toast) === JSON.stringify(look.toast) ? same + 1 : 0;
    look = next;
  }
  return look?.rest && same >= 3 ? look : null;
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

/**
 * Plays the level at the largest text size on the screen the page has, Hint before each move of the win that Hint
 * leads to, and fails with every cover and fault found on the way.
 */
async function playWithHints(page: Page, level: Level) {
  await openLevel(page, level);
  const found: string[] = [];
  let hints = 0;
  let looked = 0;
  // A picture of each new way the toast was placed, and of each cover, up to eight a level.
  const pictured = new Set<string>();
  // On another screen than the project's own (the iPad mini's), the pictures go beside the project's.
  const own = test.info().project.use.viewport?.width === page.viewportSize()!.width;
  const shots = join(test.info().project.outputDir, 'hints', own ? test.info().project.name : `${test.info().project.name}-at-${page.viewportSize()!.width}`);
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
    const flasks = level.number === 8 ? flasksIn(text) : [];
    const look = await hintAtRest(page, namesIn(text), false, flasks);
    if (!look) throw new Error(`the hint of move ${step + 1}, "${text}", went away before it came to rest, or never held still`);
    hints++;
    looked += look.marks + look.labels;
    // Level 8: the words name two flasks, and the three plates and both flasks were found as drawn.
    if (level.number === 8) {
      expect(flasks, `before move ${step + 1}, "${text}": the two flasks the words name`).toHaveLength(2);
      expect(look.drawn, `before move ${step + 1}, "${text}": the three plates and the two flasks were looked at`).toBe(5);
    }
    // The levels that give a box for what their words name and Hint doesn't ring: it was there to look at.
    if (GIVES_BOXES.includes(level.number)) expect(look.things, `before move ${step + 1}, "${text}": the level's own boxes for what the words name`).toBeGreaterThan(0);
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
}

test.describe('at the largest text size, the hint covers nothing it names', () => {
  for (const level of LEVELS) {
    test(`level ${level.number} ${level.title}`, async ({ page }) => {
      await playWithHints(page, level);
    });
  }
});

/**
 * Level 8 on an iPad mini held sideways (1133 by 744 points). On an iPad the toast stands over the bottom bar, in
 * the middle of the scene, where the flasks' plates are: at the largest text size it lay over "0 / 5 L" and
 * "0 / 3 L". Run once, on the iPhone project: the screen is set here.
 */
test.describe('at the largest text size on an iPad mini, the hint covers nothing it names', () => {
  for (const level of LEVELS.filter((l) => l.number === 8)) {
    test(`level ${level.number} ${level.title}`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set to the iPad mini here');
      await page.setViewportSize({ width: 1133, height: 744 });
      await playWithHints(page, level);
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
      const words = (await page.getByTestId('hint-toast').textContent()) ?? '';
      const names = namesIn(words);
      const flasks = level.number === 8 ? flasksIn(words) : [];
      const first = await hintAtRest(page, names, false, flasks);
      if (!first) throw new Error('the first hint went away before it came to rest, or never held still');
      expect(first.spot, "one of Hint's marks is in the scene").not.toBeNull();
      // The player taps what the hint rings.
      const moves = () => page.evaluate(() => window.__riddle!.getState().moves.length);
      const before = await moves();
      await page.touchscreen.tap(first.spot!.x, first.spot!.y);
      await page.waitForTimeout(400);
      const played = (await moves()) !== before;
      const second = played ? null : await hintAtRest(page, names, true, flasks);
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

/**
 * The levels where a quick turn of the scene, a hint up, made the hint's words shrink and stay small: the toast
 * runs after the ring, its words a step smaller at each search, and before, they stayed that small until the hint
 * went, though the scene had long come to rest with room for more (level 30 at 852 by 393: 30 pixels down to 18).
 */
const QUICK_TURN: number[] = [30];

/** How long a five-second timer runs in the group below, in milliseconds (the hint itself now stays until closed). */
const HINT_HELD = 60_000;

test.describe("at the largest text size, the hint's words come back to the size that fits after a quick turn of the scene", () => {
  for (const level of LEVELS.filter((l) => QUICK_TURN.includes(l.number))) {
    test(`level ${level.number} ${level.title}`, async ({ page }) => {
      // The hint once left after five seconds, while a scene drawn in software was often still turning: the turn
      // takes as long as its frames do. It now stays until closed; any five-second timer still runs longer here.
      // Nothing of how the toast is placed is touched.
      await page.addInitScript((held) => {
        const set = window.setTimeout;
        (window as any).setTimeout = (fn: TimerHandler, ms?: number, ...rest: unknown[]) => set(fn, ms === 5000 ? held : ms, ...rest);
      }, HINT_HELD);
      await openLevel(page, level);
      const cdp = await page.context().newCDPSession(page);
      const toast = page.getByTestId('hint-toast');
      await noteMarks(page);
      await hintButton(page).tap();
      await expect(toast).toBeVisible();
      const names = namesIn((await toast.textContent()) ?? '');
      const first = await hintAtRest(page, names);
      if (!first) throw new Error('the hint went away before it came to rest, or never held still');
      const { width, height } = page.viewportSize()!;
      const turn = () => page.evaluate(() => (window as any).__camera.controls.current.getAzimuthalAngle() as number);
      const moves = () => page.evaluate(() => window.__riddle!.getState().moves.length);
      /** Remembers where the camera is, under `name`. */
      const note = (name: string) => page.evaluate((name) => void ((window as any)[name] = (window as any).__camera.camera.position.clone()), name);
      /**
       * Puts the camera where it was noted under `name`, at once: the quickest turn there is. The controls ease a
       * turn out over many frames, so it is put there again until it stays, and held there for `rest` milliseconds.
       */
      const put = async (name: string, angle: number, rest: number) => {
        const place = () =>
          page.evaluate((name) => {
            const w = window as any;
            w.__camera.camera.position.copy(w[name]);
            w.__camera.controls.current.update();
          }, name);
        for (let held = 0, tries = 0; held < 3 && tries < 40; tries++) {
          held = Math.abs((await turn()) - angle) < 2e-3 ? held + 1 : 0;
          await place();
          await page.waitForTimeout(300);
        }
        await page.waitForTimeout(rest);
        expect(Math.abs((await turn()) - angle), 'the camera is where it was put, to within half a degree').toBeLessThan(0.01);
      };
      const [from, played] = [await turn(), await moves()];
      await note('__cameraWas');
      let least = first.px;
      const watch = async () => {
        const look = await hintAgainstNamed(page, names);
        if (!look) throw new Error('the hint went away during the turn');
        least = Math.min(least, look.px);
        return look;
      };
      // One finger, over the sky above the board, 96 points to the right, a step a frame.
      const x0 = width / 2;
      const y0 = Math.round(height * 0.24);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
      for (let i = 1; i <= 16; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + 6 * i, y: y0, id: 1 }] });
        await page.waitForTimeout(30);
        if (i % 4 === 0) await watch();
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      // Until the scene has come to rest: the camera where it was, three looks running.
      for (let was = await turn(), same = 0, tries = 0; same < 3 && tries < 60; tries++) {
        await page.waitForTimeout(250);
        await watch();
        const now = await turn();
        same = Math.abs(now - was) < 1e-4 ? same + 1 : 0;
        was = now;
      }
      const turned = await turn();
      await note('__cameraTurned');
      expect(Math.abs(turned - from), 'the drag turned the scene').toBeGreaterThan(0.2);
      expect(await moves(), 'the drag played no move').toBe(played);
      // And a good while longer than the words take to begin at full size again, on a slow machine too.
      await page.waitForTimeout(2500);
      const last = await hintAtRest(page, names);
      if (!last) throw new Error('the hint did not hold still once the scene had come to rest');
      least = Math.min(least, last.px);
      console.log(`[turn] level ${level.number} at ${sizeOf(page)}: words of ${first.px} pixels before the turn, ${least} at the least, ${last.px} once the scene had come to rest`);
      // The turn made the words smaller: else nothing below shows anything.
      expect(least, `level ${level.number} at ${sizeOf(page)}: the words at the least during the turn, against the ${first.px} pixels before it`).toBeLessThan(first.px);
      expect([...last.covers.map((c) => `covers ${c}`), ...last.faults], `level ${level.number} at ${sizeOf(page)}, "${last.text}", once the scene had come to rest after the turn, ${whereIs(last)}`).toEqual([]);
      // And back, the same hint still up: the scene is the one the hint first came to rest in, so its words are as
      // large again as they were. (They first shrank only a little way from here, which must not count as "here".)
      await put('__cameraWas', from, 2500);
      const back = await hintAtRest(page, names);
      if (!back) throw new Error('the hint did not hold still once the scene was turned back');
      console.log(`[turn] level ${level.number} at ${sizeOf(page)}: turned back, words of ${back.px} pixels, as against ${first.px} before the turn`);
      expect(back.px, `level ${level.number} at ${sizeOf(page)}: the words once the scene was turned back to where the hint first stood, against its words then`).toBeGreaterThanOrEqual(first.px);
      expect([...back.covers.map((c) => `covers ${c}`), ...back.faults], `level ${level.number} at ${sizeOf(page)}, "${back.text}", once the scene was turned back, ${whereIs(back)}`).toEqual([]);
      // Last, what fits where the turn ended: the scene is put there again and a new hint asked, the toast still
      // up. The hint that was turned under must have had words no smaller than this one's, once at rest there.
      await put('__cameraTurned', turned, 600);
      await hintButton(page).tap();
      await page.waitForTimeout(600);
      const fresh = await hintAtRest(page, names);
      if (!fresh) throw new Error('the new hint went away before it came to rest, or never held still');
      console.log(`[turn] level ${level.number} at ${sizeOf(page)}: a new hint where the turn ended has words of ${fresh.px} pixels, as against ${last.px}`);
      expect(last.px, `level ${level.number} at ${sizeOf(page)}: the words once the scene had come to rest after the turn, against a new hint's in the same scene (${least} pixels at the least on the way)`).toBeGreaterThanOrEqual(fresh.px);
    });
  }
});
