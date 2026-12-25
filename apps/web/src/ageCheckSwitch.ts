import { readIdentity } from './about/identity';

/**
 * THE OPTIONAL AGE CHECK'S SWITCH, as the game's page sees it. The switch itself is AGE_CHECK in
 * apps/mobile/ios/AgeCheck.xcconfig, which Xcode reads for the native side; the page's build reads the same file
 * (vite.config.ts), so the two cannot disagree. It is OFF. See docs/ios-app.md, "The optional age check".
 *
 * Kept apart from ageCheck.ts so that a build with the switch off holds none of the age check's code: main.tsx
 * loads ageCheck.ts only behind AGE_CHECK_ON, which the build fixes to `false`, so the bundler leaves it out.
 */

/** True only for `AGE_CHECK = YES`, exactly as Xcode reads a YES. Anything else, or no line, is off. Pure. */
export function ageCheckSwitch(xcconfig: string): boolean {
  return readIdentity(xcconfig).AGE_CHECK === 'YES';
}

/** Whether a build of `mode` carries the age check: only the app build (`--mode app`), and only with the switch on. Pure. */
export function ageCheckInBuild(mode: string, xcconfig: string): boolean {
  return mode === 'app' && ageCheckSwitch(xcconfig);
}

/** Set by vite.config.ts from ageCheckInBuild. Undefined where no build set it (unit tests), which counts as off. */
declare const __AGE_CHECK__: boolean | undefined;

/**
 * True when this build asks iOS for the player's age range: the app build, with the switch on. False on the website,
 * which ageCheckInBuild never lets have it. (This file is also read by vite.config.ts, outside any build, so it reads
 * no build-only value but this one.)
 */
export const AGE_CHECK_ON: boolean = typeof __AGE_CHECK__ === 'boolean' && __AGE_CHECK__;
