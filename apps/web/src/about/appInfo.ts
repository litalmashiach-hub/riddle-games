/**
 * THE GAME'S NAME, CONTACT AND PUBLISHER, as the game itself shows them: the one place to change them.
 * The About screen, the privacy policy inside it and the contact line all read from here.
 * (The name under the home-screen icon and the bundle identifier live in apps/mobile/ios/AppIdentity.xcconfig.)
 *
 * Three values are the owner's and not chosen yet. Each is `null` until then, and the screen leaves its
 * line out. A store build must not ship that way: `RELEASE=1 pnpm test` and any `RELEASE=1` build fail
 * while one of them is still null (see appInfo.test.ts, releaseChecks.ts and docs/about-screen.md).
 */

/**
 * The game's name in the app: the level map's heading, the About screen, the privacy policy, the page title
 * and the spoken loading label of the app build. The website build never shows it: see WEBSITE_NAME, and
 * src/about/shown.ts for which build shows what.
 *
 * Riddle Isles is the team's pick; the owner confirms it or names another. To change it, change this line and
 * APP_DISPLAY_NAME in apps/mobile/ios/AppIdentity.xcconfig to the same text: a RELEASE=1 build refuses while
 * the two differ. About 12 characters fit under the home-screen icon.
 */
export const APP_NAME = 'Riddle Isles';

/** The name the public website carries today, as on the level map and the browser tab. The website build shows this one. */
export const WEBSITE_NAME = 'Riddle Games';

/** The version players see. Keep in step with APP_VERSION in apps/mobile/ios/AppIdentity.xcconfig. */
export const APP_VERSION = '1.0';

// ─────────────────────────────────────────────────────────────────────────────
//  THE OWNER'S VALUES: still blank. Fill each from the owner's answer, as a quoted string in place of `null`.
//  (The fourth, the bundle identifier's prefix, is APP_BUNDLE_ID in apps/mobile/ios/AppIdentity.xcconfig.)
//  Never fill one with a made-up address or name: a RELEASE=1 build refuses `null` and example addresses.
// ─────────────────────────────────────────────────────────────────────────────

/** OWNER: the address players write to, e.g. 'hello@example.com'. Shown in the app, so it is public. */
export const CONTACT_EMAIL: string | null = null;

/** OWNER: the publisher's name exactly as the App Store shows it (an individual enrolment shows the legal name). */
export const PUBLISHER_NAME: string | null = null;

/** TODO(team, at release): the day the privacy policy takes effect, written out, e.g. '1 December 2026'. */
export const POLICY_EFFECTIVE_DATE: string | null = null;

// ── end of the owner's values ────────────────────────────────────────────────

/**
 * THE ONE SWITCH for the App Store rating request in the iPhone and iPad app (src/rating.ts, docs/ios-app.md,
 * "Asking for a rating"). On: after a few riddles solved, never on the first day, the app asks iOS to show Apple's
 * own rating card over a win card, and keeps two dates for it beside the stars; the privacy policy says so. Off:
 * the app never asks, keeps neither date, and the policy leaves both out. The website never asks either way.
 *
 * Turn it off if the game goes into the App Store's Kids Category: Apple's guideline 1.3 keeps "links out of the
 * app, purchasing opportunities, or other distractions" in a Kids app behind a parental gate, and Apple has said
 * nothing on whether its own rating card counts as one. Off is the safe side there.
 */
export const ASK_FOR_RATING = true;

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i;
/** Addresses that are examples, not anyone's mailbox. */
const EXAMPLE_ADDRESS = /@(example\.(com|org|net)|.*\.(example|invalid|test)|localhost)$|^(todo|placeholder|changeme|you|name|email)@/i;

export interface AppInfo {
  name: string;
  version: string;
  contactEmail: string | null;
  publisherName: string | null;
  policyEffectiveDate: string | null;
  /** ASK_FOR_RATING. Left out, it counts as off. */
  asksForRating?: boolean;
}

export const APP_INFO: AppInfo = {
  name: APP_NAME,
  version: APP_VERSION,
  contactEmail: CONTACT_EMAIL,
  publisherName: PUBLISHER_NAME,
  policyEffectiveDate: POLICY_EFFECTIVE_DATE,
  asksForRating: ASK_FOR_RATING,
};

/**
 * Whether a RELEASE value from the environment asks for the release check. Unset, empty, `0` and `false`
 * leave it off; anything else (`1`, `true`, ...) turns it on.
 */
export function releaseAsked(value: string | undefined | null): boolean {
  const v = (value ?? '').trim().toLowerCase();
  return v !== '' && v !== '0' && v !== 'false';
}

/**
 * Words that only the Privacy and Contact pages and the working name carry. The website build must hold none
 * of them in its built files, and the app build must hold all of them: the build checks both (releaseChecks.ts),
 * and so does e2e/tests/about.spec.ts on the files as served. Keep each a plain run of text from the page.
 */
export const APP_ONLY_WORDS = {
  policy: 'Because we collect nothing, we have nothing to share, sell or pass on',
  contact: 'The contact address will be here before the game is released',
  name: APP_NAME,
} as const;

/**
 * What still stops a store release, in plain words; empty when nothing does.
 * Pure, so that the unit test and the build check share one answer.
 */
export function releaseBlockers(info: AppInfo = APP_INFO): string[] {
  const out: string[] = [];
  const where = 'apps/web/src/about/appInfo.ts';
  const email = info.contactEmail?.trim() ?? '';
  if (!email) out.push(`The contact email is still a placeholder: set CONTACT_EMAIL in ${where}.`);
  else if (!EMAIL.test(email) || EXAMPLE_ADDRESS.test(email)) out.push(`CONTACT_EMAIL ("${email}") is not a real address: set it in ${where}.`);
  if (!info.publisherName?.trim()) out.push(`The publisher's name is still a placeholder: set PUBLISHER_NAME in ${where}.`);
  if (!info.policyEffectiveDate?.trim()) out.push(`The privacy policy has no effective date: set POLICY_EFFECTIVE_DATE in ${where}.`);
  if (!info.name.trim()) out.push(`The game has no name: set APP_NAME in ${where}.`);
  if (!/^\d+\.\d+(\.\d+)?$/.test(info.version)) out.push(`APP_VERSION ("${info.version}") is not a version number: set it in ${where}.`);
  return out;
}
