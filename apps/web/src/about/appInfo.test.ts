import { describe, expect, it } from 'vitest';
import { APP_INFO, ASK_FOR_RATING, isPolicyDate, releaseAsked, releaseBlockers, type AppInfo } from './appInfo';
import { policyPhrases, privacyPolicy } from './privacyPolicy';
import { STORED_KEYS } from '@riddle/engine';

const READY: AppInfo = { name: 'Riddlebrook', version: '1.0', contactEmail: 'hello@riddlebrook.app', publisherName: 'A. Publisher', policyEffectiveDate: '1 December 2026' };

/** Set by whoever makes a store build: `RELEASE=1 pnpm test`. */
const RELEASE = releaseAsked((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.RELEASE);

describe('release placeholders', () => {
  it('names each placeholder that stops a release', () => {
    expect(releaseBlockers(READY)).toEqual([]);
    expect(releaseBlockers({ ...READY, contactEmail: null })[0]).toMatch(/contact email is still a placeholder/);
    expect(releaseBlockers({ ...READY, contactEmail: '  ' })).toHaveLength(1);
    expect(releaseBlockers({ ...READY, contactEmail: 'you@example.com' })[0]).toMatch(/not a real address/);
    expect(releaseBlockers({ ...READY, contactEmail: 'not an address' })[0]).toMatch(/not a real address/);
    expect(releaseBlockers({ ...READY, publisherName: null })[0]).toMatch(/publisher's name/);
    expect(releaseBlockers({ ...READY, policyEffectiveDate: null })[0]).toMatch(/effective date/);
    expect(releaseBlockers({ ...READY, version: 'one' })[0]).toMatch(/not a version number/);
    expect(releaseBlockers({ ...READY, contactEmail: null, publisherName: null, policyEffectiveDate: null })).toHaveLength(3);
  });

  it('refuses a value that only stands in for one: placeholder words, example addresses, a blank in brackets', () => {
    for (const email of ['todo@riddlebrook.app', 'TBD@riddlebrook.app', 'tba@riddlebrook.app', 'example@riddlebrook.app', 'xxx@riddlebrook.app', 'placeholder@riddlebrook.app', 'hello@example.com', 'hello@example.org', 'hello@game.example', '[[CONTACT EMAIL]]', 'TODO', 'TBD']) {
      expect(releaseBlockers({ ...READY, contactEmail: email }), email).toEqual([expect.stringMatching(/contact email|not a real address/)]);
    }
    for (const publisher of ['TODO', 'todo', 'TBD', 'TBA', 'tbc', 'Placeholder', 'Example Studio', 'XXX', 'Your Name', '[[PUBLISHER NAME]]', '<publisher>', '{publisher}', '??', 'TODO: ask the owner', ' ', '']) {
      expect(releaseBlockers({ ...READY, publisherName: publisher }), JSON.stringify(publisher)).toEqual([expect.stringMatching(/PUBLISHER_NAME|publisher's name/)]);
    }
    for (const date of ['TBD', 'TBA', 'TODO', 'placeholder', 'soon', '31 February 2027', '30 February 2028', '29 February 2027', '0 March 2027', '32 January 2027', '1 Smarch 2027', '2026-12-01', '12/01/2026', '1 December 26', '1 December 1999', '[[DATE]]', ' ', '']) {
      expect(releaseBlockers({ ...READY, policyEffectiveDate: date }), JSON.stringify(date)).toEqual([expect.stringMatching(/POLICY_EFFECTIVE_DATE|effective date/)]);
    }
  });

  it('takes real names and real days as they are', () => {
    for (const publisher of ['A. Publisher', 'Ada Lovelace', 'Ada-Marie Lovelace', 'Riddle Works Ltd', 'Ödön & Co.', 'Tod Oakes', 'Tbilisi Games', 'Examples Apart Ltd']) {
      expect(releaseBlockers({ ...READY, publisherName: publisher }), publisher).toEqual([]);
    }
    for (const date of ['1 December 2026', '29 February 2028', '31 January 2027', '1 january 2027', 'December 1, 2026', 'February 29, 2028', '  15 March 2027  ']) {
      expect(isPolicyDate(date), date).toBe(true);
      expect(releaseBlockers({ ...READY, policyEffectiveDate: date }), date).toEqual([]);
    }
  });

  it('is asked for by RELEASE=1, and not by 0, false or nothing', () => {
    for (const off of [undefined, null, '', '  ', '0', 'false', 'FALSE', ' false ']) expect(releaseAsked(off), JSON.stringify(off)).toBe(false);
    for (const on of ['1', 'true', 'yes', 'store']) expect(releaseAsked(on), on).toBe(true);
  });

  /**
   * The loud one. With RELEASE=1 it fails while a placeholder is left, and says which.
   * Without RELEASE it passes, and prints the same list as a warning, so everyday checks stay green.
   */
  it('RELEASE CHECK: the contact, publisher and policy date are filled in', () => {
    const blockers = releaseBlockers(APP_INFO);
    if (blockers.length === 0) return;
    const list = blockers.map((b) => `  - ${b}`).join('\n');
    if (RELEASE) {
      expect.fail(`\n\nNOT READY FOR RELEASE. The game still has placeholders:\n${list}\n`);
    }
    console.warn(`\n⚠️  NOT READY FOR RELEASE (this test fails under RELEASE=1):\n${list}\n`);
  });
});

describe('the privacy policy text', () => {
  it('uses the name, publisher, date and contact from the one place', () => {
    const p = privacyPolicy(READY);
    const all = JSON.stringify(p);
    expect(p.title).toBe('Riddlebrook Privacy Policy');
    expect(p.effective).toBe('Effective 1 December 2026');
    expect(p.intro).toContain('by A. Publisher');
    expect(all).toContain('Questions about this policy: hello@riddlebrook.app');
    expect(privacyPolicy({ ...READY, name: 'Other' }).short).toContain('Other collects nothing');
  });

  it('shows no bracketed blank and no "null" while the placeholders are open', () => {
    const p = privacyPolicy({ ...READY, contactEmail: null, publisherName: null, policyEffectiveDate: null });
    expect(p.effective).toBeNull();
    const shown = [p.title, p.intro, p.short, ...p.sections.flatMap((s) => [s.heading, ...s.blocks.flatMap((b) => (typeof b === 'string' ? [b] : b.points))])];
    for (const text of shown) expect(text).not.toMatch(/\[[A-Z' ]+\]|null|undefined/);
    expect(p.intro).toBe('Riddlebrook is a puzzle game. This policy covers the Riddlebrook app for iPhone and iPad.');
  });

  it('has every part that Apple asks a policy to answer', () => {
    const headings = privacyPolicy(READY).sections.map((s) => s.heading);
    expect(headings).toEqual(['What we collect', 'What is saved on your device', 'Sharing', 'Keeping and deleting', 'If you write to us', 'Children', 'Apple', 'Changes', 'Contact']);
  });

  it('says of the game what the launch policy says, in the five places where the two once differed', () => {
    const all = privacyPolicy(READY).sections.flatMap((s) => s.blocks.flatMap((b) => (typeof b === 'string' ? [b] : b.points))).join('\n');
    for (const sentence of [
      'The game never connects to the internet.',
      'The game never sends this information anywhere. We cannot see it, and nobody receives it from us.',
      "To erase your stars, use Reset progress on the Settings page of the game's About & settings screen; your sound, music and graphics choices stay. To erase everything the game has saved, delete the app.",
      "The game's Contact page opens your own email app. If you send us an email, we receive your email address and whatever you write, and we use them only to answer you.",
      "If you back up your device, the backup may include what the game has saved on your device, as it does for your other apps. All of that is governed by Apple's own privacy policy, not this one.",
    ]) {
      expect(all).toContain(sentence);
    }
    expect(all).not.toMatch(/while you play|never leaves your device|Settings page of this screen/);
  });

  it('lists one saved thing for each entry the game keeps on the device, the unfinished riddle among them', () => {
    const saved = privacyPolicy(READY).sections.find((s) => s.heading === 'What is saved on your device')!;
    expect(saved.blocks[0]).toBe('To remember your progress, the game saves three small things on your own device:');
    const list = saved.blocks.find((b): b is { points: string[] } => typeof b !== 'string')!;
    expect(list.points).toHaveLength(STORED_KEYS.length);
    expect(list.points).toEqual([
      'the stars you have earned on each riddle, and whether you have seen the short pointer on the first riddle;',
      'your choices for graphics quality, sound and music;',
      'the moves you have made, and the number of hints you have asked for, in a riddle you left unfinished, so that you can go on from there; the game erases them when you solve or lose the riddle or restart it, and usually when you leave it for another screen.',
    ]);
  });

  it('names the two dates of the App Store rating request when the app asks for one, and leaves them out when it does not', () => {
    const points = (info: AppInfo) => privacyPolicy(info).sections.find((s) => s.heading === 'What is saved on your device')!.blocks.find((b): b is { points: string[] } => typeof b !== 'string')!.points;
    const apple = (info: AppInfo) => privacyPolicy(info).sections.find((s) => s.heading === 'Apple')!.blocks;
    const asks = { ...READY, asksForRating: true };
    expect(points(asks)).toHaveLength(STORED_KEYS.length);
    expect(points(asks)[0]).toBe('the stars you have earned on each riddle, whether you have seen the short pointer on the first riddle, and two dates: the day you first solved a riddle, and the last day the game asked for an App Store rating, with how many riddles you had solved by then;');
    expect(points(asks).slice(1)).toEqual(points(READY).slice(1));
    expect(apple(asks)).toHaveLength(2);
    expect(apple(asks)[1]).toMatch(/^After you have solved a few riddles, the game may ask your device to show Apple's own request for an App Store rating\..*the game itself sends nothing\.$/);
    expect(apple(READY)).toHaveLength(1);
    expect(JSON.stringify(privacyPolicy(READY))).not.toMatch(/rating/i);
    // The policy that the app shows follows the switch.
    expect(APP_INFO.asksForRating).toBe(ASK_FOR_RATING);
  });

  it('gives the search of the built files words from every sentence, the name and the blanks cut out', () => {
    const phrases = policyPhrases(READY);
    const blocks = privacyPolicy(READY).sections.flatMap((s) => s.blocks.flatMap((b) => (typeof b === 'string' ? [b] : b.points)));
    for (const block of blocks) {
      if (block.startsWith('Questions about this policy')) continue; // too short once the address is cut out; the heading test covers it
      expect(phrases.some((phrase) => block.includes(phrase)), block).toBe(true);
    }
    for (const phrase of phrases) {
      expect(phrase.length).toBeGreaterThanOrEqual(24);
      expect(phrase).not.toMatch(/Riddlebrook|A\. Publisher|hello@|['"`]/);
    }
    expect(phrases).toContain('The game never connects to the internet.');
    expect(phrases).toContain('your sound, music and graphics choices stay.');
  });

  it("gives that search the same words whatever the publisher's name holds: a full stop, an apostrophe, the game's name", () => {
    // The app build looks for each of them in its files and stops when one is missing. The name itself is written
    // there apart from the sentence around it, so no piece of it may be left in the words to look for.
    for (const publisher of ['Ada M. Lovelace', "Ada O'Lovelace", 'Riddlebrook Entertainment International Company', 'Lovelace & Sons, Inc.']) {
      expect(policyPhrases({ ...READY, publisherName: publisher }), publisher).toEqual(policyPhrases(READY));
    }
  });
});
