/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Guards Bold Text without a Mac (docs/bold-text.md): GameViewController.swift marks <html> with `data-bold-text`
 * while the setting is on, from a script WebKit runs at the start of every page and again when the setting changes,
 * and index.css steps up the words' weights on that mark. The script itself is taken from the Swift source and run
 * here against a stand-in page, with <html> there at once and with <html> only made later.
 */
const here = dirname(fileURLToPath(import.meta.url));
const controller = readFileSync(join(here, '..', 'ios', 'App', 'App', 'GameViewController.swift'), 'utf8');
const css = readFileSync(join(here, '..', '..', 'web', 'src', 'index.css'), 'utf8');

/** The page script that boldTextSource(_:) builds, for the setting on or off. */
function pageScript(on: boolean) {
  const body = controller.match(/static func boldTextSource\(_ on: Bool\) -> String \{([\s\S]*?)\n    \}/)?.[1];
  if (!body) throw new Error('boldTextSource(_:) not found in GameViewController.swift');
  const marks = body.match(/let mark = on \? "([^"]+)" : "([^"]+)"/);
  const parts = [...body.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).slice(2);
  if (!marks || parts.length !== 2) throw new Error('boldTextSource(_:) is not in the expected form');
  return parts.join('').replace('\\(mark)', on ? marks[1] : marks[2]);
}

/** A stand-in page: <html> with its attributes, made at once or only when `make()` is called. */
function standIn(htmlAtOnce: boolean) {
  const attrs = new Map<string, string>();
  const html = { setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k) };
  const watchers: (() => void)[] = [];
  const doc = { documentElement: htmlAtOnce ? html : null } as { documentElement: typeof html | null };
  class MutationObserver {
    constructor(private readonly seen: (records: unknown[], observer: MutationObserver) => void) {}
    observe() {
      watchers.push(() => this.seen([], this));
    }
    disconnect() {
      watchers.length = 0;
    }
  }
  const run = (script: string) => new Function('document', 'MutationObserver', script)(doc, MutationObserver);
  const make = () => {
    doc.documentElement = html;
    for (const w of [...watchers]) w();
  };
  return { attrs, run, make, watchers };
}

describe('Bold Text in the iOS shell', () => {
  it('marks <html> while the setting is on, and unmarks it when it is turned off', () => {
    const page = standIn(true);
    page.run(pageScript(true));
    expect(page.attrs.get('data-bold-text')).toBe('');
    page.run(pageScript(false));
    expect(page.attrs.has('data-bold-text')).toBe(false);
  });

  it('waits for <html> when the page has none yet, then stops waiting', () => {
    const page = standIn(false);
    page.run(pageScript(true));
    expect(page.attrs.has('data-bold-text')).toBe(false);
    expect(page.watchers).toHaveLength(1);
    page.make();
    expect(page.attrs.get('data-bold-text')).toBe('');
    expect(page.watchers).toHaveLength(0);
  });

  it('runs the script at the start of every page and again when the setting changes', () => {
    expect(controller).toMatch(/WKUserScript\(source: source, injectionTime: \.atDocumentStart, forMainFrameOnly: true\)/);
    expect(controller).toMatch(/UIAccessibility\.boldTextStatusDidChangeNotification/);
    expect(controller).toMatch(/Self\.boldTextSource\(UIAccessibility\.isBoldTextEnabled\)/);
    // Capacitor's own page scripts are kept when the Bold Text script is replaced.
    expect(controller).toMatch(/controller\.userScripts\.filter \{ \$0 !== boldTextScript \}/);
  });

  it('index.css steps up every weight of the words on that mark', () => {
    const rule = css.match(/html\[data-bold-text\] \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/--font-weight-medium: 700;/);
    expect(rule).toMatch(/--font-weight-semibold: 700;/);
    expect(rule).toMatch(/--font-weight-bold: 800;/);
    expect(css).toMatch(/html\[data-bold-text\] body \{\s*font-weight: 700;\s*\}/);
  });
});
