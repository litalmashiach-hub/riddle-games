import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { setSystemBodySize, SYSTEM_BODY } from '../../textFit';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { BASKET_FLOOR, BALLOON_SCALE, DOCK_X, seat, slot } from '../../../levels/07-jealous-couples/src/places';
import { nameOf, type Bird, type Side } from '../../../levels/07-jealous-couples/src/rules';

/**
 * Level 7 says why it refuses a tap in a bubble over the balloon: "The balloon is over there!", "Only two fit in the
 * basket!" and "Someone has to fly it!". The balloon's top is off the screen on a phone held sideways, and the bubble
 * was drawn up there with it: on every iPhone size only its lower rim showed, at the standard text size too. The
 * player heard the refusal and could not read why.
 *
 * Each of the three is brought up here by a real touch, at the standard text size and at the largest. On every frame
 * once it has popped in it must stand whole on the screen, inside the safe area (the Dynamic Island's side), clear of
 * the shell's bars and buttons, and off what the player taps next: the birds, the basket and the Fly button.
 *
 * On each iPhone project at its own size, and on `iphone-landscape` also on the narrowest iPhone screen (an SE with
 * Display Zoom), the folding iPhone's outer and inner screen, and an iPad.
 */

interface Screen {
  name: string;
  width: number;
  height: number;
  left: number;
  right: number;
  bottom: number;
}

const OWN: Record<number, Screen> = {
  667: { name: 'iPhone SE', width: 667, height: 375, left: 0, right: 0, bottom: 0 },
  852: { name: 'iPhone 15', width: 852, height: 393, left: 59, right: 59, bottom: 21 },
  956: { name: 'iPhone Pro Max', width: 956, height: 440, left: 62, right: 62, bottom: 21 },
};
const MORE: Screen[] = [
  { name: 'iPhone SE with Display Zoom', width: 568, height: 320, left: 0, right: 0, bottom: 0 },
  { name: 'folding iPhone, outer screen', width: 678, height: 466, left: 0, right: 84, bottom: 34 },
  { name: 'folding iPhone, inner screen', width: 951, height: 669, left: 0, right: 84, bottom: 34 },
  { name: 'iPad', width: 1024, height: 768, left: 0, right: 0, bottom: 0 },
];

/**
 * How much of a bird, from its top down, the notice may touch, as a share of its height. A top hat is about a quarter
 * of its bird. On a screen 320 points high, at the largest text, the notice reaches 4 to 6 points into Mr Coral's hat
 * (39 points of bird, which bobs as it breathes); nowhere else does it reach a bird at all.
 */
const HAT_SHARE = 0.2;
/** The three notices, by their first words. */
const NOTICES = { empty: 'Someone has to fly it', full: 'Only two fit in the basket', away: 'The balloon is' };

const level = LEVELS.find((l) => l.id === 'jealous-couples')!;

/** Reads the bubble that starts with `words` on every frame after its pop-in, until it goes: what is wrong with where it stands. */
function readNotice(page: Page, words: string, screen: Screen, basket: { x: number; y: number }[]) {
  return page.evaluate(
    ([words, screen, basket, hatShare]) =>
      new Promise<{ frames: number; box: number[] | null; faults: string[] }>((done) => {
        const faults = new Set<string>();
        const asked = performance.now();
        let came = false;
        let frames = 0;
        let box: number[] | null = null;
        const look = () => {
          const now = performance.now();
          const el = [...document.querySelectorAll<HTMLElement>('[data-speech]')].find((e) => e.textContent!.startsWith(words));
          if (el) came = true;
          if ((came && !el) || now - asked > 8000) return done({ frames, box, faults: [...faults] });
          // Its pop-in (Bubble.tsx: `riddle-pop`) swells a little past its size: those frames are not read.
          if (el && !el.getAnimations().some((a) => a.playState === 'running')) {
            frames++;
            const r = el.getBoundingClientRect();
            box = [r.left, r.top, r.right, r.bottom].map(Math.round);
            const at = `at (${box[0]}, ${box[1]}) to (${box[2]}, ${box[3]})`;
            if (r.top < 0 || r.left < screen.left || r.right > innerWidth - screen.right || r.bottom > innerHeight - screen.bottom) faults.add(`not whole on the screen, ${at}`);
            const on = (b: { left: number; top: number; right: number; bottom: number }) => Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1;
            for (const e of document.querySelectorAll<HTMLElement>('[data-hud-panel], button, [role="switch"]')) {
              const b = e.getBoundingClientRect();
              if (b.width < 8 || b.height < 8) continue;
              if (on(b)) faults.add(`meets "${(e.getAttribute('aria-label') || e.textContent || '').trim()}", ${at}`);
            }
            // The birds are the listening figures; the balloon, the only listener in the middle row, is a backdrop.
            for (const t of window.__taps.targets()) {
              if (!t.handlers.includes('onClick') || !t.drawn || Math.abs(Math.abs(t.world[0]) - screen.dock) < 0.05) continue;
              if (on({ left: t.drawn.x0, top: t.drawn.y0 + (t.drawn.y1 - t.drawn.y0) * hatShare, right: t.drawn.x1, bottom: t.drawn.y1 })) faults.add(`covers more than a bird's hat, ${at}`);
            }
            const edge = Math.min(...basket.map((p) => p.y));
            if (r.bottom > edge) faults.add(`reaches down to the basket (${Math.round(edge)}), ${at}`);
          }
          requestAnimationFrame(look);
        };
        look();
      }),
    [words, { ...screen, dock: DOCK_X }, basket, HAT_SHARE] as const,
  );
}

