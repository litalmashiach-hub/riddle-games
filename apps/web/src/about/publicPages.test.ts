import { describe, expect, it } from 'vitest';
import { APP_INFO, type AppInfo } from './appInfo';
import { contactWords } from './contact';
import { policyPhrases } from './privacyPolicy';
import { PUBLIC_PAGES, pageText, privacyPageHtml, publicPages, supportPageHtml } from './publicPages';
import { QUICK_ANSWERS } from './quickAnswers';

const READY: AppInfo = { name: 'Riddlebrook', version: '1.0', contactEmail: 'hello@riddlebrook.app', publisherName: 'A. Publisher', policyEffectiveDate: '1 December 2026', asksForRating: true };

describe("the website's public privacy and support pages", () => {
  it('live at privacy/ and support/', () => {
    expect(PUBLIC_PAGES).toEqual({ privacy: 'privacy/index.html', support: 'support/index.html' });
    expect(Object.keys(publicPages())).toEqual(['privacy', 'support']);
  });

  for (const [what, info] of [['as the code stands', APP_INFO], ['with every value filled in', READY]] as const) {
    it(`the privacy page holds every sentence of the app's policy, ${what}`, () => {
      const text = pageText(privacyPageHtml(info));
      const phrases = policyPhrases(info);
      expect(phrases.length).toBeGreaterThan(20);
      expect(phrases.filter((phrase) => !text.includes(phrase))).toEqual([]);
      expect(text).toContain(`${info.name} Privacy Policy`);
    });

    it(`the support page says what the app's Contact page says, ${what}`, () => {
      const c = contactWords(info);
      const text = pageText(supportPageHtml(info));
      for (const words of [c.title, c.invite, c.madeBy]) expect(text).toContain(words);
      if (info.contactEmail) {
        expect(text).toContain(info.contactEmail);
        expect(text).not.toContain(c.pending);
      } else {
        expect(text).toContain(c.pending);
        expect(supportPageHtml(info)).not.toContain('mailto:');
      }
    });

    it(`the support page answers each quick question below the contact, and the privacy page none, ${what}`, () => {
      const html = supportPageHtml(info);
      const text = pageText(html);
      const c = contactWords(info);
      // The contact comes first: the address (or the words in its place), and who makes the game.
      const start = text.indexOf('Quick answers');
      expect(start).toBeGreaterThan(text.indexOf(info.contactEmail ?? c.pending));
      expect(start).toBeGreaterThan(text.indexOf(c.madeBy));
      expect(text.slice(start)).toContain(QUICK_ANSWERS.map((a) => `${a.question} ${a.answer}`).join(' '));
      expect(html.match(/<h3>/g)).toHaveLength(QUICK_ANSWERS.length);
      for (const { question, answer } of QUICK_ANSWERS) {
        expect(pageText(privacyPageHtml(info))).not.toContain(question);
        expect(pageText(privacyPageHtml(info))).not.toContain(answer);
      }
    });

    it(`both pages hold no script and fetch nothing from elsewhere, ${what}`, () => {
      for (const html of Object.values(publicPages(info))) {
        expect(html).not.toMatch(/<script|<iframe|\bsrc=|https?:\/\//i);
        expect(html).toMatch(/^<!doctype html>\n<html lang="en">/);
        expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />');
      }
    });
  }

  it('gives an easy way to write: one email link with the name and version as its subject, and the address written out', () => {
    const html = supportPageHtml(READY);
    expect(html).toContain('<a class="button" href="mailto:hello@riddlebrook.app?subject=Riddlebrook%201.0">Write an email</a>');
    expect(html).toContain('<p class="email">hello@riddlebrook.app</p>');
    expect(pageText(html)).toContain('Riddlebrook is made by A. Publisher. Version 1.0.');
    // The policy's own Contact line links to the same address.
    expect(privacyPageHtml(READY)).toContain('Questions about this policy: <a href="mailto:hello@riddlebrook.app">hello@riddlebrook.app</a>');
  });

  it('the two pages lead to each other', () => {
    expect(privacyPageHtml(READY)).toContain('<a href="../support/">Contact and support</a>');
    expect(supportPageHtml(READY)).toContain('<a href="../privacy/">Privacy policy</a>');
  });

  it('writes any name or address safely into the page', () => {
    const odd: AppInfo = { ...READY, name: 'Riddles <&> "Co"', publisherName: 'Q & A <Ltd>' };
    const html = supportPageHtml(odd);
    expect(html).not.toContain('<&>');
    expect(html).toContain('Riddles &lt;&amp;&gt; &quot;Co&quot;');
    expect(pageText(html)).toContain('Riddles <&> "Co" is made by Q & A <Ltd>. Version 1.0.');
    expect(pageText(privacyPageHtml(odd))).toContain('Riddles <&> "Co" Privacy Policy');
  });

  it('follows the name: a renamed app renames both pages', () => {
    for (const name of ['Riddle Isles', 'Riddlebrook']) {
      const info = { ...READY, name };
      expect(pageText(privacyPageHtml(info))).toContain(`This policy covers the ${name} app for iPhone and iPad.`);
      expect(privacyPageHtml(info)).toContain(`<title>${name} Privacy Policy</title>`);
      expect(supportPageHtml(info)).toContain(`<title>${name}: Contact and support</title>`);
      expect(supportPageHtml(info)).toContain(`subject=${encodeURIComponent(`${name} 1.0`)}`);
    }
  });
});
