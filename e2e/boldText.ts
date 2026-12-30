import type { Page } from '@playwright/test';

/**
 * Bold Text (docs/bold-text.md): plays the iPhone's Bold Text setting as the app passes it to the page. The app's
 * GameViewController.swift has WebKit run one line at the start of every page, which marks <html> with
 * `data-bold-text` while the setting is on; this runs the same line at the same moment. Before `goto`.
 */
export async function setBoldText(page: Page) {
  await page.addInitScript(() => {
    // As the app's script: <html> may not exist yet when it runs (Chromium runs it earlier than WebKit does).
    const mark = () => {
      const r = document.documentElement;
      if (!r) return false;
      r.setAttribute('data-bold-text', '');
      return true;
    };
    if (!mark()) new MutationObserver((_, o) => mark() && o.disconnect()).observe(document, { childList: true });
  });
}

/**
 * `E2E_BOLD_TEXT=1` plays Bold Text in every test of a run (e2e/tests/fixtures.ts), so that any suite, such as the
 * Larger Text checks, can be run again with the heavier words.
 */
export const BOLD_TEXT_RUN = process.env.E2E_BOLD_TEXT === '1';
