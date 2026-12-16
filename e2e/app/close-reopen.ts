/**
 * TEST ONLY (from test/app-play-merged-first-update-B5B8R; on test/ipados27-launch-LLgHd, never for merging). At the launch version the About screen's way back is "Back to levels". Closing the app and opening it
 * again, as a player would, in the middle of a level and right after a win, in the built app in a simulator.
 *
 * Before each close the run reads what is saved, in the page's storage and in the app's own copy (Capacitor's
 * Preferences, read from the page through the app's native store): the stars, the settings and the unfinished
 * level's moves. The app is then ended (XCTest's terminate) and opened again (activate), and the same is read,
 * with what the screen shows: the level reopened with its moves, or the map with the level's stars on its card.
 * Settings are changed once at the start, by touches on About and settings (Music off), so that a lost setting
 * shows. Nothing here writes to the game's storage.
 */
import { LEVELS } from '../levels';
import { sleep, type Backend, type FakePage } from './fake-page';

export const PROGRESS = 'riddle-games:progress:v1';
export const SETTINGS = 'riddle-games:settings:v1';
export const LEVEL = 'riddle-games:level:v1';
const KEYS = [PROGRESS, SETTINGS, LEVEL];

export interface Snap {
  hash: string;
  map: boolean;
  session: { level: string | null; moves: number; status: string } | null;
  local: { stars: Record<string, number> | null; settings: string | null; save: { level: string; moves: number } | 'cleared' | null | { bad: string } };
  copy: { stars: Record<string, number> | null; settings: string | null; save: { level: string; moves: number } | 'cleared' | null | { bad: string } } | null;
  copyError?: string;
  /** The level card's spoken name on the map, when asked for and the map is up. */
  card?: string | null;
  musicSwitch?: string | null;
}

const starsOf = (text: string | null): Record<string, number> | null => {
  if (!text) return null;
  try {
    return JSON.parse(text)?.stars ?? {};
  } catch {
    return { bad: -1 } as any;
  }
};
const saveOf = (text: string | null): Snap['local']['save'] => {
  if (text === null) return null;
  if (text === '') return 'cleared';
  try {
    const v = JSON.parse(text);
    return { level: v.level, moves: Array.isArray(v.moves) ? v.moves.length : -1 };
  } catch {
    return { bad: text.slice(0, 200) };
  }
};
const sameStars = (a: Record<string, number> | null, b: Record<string, number> | null) => JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());
const settingsOf = (t: string | null) => {
  try {
    const v = JSON.parse(t ?? '{}');
    return JSON.stringify({ quality: v.quality ?? null, sound: v.sound ?? null, music: v.music ?? null });
  } catch {
    return `bad ${t}`;
  }
};

export interface Ctx {
  page: FakePage;
  backend: Backend;
  log(s: string): void;
  relaunch(): Promise<void>;
  waitMap(timeout?: number): Promise<void>;
  /** Moves the page's fault lists (errors, outside requests) into the level's record before they are lost with the page. */
  drainFaults(): Promise<void>;
  look(level: number, moment: string): Promise<string>;
}

