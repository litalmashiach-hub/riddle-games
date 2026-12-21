import { APP_INFO, type AppInfo } from './appInfo';

export interface ContactWords {
  title: string;
  /** What to write about, and what helps. */
  invite: string;
  /** The address players write to, or null while it is still a placeholder. */
  email: string | null;
  /** The email link, with the game's name and version as its subject; null while there is no address. */
  mailto: string | null;
  /** The button on the email link. */
  button: string;
  /** Said in place of the address while it is still a placeholder. */
  pending: string;
  /** Who makes the game, and its version. */
  madeBy: string;
}

/**
 * THE CONTACT PAGE'S WORDS, from appInfo.ts: the app's Contact page (AboutStorePages.tsx) and the public support
 * page (publicPages.ts, at support/ on the website) both draw these, so the two can never say different things.
 * Pure, so the build and the tests share one answer.
 */
export function contactWords(info: AppInfo = APP_INFO): ContactWords {
  const { name, version, publisherName } = info;
  const email = info.contactEmail?.trim() || null;
  return {
    title: 'Contact',
    invite: 'A question, a riddle that misbehaves, or an idea for the game? Write to us. It helps to say which iPhone or iPad you use and which riddle you were on.',
    email,
    mailto: email ? `mailto:${email}?subject=${encodeURIComponent(`${name} ${version}`)}` : null,
    button: 'Write an email',
    pending: 'The contact address will be here before the game is released.',
    madeBy: `${name}${publisherName ? ` is made by ${publisherName}.` : '.'} Version ${version}.`,
  };
}
