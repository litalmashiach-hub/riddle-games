/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Guards the iOS shell's orientation settings without a Mac: the app is sideways only on iPhone and iPad
 * (every scene is built wide), and the iPad side keeps UIRequiresFullScreen, without which an iPad app has to
 * list all four orientations. Info.plist and GameViewController.swift must say the same. See docs/ios-app.md.
 */
const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..', 'ios', 'App', 'App');
const plist = readFileSync(join(app, 'Info.plist'), 'utf8');
const controller = readFileSync(join(app, 'GameViewController.swift'), 'utf8');

const SIDEWAYS = ['UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight'];

/** The value right after <key>name</key> in the top-level dictionary, as raw XML. */
function valueOf(name: string): string | undefined {
  const at = plist.indexOf(`<key>${name}</key>`);
  if (at < 0) return undefined;
  const rest = plist.slice(at + `<key>${name}</key>`.length).trimStart();
  if (rest.startsWith('<true/>')) return '<true/>';
  if (rest.startsWith('<false/>')) return '<false/>';
  const array = rest.match(/^<array>([\s\S]*?)<\/array>/);
  return array ? array[0] : rest.split('\n')[0];
}

function stringsOf(name: string): string[] | undefined {
  const raw = valueOf(name);
  if (raw === undefined || !raw.startsWith('<array>')) return undefined;
  return [...raw.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]);
}

describe('iOS shell orientation settings', () => {
  it('iPhone: sideways only, both directions', () => {
    expect(stringsOf('UISupportedInterfaceOrientations')).toEqual(SIDEWAYS);
  });

  it('iPad: sideways only, both directions', () => {
    expect(stringsOf('UISupportedInterfaceOrientations~ipad')).toEqual(SIDEWAYS);
  });

  it('iPad: keeps UIRequiresFullScreen, which a sideways-only iPad app needs', () => {
    expect(valueOf('UIRequiresFullScreen')).toBe('<true/>');
  });

  it('the view controller allows the same orientations, on every device', () => {
    const body = controller.match(/override var supportedInterfaceOrientations: UIInterfaceOrientationMask \{([^}]*)\}/);
    expect(body, 'supportedInterfaceOrientations is missing from GameViewController.swift').not.toBeNull();
    expect(body![1].trim()).toBe('.landscape');
  });
});

/**
 * The lowest iOS the app allows. 16.4 is the floor the game's style tool (Tailwind CSS 4) is built for: below 16.2
 * the gold, green and red buttons lose their gradient fill, and below 15.4 the app never starts. `cap sync`
 * rewrites CapApp-SPM/Package.swift from the major number alone, so the package says .v16 while the app says 16.4.
 */
describe('iOS minimum system', () => {
  const pbx = readFileSync(join(here, '..', 'ios', 'App', 'App.xcodeproj', 'project.pbxproj'), 'utf8');
  const spm = readFileSync(join(here, '..', 'ios', 'App', 'CapApp-SPM', 'Package.swift'), 'utf8');

  it('every build setting of the Xcode project says 16.4', () => {
    const targets = [...pbx.matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([^;]+);/g)].map((m) => m[1]);
    expect(targets.length).toBeGreaterThan(0);
    expect(new Set(targets)).toEqual(new Set(['16.4']));
  });

  it('the Swift package says iOS 16, as cap sync writes it', () => {
    expect(spm).toContain('platforms: [.iOS(.v16)]');
  });
});

/**
 * WebKit's Swift-only wrappers, like callAsyncJavaScript(_:arguments:in:in:), live in libswiftWebKit.dylib, and an
 * app that calls one loads that library at launch. The iOS 18.4 and 18.5 simulators can't find it for an app that
 * allows iOS older than 18.4 (WebKit bug 293831), so there the app quits before its first screen. The shell calls
 * WebKit's Objective-C methods instead, by their Swift names with two underscores. See docs/ios-app.md.
 *
 * The rules below cover every member of WebKit's Swift overlay (WebKit.swiftmodule) in the iOS 26.5 SDK of Xcode 26.6.
 * A tiny program built per call form showed which ones load libswiftWebKit: every WKWebView, WKPDFConfiguration and
 * WKWebsiteDataStore member does, and the Objective-C methods with two underscores don't. The web extension calls
 * and the iOS 26 WebPage and URLScheme types are Swift-only too, but their code is in WebKit itself and loaded no
 * library in that build; they are rejected anyway, as they need iOS 18.4 or 26 and a newer SDK may move them.
 */
