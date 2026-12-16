/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Guards, without a Mac, what the iOS shell does when the web page's own process ends (WebKit crashes, or iOS takes
 * the memory back) while the app goes on. Capacitor's handler reloads the page, and the saves come back with it. When
 * the process ended before the page had loaded for the first time, a reload has nothing to load, so the shell loads
 * the game again from the start, at most three times. See GameViewController.swift and docs/ios-app.md.
 * The behaviour itself is checked in a simulator by ending the page process on purpose (docs/ios-app.md says how).
 */
const here = dirname(fileURLToPath(import.meta.url));
const controller = readFileSync(join(here, '..', 'ios', 'App', 'App', 'GameViewController.swift'), 'utf8');

/** The body of the first Swift function or class whose head matches, up to its closing brace at the same depth. */
function bodyOf(head: RegExp): string {
  const m = head.exec(controller);
  expect(m, `${head} is missing from GameViewController.swift`).not.toBeNull();
  let depth = 0;
  for (let i = controller.indexOf('{', m!.index); i < controller.length; i++) {
    if (controller[i] === '{') depth++;
    else if (controller[i] === '}' && --depth === 0) return controller.slice(m!.index, i + 1);
  }
  throw new Error(`unbalanced braces after ${head}`);
}

describe('iOS shell: the page process ending', () => {
  it('the watch is set up when Capacitor has made the web view, before the page loads', () => {
    expect(bodyOf(/override func capacitorDidLoad\(\)/)).toMatch(/watchPageProcess\(webView\)/);
  });

  it("the watch takes the web view's navigation delegate and keeps Capacitor's handler behind it", () => {
    const watch = bodyOf(/private func watchPageProcess\(_ webView: WKWebView\)/);
    expect(watch).toMatch(/let capacitor = webView\.navigationDelegate/);
    expect(watch).toMatch(/PageProcessWatch\(next: capacitor\)/);
    expect(watch).toMatch(/pageWatch = watch/); // held strongly: the web view holds its delegate weakly
    expect(watch).toMatch(/webView\.navigationDelegate = watch/);
  });

  it('the game is loaded again from the start only when there is nothing to reload, at most three times', () => {
    const watch = bodyOf(/private func watchPageProcess\(_ webView: WKWebView\)/);
    expect(watch).toMatch(/webView\.backForwardList\.currentItem == nil/);
    expect(watch).toMatch(/freshStarts < 3/);
    expect(watch).toMatch(/freshStarts \+= 1/);
    expect(watch).toMatch(/loadWebView\(\)/);
  });

  it("every other navigation callback goes on to Capacitor's handler unchanged", () => {
    const cls = bodyOf(/final class PageProcessWatch: NSObject, WKNavigationDelegate/);
    expect(cls).toMatch(/override func responds\(to aSelector: Selector!\) -> Bool \{\s*super\.responds\(to: aSelector\) \|\| next\.responds\(to: aSelector\)/);
    expect(cls).toMatch(/override func forwardingTarget\(for aSelector: Selector!\) -> Any\? \{\s*next\.responds\(to: aSelector\) \? next : super\.forwardingTarget\(for: aSelector\)/);
    // The class implements no other navigation callback, so none is taken away from Capacitor.
    expect([...cls.matchAll(/func webView/g)].length).toBe(1);
  });

  it("Capacitor handles the end of the process first (its reset and reload), then the shell looks", () => {
    const end = bodyOf(/func webViewWebContentProcessDidTerminate\(_ webView: WKWebView\)/);
    const first = end.indexOf('next.webViewWebContentProcessDidTerminate?(webView)');
    const then = end.indexOf('afterProcessEnded(webView)');
    expect(first).toBeGreaterThan(-1);
    expect(then).toBeGreaterThan(first);
  });
});
