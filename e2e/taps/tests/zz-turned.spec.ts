import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KNOWN_FAULTS } from '../../known-faults';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, savedStars, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { ALLOW_FAKE_POINTER, FAKE_POINTER, READ_SCENE, TapFault, Taps, waitCameraStill, waitIdle } from '../harness';
import { KNOWN_TAP_FAULTS } from '../known-tap-faults';
import { BROKEN_PLAYERS, PLAYERS } from '../players';
import { insets, kept, look, parse, toScreen } from '../duo';

/**
 * Every level, won by touches on its 3D scene and on the scene's own buttons, the way a finger would.
 * The shortest solution comes from the game's solver. The debug hook is only read: no move is made
 * through it, and nothing is undone, redone or restarted through it.
 *
 * With E2E_PRESS_HOLD_MS set (say 900), every tap on the scene is instead a press held that long and lifted
 * with no click after it, as iOS does after a long press. Page buttons are still tapped.
 */
const PRESS_HOLD_MS = process.env.E2E_PRESS_HOLD_MS ? Number(process.env.E2E_PRESS_HOLD_MS) : null;
for (const level of LEVELS) {
  const nn = String(level.number).padStart(2, '0');
  test(`level ${nn} ${level.id}: won by taps alone`, async ({ page, faults }, testInfo) => {
    const player = PLAYERS[level.id];
    expect(player, `a real-tap player for ${level.id} (e2e/taps/players/index.ts)`).toBeTruthy();
    const known = (KNOWN_TAP_FAULTS[level.id] ?? []).find((k) => k.sizes.includes(testInfo.project.name));
    // The play-through tests list a page error that some levels throw as play starts. It is theirs to
    // watch: here it is only set apart, so that this run speaks of taps alone.
    const pageFault = KNOWN_FAULTS[level.id];
    if (pageFault?.when === 'start') faults.knownPattern = pageFault.pageError;

    const size = page.viewportSize()!;
    const taps = new Taps(page, level, size);
    taps.pressHoldMs = PRESS_HOLD_MS;
    const started = Date.now();
    const result = {
      level: level.number,
      id: level.id,
      size: `${size.width}x${size.height}`,
      moves: level.moves.length,
      won: false,
      movesMade: 0,
      touches: 0,
      seconds: 0,
      fault: null as null | { kind: string; step: number; detail: string; move: unknown },
    };
    const keep = async () => {
      result.touches = taps.log.length;
      result.seconds = Math.round((Date.now() - started) / 1000);
      const dir = join(testInfo.project.outputDir, 'results', testInfo.project.name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${nn}-${level.id}.json`), JSON.stringify({ ...result, folds, looks, log: taps.log }, null, 1));
      await testInfo.attach('touches', { body: JSON.stringify(taps.log, null, 1), contentType: 'application/json' });
    };

    const [here, there] = testInfo.project.name.split('_').map(parse);
    const cdp = await page.context().newCDPSession(page);
    await insets(cdp, here);
    const N = level.moves.length;
    // Folds: `there` before move N/3 with nothing moving, back while move 2N/3 still plays, `there` again at the last move.
    const openAt = Math.max(1, Math.floor(N / 3)), closeAt = Math.max(openAt + 1, Math.floor((2 * N) / 3));
    const folds: any[] = [];
    const looks: any[] = [];
    const fold = async (to: typeof here, when: string, step: number) => {
      const before = await kept(page);
      const busy = await page.evaluate(() => window.__riddle!.getState().busy);
      await toScreen(page, cdp, to);
      (taps as any).size = { width: to.width, height: to.height };
      const during = await kept(page);
      await waitIdle(page);
      await page.waitForTimeout(500);
      await waitCameraStill(page);
      const after = await kept(page);
      folds.push({ when, step, busy, same: before === during && before === after, look: await look(page) });
      await page.screenshot({ path: join(testInfo.project.outputDir, 'results', testInfo.project.name, `${nn}-${when}.png`) });
      if (before !== during || before !== after) throw new Error(`LOST AT A FOLD (${when}): ${before} -> ${after}`);
    };
    await page.addInitScript(READ_SCENE);
    if (PRESS_HOLD_MS !== null) await page.addInitScript(ALLOW_FAKE_POINTER, FAKE_POINTER);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title, () => {
      if (pageFault?.when === 'start') faults.knownOpen = true;
    });
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    await waitIdle(page);

    let fault: TapFault | null = null;
    try {
      { const d = join(testInfo.project.outputDir, 'results', testInfo.project.name); mkdirSync(d, { recursive: true }); await page.screenshot({ path: join(d, `${nn}-start.png`) }); }
      looks.push(await look(page));
      {
        // The player turns the view with one finger first, as anyone may.
        const Y = size.height * 0.8, X = size.width * 0.5;
        const t = (type: string, pts: any[]) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: pts });
        await t('touchStart', [{ x: X, y: Y, id: 0 }]);
        for (let k = 1; k <= 12; k++) { await t('touchMove', [{ x: X - k * 9, y: Y, id: 0 }]); await page.waitForTimeout(30); }
        await t('touchEnd', []);
        await waitCameraStill(page);
      }
      await player.setup?.(taps);
      for (const [i, move] of level.moves.entries()) {
        taps.step = i + 1;
        if (there && i === openAt) await fold(there, 'opened', i);
        const before = await taps.snapshot();
        expect(before.moves.length, 'moves made before this step').toBe(i);
        await player.move(taps, move, before.state, i);
        // The session must now hold exactly one more move, and it must lead where the aimed one leads.
        try {
          await page.waitForFunction((n) => window.__riddle!.getState().moves.length >= n, i + 1, { timeout: 12_000 });
        } catch {
          throw new TapFault('no-move', i + 1, `no move followed the touches for ${JSON.stringify(move)}. Last touch: ${taps.lastTouch()}`);
        }
        const after = await page.evaluate(
          ([prev, want]) => {
            const s = window.__riddle!.getState();
            const r = s.level.rules;
            return { count: s.moves.length, played: s.moves[s.moves.length - 1], same: r.key(s.history[s.history.length - 1]) === r.key(r.apply(prev, want)) };
          },
          [before.state, move] as const,
        );
        if (after.count !== i + 1 || !after.same) {
          throw new TapFault('wrong-move', i + 1, `aimed at ${JSON.stringify(move)}, the game played ${JSON.stringify(after.played)}. Last touch: ${taps.lastTouch()}`);
        }
        result.movesMade = i + 1;
        if (i === 0 && pageFault?.when === 'start') faults.knownOpen = false;
        if (there && i + 1 === closeAt && i + 1 < N) await fold(here, 'closed-in-a-move', i + 1);
        if (there && i + 1 === N) {
          // The winning move still plays: open the phone now.
          await toScreen(page, cdp, there);
          (taps as any).size = { width: there.width, height: there.height };
        }
        await waitIdle(page);
        if (process.env.LOW_STEPS) await page.screenshot({ path: join(testInfo.project.outputDir, 'results', testInfo.project.name, `${nn}-step${i + 1}.png`) });
      }
      try {
        await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
      } catch {
        throw new TapFault('no-win', level.moves.length, 'every move was made by touch, and the win card did not show');
      }
    } catch (e) {
      if (!(e instanceof TapFault)) {
        await keep();
        throw e;
      }
      fault = e;
      result.fault = { kind: e.kind, step: e.step, detail: e.detail, move: level.moves[e.step - 1] };
    }

    if (!fault) {
      await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
      const end = await taps.snapshot();
      expect(end.kind).toBe('won');
      expect(end.moves.length, 'won in the shortest number of moves').toBe(level.moves.length);
      expect(end.hintsUsed, 'no hint was taken').toBe(0);
      expect((await savedStars(page))[level.id], 'stars saved on the device').toBe(3);
      result.won = true;
      looks.push(await look(page));
      await page.screenshot({ path: join(testInfo.project.outputDir, 'results', testInfo.project.name, `${nn}-won.png`) });
    }
    await keep();
    expectClean(faults);

    if (fault) {
      const shot = await page.screenshot();
      await testInfo.attach(`fault at step ${fault.step}`, { body: shot, contentType: 'image/png' });
      const dir = join(testInfo.project.outputDir, 'results', testInfo.project.name);
      writeFileSync(join(dir, `${nn}-${level.id}-fault.png`), shot);
    }
    if (known) {
      if (fault && (!known.steps.includes(fault.step) || fault.kind !== known.kind)) {
        throw new Error(`A tap fault is listed for this level at step ${known.steps.join(' or ')} (${known.kind}), and another one came: ${fault.message}`);
      }
      // A fault listed as happening only sometimes may also not come: then the level is won like any other,
      // and the run says so. When it comes, at a listed step and of the listed kind, it is an expected failure.
      if (known.sometimes && !fault) {
        testInfo.annotations.push({ type: 'listed tap fault did not come this time', description: known.reason });
      } else {
        test.fail(true, known.reason);
      }
    }
    if (fault) throw fault;
  });
}

test('every level has a real-tap player', () => {
  expect(BROKEN_PLAYERS, 'player files that could not be loaded').toEqual([]);
  expect(LEVELS.filter((l) => !PLAYERS[l.id]).map((l) => `${l.number} ${l.id}`)).toEqual([]);
});
