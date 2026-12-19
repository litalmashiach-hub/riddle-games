import { AGE_CHECK_ON } from './ageCheckSwitch';

/**
 * The optional age check, in the iPhone and iPad app only, and only with the switch on (AGE_CHECK in
 * apps/mobile/ios/AgeCheck.xcconfig, OFF). With it off, main.tsx never loads this file and the build leaves it out.
 * See docs/ios-app.md, "The optional age check".
 *
 * When. Once per launch, a moment after the first screen has drawn and while the game is in front: the app asks iOS
 * (AgeRangePlugin.swift) whether the player's region requires age assurance and, only if it does, for the player's age
 * range. iOS shows its own sheet for that, or in some regions answers without one. Nowhere else does anything happen.
 *
 * What the game does with the answer. Nothing more than hold it in memory until the app closes (`ageAnswer`): every
 * part of the game suits every age band, and the game has no accounts, chat, purchases, ads or links out to keep
 * from anyone. The answer is never stored and never sent. Play goes on the same whatever it is, also when iOS gives
 * none (an iPhone before iOS 26.2, a declined sheet, an error).
 */

/** What iOS answered, as the game keeps it. */
export type AgeAnswer =
  | { status: 'off' }
  | { status: 'pending' }
  | { status: 'unavailable'; reason: string }
  | { status: 'not-required' }
  | { status: 'declined'; features: string[] }
  | { status: 'shared'; lowerBound: number | null; upperBound: number | null; features: string[] };

export interface AgeRangePlugin {
  check(): Promise<unknown>;
}

const isAge = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 150;
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);

/** Pure. The native side's answer as an AgeAnswer; anything malformed counts as no answer. */
export function readAnswer(raw: unknown): AgeAnswer {
  const r = (raw ?? {}) as Record<string, unknown>;
  switch (r.status) {
    case 'not-required':
      return { status: 'not-required' };
    case 'declined':
      return { status: 'declined', features: strings(r.features) };
    case 'shared': {
      const low = r.lowerBound === undefined || r.lowerBound === null ? null : r.lowerBound;
      const high = r.upperBound === undefined || r.upperBound === null ? null : r.upperBound;
      if ((low !== null && !isAge(low)) || (high !== null && !isAge(high))) return { status: 'unavailable', reason: 'bad-answer' };
      return { status: 'shared', lowerBound: low, upperBound: high, features: strings(r.features) };
    }
    case 'unavailable':
      return { status: 'unavailable', reason: typeof r.reason === 'string' ? r.reason : 'unknown' };
    default:
      return { status: 'unavailable', reason: 'bad-answer' };
  }
}

/**
 * Asks the native side once, if `on`. Off, it returns `off` and touches nothing: `findPlugin` is not even called.
 * With no plugin (the website, an app built without it) or a failed call, it answers `unavailable`.
 */
export async function runAgeCheck(on: boolean, findPlugin: () => Promise<AgeRangePlugin | null>): Promise<AgeAnswer> {
  if (!on) return { status: 'off' };
  let plugin: AgeRangePlugin | null;
  try {
    plugin = await findPlugin();
  } catch {
    plugin = null;
  }
  if (!plugin) return { status: 'unavailable', reason: 'no-plugin' };
  try {
    return readAnswer(await plugin.check());
  } catch {
    return { status: 'unavailable', reason: 'error' };
  }
}

/**
 * The app's AgeRange plugin, or null where there is none. Wrapped in a plain object: Capacitor's plugin object answers
 * every name, `then` too, so a promise that resolved to it would call `AgeRange.then()` (see rating.ts).
 */
async function agePlugin(): Promise<AgeRangePlugin | null> {
  const { Capacitor, registerPlugin } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AgeRange')) return null;
  const native = registerPlugin<AgeRangePlugin>('AgeRange');
  return { check: () => native.check() };
}

let answer: AgeAnswer = AGE_CHECK_ON ? { status: 'pending' } : { status: 'off' };

/** What iOS answered at this launch, in memory only. `off` in every build with the switch off. */
export const ageAnswer = (): AgeAnswer => answer;

/** Resolves once the first screen is in place and the game is in front. */
function afterFirstScreen(): Promise<void> {
  return new Promise((done) => {
    const look = () => {
      if (!document.querySelector('#root > *') || document.visibilityState !== 'visible') {
        setTimeout(look, 200);
        return;
      }
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 1000)));
    };
    look();
  });
}

let started: Promise<AgeAnswer> | null = null;

/** What main.tsx calls, once, in a build with the switch on. Never throws, never blocks the game. */
export function startAgeCheck(): Promise<AgeAnswer> {
  started ??= (AGE_CHECK_ON ? afterFirstScreen() : Promise.resolve())
    .then(() => runAgeCheck(AGE_CHECK_ON, agePlugin))
    .then((a) => (answer = a));
  return started;
}