describe('iOS shell and the iOS 18.4 and 18.5 simulators', () => {
  /** Swift source with its comments and the text of its string literals taken out, so that only code is left. */
  function swiftCode(text: string): string {
    let out = '';
    let i = 0;
    while (i < text.length) {
      if (text.startsWith('//', i)) {
        while (i < text.length && text[i] !== '\n') i++;
      } else if (text.startsWith('/*', i)) {
        // Swift's block comments nest.
        let depth = 0;
        do {
          if (text.startsWith('/*', i)) (depth++, (i += 2));
          else if (text.startsWith('*/', i)) (depth--, (i += 2));
          else i++;
        } while (depth > 0 && i < text.length);
        out += ' ';
      } else if (/^#*"/.test(text.slice(i, i + 8))) {
        // "…", """…""" and the raw forms #"…"#, #"""…"""#: kept as "", with their newlines.
        const [opener, hashes, quotes] = /^(#*)("""|")/.exec(text.slice(i, i + 8))!;
        const closer = quotes + hashes;
        let j = i + opener.length;
        while (j < text.length && !text.startsWith(closer, j)) j += !hashes && text[j] === '\\' ? 2 : 1;
        out += '""' + text.slice(i, j).replace(/[^\n]/g, '');
        i = j + closer.length;
      } else {
        out += text[i++];
      }
    }
    return out;
  }

  /** For every call of `name`, the text between its parentheses with anything nested deeper left out. */
  function outerArguments(code: string, name: string): string[] {
    return [...code.matchAll(new RegExp(`\\b${name}\\s*\\(`, 'g'))].map((call) => {
      let depth = 1;
      let outer = '';
      for (let i = call.index + call[0].length; i < code.length && depth > 0; i++) {
        const c = code[i];
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) depth--;
        else if (depth === 1) outer += c;
      }
      return outer;
    });
  }

  const has = (pattern: RegExp) => (code: string) => pattern.test(code);

  // The Objective-C methods behind these are imported with two underscores (NS_REFINED_FOR_SWIFT), and `\b` keeps
  // those `__` names, which the shell may call, out of every match.
  const rules: readonly (readonly [string, (code: string) => boolean])[] = [
    // WKWebView, iOS 14 and 15 (all load libswiftWebKit).
    ['callAsyncJavaScript', has(/\bcallAsyncJavaScript\b/)],
    // evaluateJavaScript(_:completionHandler:) and the plain async evaluateJavaScript(_:) are Objective-C. The
    // wrappers are the ones that name a frame or a content world: `in:` or `contentWorld:`.
    [
      'evaluateJavaScript with in: or contentWorld:',
      (code) => outerArguments(code, 'evaluateJavaScript').some((args) => /(?:^|[\s,:])(?:in|contentWorld)\s*:/.test(args)),
    ],
    ['createPDF', has(/\bcreatePDF\b/)],
    ['createWebArchiveData', has(/\bcreateWebArchiveData\b/)],
    ['find (WebKit\'s find(_:configuration:), also without a configuration)', has(/\bfind\s*\(/)],
    ['pdf(configuration:)', has(/\bpdf\s*\(/)],
    // WKPDFConfiguration's `rect`; the Objective-C property is `__rect`.
    ['WKPDFConfiguration.rect', (code) => /\bWKPDFConfiguration\b/.test(code) && /\.rect\b/.test(code)],
    // WKWebsiteDataStore, iOS 17.
    ['proxyConfigurations', has(/\bproxyConfigurations\b/)],
    // WKWebExtension, WKWebExtensionController and WKWebExtensionContext, iOS 18.4.
    [
      'WKWebExtension(appExtensionBundle:) or (resourceBaseURL:)',
      has(/(?:\bWKWebExtension(?:\s*\.init)?|\.init)\s*\(\s*(?:appExtensionBundle|resourceBaseURL)\s*:/),
    ],
    ['didCloseTab, didActivateTab or didMoveTab', has(/\bdid(?:Close|Activate|Move)Tab\b/)],
    // The iOS 26 types and everything nested in them.
    ['WebPage, URLScheme, URLSchemeHandler or URLSchemeTaskResult', has(/\b(?:WebPage|URLScheme(?:Handler|TaskResult)?)\b/)],
  ];

  const swiftOnlyCalls = (text: string) => rules.filter(([, found]) => found(swiftCode(text))).map(([name]) => name);

  const swift = readdirSync(app)
    .filter((name) => name.endsWith('.swift'))
    .map((name) => [name, readFileSync(join(app, name), 'utf8')] as const);

  it('no Swift file of the shell uses one of WebKit\'s Swift-only members', () => {
    expect(swift.length).toBeGreaterThan(0);
    for (const [name, text] of swift) expect(swiftOnlyCalls(text), name).toEqual([]);
  });

  it.each([
    ['callAsyncJavaScript', 'webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { _ in }'],
    ['callAsyncJavaScript', 'let value = try await webView.callAsyncJavaScript(js, contentWorld: .page)'],
    ['callAsyncJavaScript', 'let call = webView.callAsyncJavaScript(_:arguments:in:in:completionHandler:)'],
    ['evaluateJavaScript with in: or contentWorld:', 'webView.evaluateJavaScript(js, in: nil, in: .page) { _ in }'],
    ['evaluateJavaScript with in: or contentWorld:', 'let value = try await webView.evaluateJavaScript(js, contentWorld: .page)'],
    ['evaluateJavaScript with in: or contentWorld:', 'webView.evaluateJavaScript(script(for: level), in: frame(of: page), in: .page) { _ in }'],
    ['evaluateJavaScript with in: or contentWorld:', 'webView.evaluateJavaScript(\n  js,\n  in: nil,\n  in: .defaultClient\n) { _ in }'],
    ['evaluateJavaScript with in: or contentWorld:', 'let call = webView.evaluateJavaScript(_:in:contentWorld:)'],
    ['createPDF', 'webView.createPDF { _ in }'],
    ['createPDF', 'webView.createPDF(configuration: settings(for: page)) { _ in }'],
    ['createWebArchiveData', 'webView.createWebArchiveData { _ in }'],
    ['find (WebKit\'s find(_:configuration:), also without a configuration)', 'webView.find("riddle") { _ in }'],
    ['find (WebKit\'s find(_:configuration:), also without a configuration)', 'let result = try await webView.find(word(at: 3), configuration: .init())'],
    ['pdf(configuration:)', 'let data = try await webView.pdf()'],
    ['pdf(configuration:)', 'let data = try await webView.pdf(configuration: config)'],
    ['WKPDFConfiguration.rect', 'let config = WKPDFConfiguration()\nconfig.rect = CGRect(x: 0, y: 0, width: 10, height: 10)'],
    ['proxyConfigurations', 'WKWebsiteDataStore.default().proxyConfigurations = []'],
    ['WKWebExtension(appExtensionBundle:) or (resourceBaseURL:)', 'let ext = try await WKWebExtension(resourceBaseURL: url)'],
    ['WKWebExtension(appExtensionBundle:) or (resourceBaseURL:)', 'let ext: WKWebExtension = try await .init(appExtensionBundle: .main)'],
    ['didCloseTab, didActivateTab or didMoveTab', 'controller.didCloseTab(tab)'],
    ['didCloseTab, didActivateTab or didMoveTab', 'context.didActivateTab(tab, previousActiveTab: nil)'],
    ['didCloseTab, didActivateTab or didMoveTab', 'controller.didMoveTab(tab, from: 0)'],
    ['WebPage, URLScheme, URLSchemeHandler or URLSchemeTaskResult', 'let page = WebPage()'],
    ['WebPage, URLScheme, URLSchemeHandler or URLSchemeTaskResult', 'let scheme = URLScheme("riddle")!'],
    ['WebPage, URLScheme, URLSchemeHandler or URLSchemeTaskResult', 'struct Pages: URLSchemeHandler {}'],
  ])('catches %s in: %s', (rule, sample) => {
    expect(swiftOnlyCalls(sample)).toContain(rule);
  });

  it.each([
    // The shell's own calls: Objective-C methods.
    'webView.__callAsyncJavaScript(drawn, arguments: [:], inFrame: nil, in: .page) { [weak self] _, _ in self?.uncover() }',
    'webView.evaluateJavaScript(script, completionHandler: nil)',
    'webView.evaluateJavaScript(script) { result, error in print(result as Any, error as Any) }',
    'webView.evaluateJavaScript(script, completionHandler: { value, _ in let world: Any? = value })',
    'let value = try await webView.evaluateJavaScript(script)',
    'webView.__evaluateJavaScript(js, inFrame: nil, in: .page) { _, _ in }',
    'webView.__createPDF(with: nil) { _, _ in }',
    'webView.__find("riddle", with: nil) { _ in }',
    'let config = WKPDFConfiguration()\nconfig.__rect = .zero',
    'print(WKWebsiteDataStore.default().__proxyConfigurations as Any)',
    'final class Pages: NSObject, WKURLSchemeHandler {}',
    // Comments and strings are not code.
    '// webView.callAsyncJavaScript(js, in: nil, in: .page)',
    '/* createPDF /* nested */ find( */ webView.reload()',
    'let js = "document.find(x); evaluateJavaScript(a, in: b)"',
    'let js = """\n  [1, 2].find((n) => n > 1)\n  window.pdf()\n  """',
    'let js = #"say("WebPage")"#',
  ])('lets through: %s', (sample) => {
    expect(swiftOnlyCalls(sample)).toEqual([]);
  });
});
