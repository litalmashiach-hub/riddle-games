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
 */
describe('iOS shell and the iOS 18.4 and 18.5 simulators', () => {
  const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const swift = readdirSync(app)
    .filter((name) => name.endsWith('.swift'))
    .map((name) => [name, code(readFileSync(join(app, name), 'utf8'))] as const);
  // The WebKit methods that have a Swift-only wrapper, as WebKit bug 293831 lists them. `\b` keeps the
  // `__` names, which call the Objective-C method itself, out of the match.
  const wrappers = [
    /\bcallAsyncJavaScript\(/,
    /\bevaluateJavaScript\([^)]*\bin:/,
    /\bcreatePDF\(/,
    /\bcreateWebArchiveData\(/,
    /\.find\([^)]*configuration:/,
    /\bproxyConfigurations\b/,
  ];

  it('no Swift file of the shell calls one of WebKit\'s Swift-only wrappers', () => {
    expect(swift.length).toBeGreaterThan(0);
    for (const [name, text] of swift) {
      for (const wrapper of wrappers) expect(text, `${name} matches ${wrapper}`).not.toMatch(wrapper);
    }
  });
});