for (const text of [
  { name: 'the standard text size', body: SYSTEM_BODY.standard, grow: 1 },
  { name: 'the largest text size', body: SYSTEM_BODY.ax5, grow: 2 },
]) {
  for (const own of [true, false]) {
    test(`level 7: every notice over the balloon stands whole at ${text.name}${own ? '' : ', on the other screens'}`, async ({ page }, info) => {
      test.skip(!own && info.project.name !== 'iphone-landscape', 'The other screens are read once.');
      const screens = own ? [OWN[page.viewportSize()!.width]] : MORE;
      const cdp = await page.context().newCDPSession(page);
      const fit = async (s: Screen) => {
        await page.setViewportSize({ width: s.width, height: s.height });
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: s.left, right: s.right, bottom: s.bottom } });
      };
      await fit(screens[0]);
      await setSystemBodySize(page, text.body);
      await page.addInitScript(READ_SCENE);
      await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      await page.waitForFunction(() => window.__taps.ready());
      await expect(page.locator('html')).toHaveAttribute('data-text-grow', String(text.grow));

      const faults: string[] = [];
      for (const s of screens) {
        await fit(s);
        // The scene takes its new size on the next frames.
        await page.waitForTimeout(400);
        await waitCameraStill(page);
        await waitIdle(page);
        const taps = new Taps(page, level, { width: s.width, height: s.height });
        const fly = page.getByRole('button', { name: /^Fly / });
        const bird = async (b: Bird) => {
          const t = await taps.targetNear(slot(b, 'L'), { handler: 'onClick', within: 0.1 });
          expect(t, `${nameOf(b)} stands on the left island`).toBeTruthy();
          // On the narrowest screen at the largest text the grown Fly button lies over most of the birds (a fault of its
          // own, not looked at here): it lets the touch through, so that the notices can be read there too.
          await fly.evaluate((e) => (e.style.pointerEvents = 'none'));
          await taps.tapVisible(t!, nameOf(b));
          await fly.evaluate((e) => (e.style.pointerEvents = 'auto'));
        };
        const read = async (words: string, side: Side, tap: () => Promise<unknown>) => {
          // The basket's rim, a little over the riders' feet.
          const rim = await Promise.all([0, 1].map((i) => taps.screenOf([seat(side, i)[0], (BASKET_FLOOR + 0.4) * BALLOON_SCALE, 0])));
          const look = readNotice(page, words, s, rim);
          await tap();
          const seen = await look;
          const where = `${s.name} (${s.width} by ${s.height}), "${words}…"`;
          if (!seen.frames) faults.push(`${where}: never read after its pop-in`);
          faults.push(...seen.faults.map((f) => `${where}: ${f}`));
          info.annotations.push({ type: 'notice', description: `${where}: ${seen.frames} frames, ${JSON.stringify(seen.box)}` });
        };

        await read(NOTICES.empty, 'L', () => fly.tap());
        // Mr and Mrs Coral hop in; then there is no room for Mr Teal.
        for (const b of ['g0', 'l0'] as const) {
          await bird(b);
          await expect(fly).toHaveAccessibleName(new RegExp(nameOf(b)));
          // Let it land in the basket before the next touch.
          await page.waitForTimeout(700);
        }
        await read(NOTICES.full, 'L', () => bird('g1'));

        // The balloon flies off with the first pair of a win (through the debug hook: the flight is not what is read).
        await playMove(page, level.moves[0], 1);
        await waitIdle(page);
        await read(NOTICES.away, 'R', () => bird('g1'));
        await page.evaluate(() => window.__riddle!.getState().undo());
        await waitIdle(page);
      }
      expect(faults).toEqual([]);
    });
  }
}
