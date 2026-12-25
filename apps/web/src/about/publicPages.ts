import { APP_INFO, type AppInfo } from './appInfo';
import { contactWords } from './contact';
import { privacyPolicy } from './privacyPolicy';
import { QUICK_ANSWERS } from './quickAnswers';

/**
 * THE WEBSITE'S PUBLIC PRIVACY AND SUPPORT PAGES, the addresses the App Store listing gives:
 * privacy/ (Privacy Policy URL) and support/ (Support URL), below the website's own address.
 *
 * They are the app's Privacy and Contact pages, word for word: the text comes from privacyPolicy.ts and
 * contact.ts, which read the name, the contact email, the publisher and the policy's date from appInfo.ts. So
 * the app and the website can never say different things. Below the contact, the support page alone also answers
 * what players ask most (quickAnswers.ts). The website build writes them as two plain HTML
 * files, with no script and nothing fetched from elsewhere (vite.config.ts); the game itself still shows neither
 * (src/about/shown.ts). While a value is still a placeholder the pages say so, as the app does, and the build
 * that publishes the website (PUBLISH=1, in .github/workflows/pages.yml) refuses: see releaseChecks.ts.
 *
 * Pure, so the build and the tests share one answer.
 */

/** Where each page is written in the website build, and served below the website's address. */
export const PUBLIC_PAGES = { privacy: 'privacy/index.html', support: 'support/index.html' } as const;
export type PublicPage = keyof typeof PUBLIC_PAGES;

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The page's words as a reader sees them: tags dropped, the few characters escaped above written back. */
export function pageText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The game's colours: the night sky of the map, light text, amber headings. Readable at any text size, no fonts
 * fetched. The space at the sides grows with the text only up to a share of the screen, so that the largest text
 * keeps its room.
 */
const STYLE = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { margin: 0; background: #0f2236; color: #e6f1fb; font: 1.0625rem/1.6 ui-rounded, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
main { max-width: 42rem; margin: 0 auto; padding: max(1.5rem, env(safe-area-inset-top)) max(min(1.25rem, 6vw), env(safe-area-inset-right)) 1rem max(min(1.25rem, 6vw), env(safe-area-inset-left)); }
.name { margin: 0; color: #fcd34d; font-weight: 700; letter-spacing: 0.02em; }
h1 { margin: 0.25rem 0 0; font-size: 1.75rem; line-height: 1.25; }
h2 { margin: 1.75rem 0 0.25rem; font-size: 1.2rem; color: #fde68a; }
h3 { margin: 1.25rem 0 0.25rem; font-size: 1.0625rem; }
p, ul { margin: 0.5rem 0; }
ul { padding-left: 1.25rem; }
li { margin: 0.25rem 0; }
li::marker { color: #fcd34d; }
.date { color: #b9cde0; font-size: 0.95rem; }
.short { padding: 0.6rem 1rem; border-radius: 1rem; background: rgba(253, 230, 138, 0.14); color: #fef3c7; font-weight: 700; }
.contact { margin: 1.25rem 0; padding: 1.25rem min(1rem, 5vw); border-radius: 1rem; background: rgba(255, 255, 255, 0.07); text-align: center; }
.button { display: inline-block; padding: 0.7rem min(1.4rem, 6.5vw); border-radius: 1rem; background: linear-gradient(#fde68a, #fbbf24); color: #451a03; font-weight: 700; text-decoration: none; }
.email { margin-top: 0.75rem; font-size: 1.15rem; font-weight: 700; overflow-wrap: anywhere; }
.small { color: #b9cde0; font-size: 0.95rem; }
a { color: #fcd34d; }
footer { max-width: 42rem; margin: 0 auto; padding: 1rem max(min(1.25rem, 6vw), env(safe-area-inset-right)) max(2rem, env(safe-area-inset-bottom)) max(min(1.25rem, 6vw), env(safe-area-inset-left)); border-top: 1px solid rgba(255, 255, 255, 0.12); }
`.trim();

function document(title: string, description: string, body: string, footer: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#0f2236" />
    <meta name="description" content="${escapeHtml(description)}" />
    <title>${escapeHtml(title)}</title>
    <link rel="icon" href="../favicon.svg" />
    <style>
${STYLE}
    </style>
  </head>
  <body>
    <main>
${body}
    </main>
    <footer>
      <p>${footer}</p>
    </footer>
  </body>
</html>
`;
}

/** Text with the contact address, where it appears, made into an email link. */
function withEmailLink(text: string, info: AppInfo): string {
  const html = escapeHtml(text);
  const email = info.contactEmail?.trim();
  if (!email) return html;
  const shown = escapeHtml(email);
  return html.split(shown).join(`<a href="mailto:${escapeHtml(encodeURI(email))}">${shown}</a>`);
}

/** The privacy policy page (privacy/), the app's Privacy page word for word. */
export function privacyPageHtml(info: AppInfo = APP_INFO): string {
  const p = privacyPolicy(info);
  const sections = p.sections
    .map((s) => {
      const blocks = s.blocks
        .map((b) => (typeof b === 'string' ? `<p>${withEmailLink(b, info)}</p>` : `<ul>\n${b.points.map((point) => `<li>${withEmailLink(point, info)}</li>`).join('\n')}\n</ul>`))
        .join('\n');
      return `<section>\n<h2>${escapeHtml(s.heading)}</h2>\n${blocks}\n</section>`;
    })
    .join('\n');
  const body = [
    `<h1>${escapeHtml(p.title)}</h1>`,
    p.effective ? `<p class="date">${escapeHtml(p.effective)}</p>` : '',
    `<p>${escapeHtml(p.intro)}</p>`,
    `<p class="short">${escapeHtml(p.short)}</p>`,
    sections,
  ]
    .filter(Boolean)
    .join('\n');
  return document(p.title, `The privacy policy of ${info.name}: ${p.short.replace(/^The short version: /, '')}`, body, `<a href="../support/">Contact and support</a>`);
}

/**
 * The support page (support/): the app's Contact page word for word, one email link and the address written out,
 * and then the quick answers. The contact stays first: Apple asks for an easy way to reach us here.
 */
export function supportPageHtml(info: AppInfo = APP_INFO): string {
  const c = contactWords(info);
  const line =
    c.email && c.mailto
      ? `<a class="button" href="${escapeHtml(c.mailto)}">${escapeHtml(c.button)}</a>\n<p class="email">${escapeHtml(c.email)}</p>`
      : `<p>${escapeHtml(c.pending)}</p>`;
  const answers = QUICK_ANSWERS.map((a) => `<h3>${escapeHtml(a.question)}</h3>\n<p>${escapeHtml(a.answer)}</p>`).join('\n');
  const body = [
    `<p class="name">${escapeHtml(info.name)}</p>`,
    `<h1>${escapeHtml(c.title)}</h1>`,
    `<p>${escapeHtml(c.invite)}</p>`,
    `<div class="contact">\n${line}\n</div>`,
    `<p class="small">${escapeHtml(c.madeBy)}</p>`,
    `<section>\n<h2>Quick answers</h2>\n${answers}\n</section>`,
  ].join('\n');
  return document(`${info.name}: Contact and support`, `How to reach the makers of ${info.name}.`, body, `<a href="../privacy/">Privacy policy</a>`);
}

/** Both pages, by where the build writes them. */
export function publicPages(info: AppInfo = APP_INFO): Record<PublicPage, string> {
  return { privacy: privacyPageHtml(info), support: supportPageHtml(info) };
}
