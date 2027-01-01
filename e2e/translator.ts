import type { Page } from '@playwright/test';

/**
 * Stands in for the browser's own translation of the page (Google Translate in Chrome, Safari's Translate), which a
 * test browser doesn't have. Both take each piece of text out of the page and put their own in its place, also in what
 * the game draws later, so the text node that React made and still writes to is no longer in the page:
 * - `chrome`: the translation stands inside two <font> elements;
 * - `safari`: it is a bare text node, put in after the old one is thrown away (WebKit's TextManipulationController).
 *
 * The "translation" is the same words with a `~` after them (`Row across ➜~`), so a test can still read them. It is an
 * imitation: the real ones change the words' length and order, and take longer. Before `goto`.
 */
export type Translator = 'chrome' | 'safari';

export async function translatePage(page: Page, way: Translator) {
  await page.addInitScript((as) => {
    /** The text nodes that the translator put in, with the words it gave them. */
    const own = new Map<Text, string>();
    const translate = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const found: Text[] = root instanceof Text ? [root] : [];
      while (walker.nextNode()) found.push(walker.currentNode as Text);
      for (const text of found) {
        const parent = text.parentElement;
        if (!parent || own.get(text) === text.data || !/\p{L}|\d/u.test(text.data) || parent.closest('script, style, [translate="no"]')) continue;
        const put = document.createTextNode(text.data.replace(/\s*$/, '~$&'));
        own.set(put, put.data);
        if (as === 'chrome') {
          const outer = document.createElement('font');
          outer.appendChild(document.createElement('font')).appendChild(put);
          text.replaceWith(outer);
        } else text.replaceWith(put);
      }
    };
    // Not at once, as the real ones: the game draws, and a moment later the words are the translator's.
    let waiting: Node[] = [];
    const later = (nodes: Node[]) => {
      if (waiting.length === 0) setTimeout(() => waiting.splice(0).forEach((n) => n.isConnected && translate(n)), 100);
      waiting.push(...nodes);
    };
    addEventListener('load', () => {
      if (as === 'chrome') document.documentElement.classList.add('translated-ltr');
      later([document.body]);
      new MutationObserver((seen) => {
        const nodes = seen.flatMap((m) => (m.type === 'characterData' ? [m.target] : [...m.addedNodes]));
        if (nodes.length) later(nodes);
      }).observe(document.body, { childList: true, characterData: true, subtree: true });
    });
  }, way);
}

/** The words of a translated element, without the translator's marks. */
export const untranslated = (words: string) => words.replace(/~/g, '').replace(/\s+/g, ' ').trim();