export function closeReopen(c: Ctx) {
  const { page, log } = c;

  /** What the app's own copy holds for `key`, read through its native store from the page. */
  const copy = async (key: string): Promise<string | null> => {
    const id = `${key}:${Date.now()}:${Math.random()}`;
    await page.evaluate(([k, i]: string[]) => {
      const w = window as any;
      w.__copyRead = w.__copyRead ?? {};
      const C = w.Capacitor;
      const p = C?.Plugins?.Preferences ? C.Plugins.Preferences.get({ key: k }) : C.nativePromise('Preferences', 'get', { key: k });
      p.then((r: any) => { w.__copyRead[i] = { v: r?.value ?? null }; }, (e: any) => { w.__copyRead[i] = { e: String(e) }; });
      return true;
    }, [key, id]);
    const end = Date.now() + 30_000;
    for (;;) {
      const r = await page.evaluate((i: string) => (window as any).__copyRead?.[i] ?? null, id);
      if (r) {
        if (r.e) throw new Error(r.e);
        return r.v;
      }
      if (Date.now() > end) throw new Error("no answer from the app's store in 30 s");
      await sleep(300);
    }
  };

  const snap = async (cardOf?: number): Promise<Snap> => {
    const p = await page.evaluate(
      ([keys, n]: [string[], number]) => {
        const w = window as any;
        const s = w.__riddle?.getState?.();
        const map = !!document.querySelector('[aria-label="About and settings"]') && !location.hash.startsWith('#/level/');
        const card = n ? Array.from(document.querySelectorAll('button')).map((b) => b.getAttribute('aria-label') ?? '').find((l) => l.startsWith(`Level ${n}: `)) ?? null : undefined;
        return {
          hash: location.hash,
          map,
          session: s && location.hash.startsWith('#/level/') ? { level: s.level?.id ?? null, moves: s.moves?.length ?? -1, status: s.status?.kind ?? '?' } : null,
          local: Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])),
          card,
        };
      },
      [KEYS, cardOf ?? 0] as [string[], number],
    );
    const out: Snap = {
      hash: p.hash,
      map: p.map,
      session: p.session,
      local: { stars: starsOf(p.local[PROGRESS]), settings: p.local[SETTINGS], save: saveOf(p.local[LEVEL]) },
      copy: null,
    };
    if (cardOf) out.card = p.card ?? null;
    try {
      const [pr, se, lv] = [await copy(PROGRESS), await copy(SETTINGS), await copy(LEVEL)];
      out.copy = { stars: starsOf(pr), settings: se, save: saveOf(lv) };
    } catch (e) {
      out.copyError = String(e).slice(0, 300);
    }
    return out;
  };

  const short = (s: Snap) =>
    `screen ${s.map ? 'map' : s.hash || '?'}; session ${s.session ? `${s.session.level} ${s.session.moves} moves ${s.session.status}` : '-'}; local: stars ${Object.keys(s.local.stars ?? {}).length} levels, save ${JSON.stringify(s.local.save)}, settings ${settingsOf(s.local.settings)}; copy: ${s.copy ? `stars ${Object.keys(s.copy.stars ?? {}).length} levels, save ${JSON.stringify(s.copy.save)}, settings ${settingsOf(s.copy.settings)}` : `unread (${s.copyError})`}${s.card !== undefined ? `; card "${s.card}"` : ''}`;

  let reopens = 0;
  /** Ends the app and opens it again; waits for its first screen (the map, or a level's rules card). */
  const cycle = async () => {
    await c.drainFaults().catch((e) => log(`close: could not read the page's faults first: ${String(e).slice(0, 200)}`));
    const t0 = Date.now();
    // TEST ONLY (JzjaS, iOS 26): every reopen is logged with its time before it starts, so a stall shows when it began.
    reopens += 1;
    log(`close-reopen #${reopens}: closing and reopening the app now`);
    await c.relaunch();
    log(`close-reopen #${reopens}: the app answered the reopen after ${((Date.now() - t0) / 1000).toFixed(1)} s; waiting for its first screen`);
    await page.waitForFunction(
      () => !!document.querySelector('[aria-label="About and settings"]') || Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0),
      undefined,
      { timeout: 240_000 },
    );
    await sleep(2500);
    return (Date.now() - t0) / 1000;
  };

  return {
    snap,
    short,

    /** Music off by touches on About and settings, then back to the map. Returns the stored settings. */
    async musicOffByTouch() {
      await c.waitMap();
      await page.getByRole('button', { name: 'About and settings' }).tap();
      const music = page.getByRole('switch', { name: 'Music' });
      await music.waitFor({ state: 'visible', timeout: 60_000 });
      await sleep(1200);
      const was = await page.evaluate(() => document.querySelector('[role=switch][aria-label="Music"]')?.getAttribute('aria-checked') ?? null);
      if (was !== 'false') await music.tap();
      await sleep(1500);
      const now = await page.evaluate(() => document.querySelector('[role=switch][aria-label="Music"]')?.getAttribute('aria-checked') ?? null);
      const shot = await c.look(0, 'settings-music-off');
      await page.getByRole('button', { name: 'Back to levels' }).tap();
      await c.waitMap(60_000);
      await sleep(1000);
      const s = await snap();
      log(`close-reopen: Music switch was ${was}, after one touch ${now}; stored ${short(s)}`);
      return { was, now, shot, settings: s.local.settings, copySettings: s.copy?.settings ?? null };
    },

    /**
     * Mid-level: close and reopen; the level must come back on its rules card with the same moves, and the stars
     * and settings as before. The caller then touches "Let's go!" and plays on.
     */
    async midLevel(levelId: string, moves: number, settings: string | null) {
      const before = await snap();
      const faults: string[] = [];
      if (before.local.save === null || before.local.save === 'cleared' || (before.local.save as any).moves !== moves) faults.push(`before the close the saved level held ${JSON.stringify(before.local.save)}, not ${moves} moves of ${levelId}`);
      const seconds = await cycle();
      const after = await snap();
      if (!after.session || after.session.level !== levelId) faults.push(`the app reopened on ${after.map ? 'the map' : after.hash || '?'}, not on ${levelId}`);
      else if (after.session.moves !== moves || after.session.status !== 'playing') faults.push(`${levelId} reopened at ${after.session.moves} moves (${after.session.status}), not ${moves}`);
      if (!sameStars(before.local.stars, after.local.stars)) faults.push(`stars changed over the close: ${JSON.stringify(before.local.stars)} -> ${JSON.stringify(after.local.stars)}`);
      if (settingsOf(after.local.settings) !== settingsOf(settings)) faults.push(`settings came back as ${after.local.settings}, not ${settings}`);
      if (after.copy && !sameStars(after.copy.stars, after.local.stars)) faults.push(`the app's copy holds other stars than the page: ${JSON.stringify(after.copy.stars)}`);
      if (after.copy && settingsOf(after.copy.settings) !== settingsOf(settings)) faults.push(`the app's copy holds settings ${after.copy.settings}`);
      if (after.copy && JSON.stringify(after.copy.save) !== JSON.stringify(after.local.save)) faults.push(`the app's copy holds the save ${JSON.stringify(after.copy.save)}, the page ${JSON.stringify(after.local.save)}`);
      log(`close-reopen mid-level ${levelId} at ${moves} moves: back in ${seconds.toFixed(1)} s; before: ${short(before)}; after: ${short(after)}${faults.length ? `; FAULT: ${faults.join(' | ')}` : '; all came back'}`);
      return { moves, seconds, before, after, faults };
    },

    /**
     * After a win (at the winning move, in the celebration, or on the "Solved!" card): close and reopen; the map must
     * show, the level's stars kept and shown on its card, no level saved, and the settings as before.
     */
    async afterWin(levelId: string, number: number, when: string, settings: string | null, msSinceWin: number, quick = false) {
      // At the winning move the close is made at once: what was saved before it is not read (that would take a second).
      const before = quick ? null : await snap();
      const faults: string[] = [];
      const seconds = await cycle();
      await c.waitMap(120_000).catch(() => undefined);
      await sleep(1000);
      const after = await snap(number);
      const stars = after.local.stars?.[levelId] ?? null;
      if (!after.map) faults.push(`the app reopened on ${after.hash || '?'}${after.session ? ` (${after.session.level} at ${after.session.moves} moves)` : ''}, not the map`);
      if (stars !== 3) faults.push(`${levelId} has ${stars} stars saved after the close, not 3`);
      if (after.copy && (after.copy.stars?.[levelId] ?? null) !== 3) faults.push(`the app's copy has ${after.copy.stars?.[levelId] ?? null} stars for ${levelId}`);
      if (after.map && !/3 of 3 stars/.test(after.card ?? '')) faults.push(`its card on the map reads "${after.card}"`);
      if (after.local.save !== null && after.local.save !== 'cleared') faults.push(`a level is still saved: ${JSON.stringify(after.local.save)}`);
      for (const [id, n] of Object.entries(before?.local.stars ?? {})) if ((after.local.stars?.[id] ?? 0) < n) faults.push(`${id} lost stars over the close (${n} -> ${after.local.stars?.[id] ?? 0})`);
      if (settingsOf(after.local.settings) !== settingsOf(settings)) faults.push(`settings came back as ${after.local.settings}, not ${settings}`);
      if (after.copy && settingsOf(after.copy.settings) !== settingsOf(settings)) faults.push(`the app's copy holds settings ${after.copy.settings}`);
      log(`close-reopen after the win of ${levelId} (${when}, closed ${msSinceWin} ms after the winning move): back in ${seconds.toFixed(1)} s; before: ${before ? short(before) : 'not read'}; after: ${short(after)}${faults.length ? `; FAULT: ${faults.join(' | ')}` : '; all came back'}`);
      return { when, msSinceWin, seconds, before, after, faults };
    },

    /** At the end: close and reopen, then About and settings by a touch; the Music switch must still be off. */
    async finalSettingsLook(settings: string | null) {
      const seconds = await cycle();
      await c.waitMap(120_000);
      await sleep(1000);
      const s = await snap();
      await page.getByRole('button', { name: 'About and settings' }).tap();
      await page.getByRole('switch', { name: 'Music' }).waitFor({ state: 'visible', timeout: 60_000 });
      await sleep(1200);
      const music = await page.evaluate(() => document.querySelector('[role=switch][aria-label="Music"]')?.getAttribute('aria-checked') ?? null);
      const sound = await page.evaluate(() => document.querySelector('[role=switch][aria-label="Sound"]')?.getAttribute('aria-checked') ?? null);
      const shot = await c.look(0, 'settings-after-last-close');
      const faults: string[] = [];
      if (music !== 'false') faults.push(`the Music switch reads ${music} after the last close`);
      if (settingsOf(s.local.settings) !== settingsOf(settings)) faults.push(`settings came back as ${s.local.settings}, not ${settings}`);
      log(`close-reopen last look: back in ${seconds.toFixed(1)} s; Music switch ${music}, Sound switch ${sound}; ${short(s)}${faults.length ? `; FAULT: ${faults.join(' | ')}` : '; settings came back'}`);
      await page.getByRole('button', { name: 'Back to levels' }).tap().catch(() => undefined);
      return { seconds, music, sound, shot, snap: s, faults, total: Object.values(s.local.stars ?? {}).reduce((a, b) => a + b, 0), levels: LEVELS.length };
    },
  };
}
