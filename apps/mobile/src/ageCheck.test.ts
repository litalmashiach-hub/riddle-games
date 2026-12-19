/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The native side of the optional age check, without a Mac (docs/ios-app.md, "The optional age check"). The switch
 * (AGE_CHECK in ios/AgeCheck.xcconfig) is off, and off must leave the app as it was: no age code compiled, no
 * framework linked, no entitlement asked for, no new key in Info.plist or the privacy manifest. This resolves the
 * xcconfig the way Xcode does for the few settings it touches, for both values of the switch.
 */
const here = dirname(fileURLToPath(import.meta.url));
const ios = join(here, '..', 'ios');
const app = join(ios, 'App', 'App');
const read = (...p: string[]) => readFileSync(join(...p), 'utf8');

const switchFile = read(ios, 'AgeCheck.xcconfig');
const identity = read(ios, 'AppIdentity.xcconfig');
const debug = read(ios, 'debug.xcconfig');
const pbx = read(ios, 'App', 'App.xcodeproj', 'project.pbxproj');
const plugin = read(app, 'AgeRangePlugin.swift');
const controller = read(app, 'GameViewController.swift');
const entitlements = read(app, 'AgeCheck.entitlements');

/** The xcconfig's own assignments (no includes), as name → raw value. */
function assignments(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('//')) out[m[1]] = m[2];
  }
  return out;
}

/** A setting as Xcode resolves it from AgeCheck.xcconfig, with AGE_CHECK set to `value` and $(inherited) left empty. */
function resolve(name: string, value: 'YES' | 'NO'): string {
  const vars: Record<string, string> = { ...assignments(switchFile), AGE_CHECK: value, inherited: '' };
  let text = vars[name] ?? '';
  for (let i = 0; i < 10 && /\$\(/.test(text); i++) text = text.replace(/\$\(([A-Za-z0-9_]+)\)/g, (_, v: string) => vars[v] ?? '');
  return text.trim();
}

describe('the switch file', () => {
  it('is off', () => {
    expect(assignments(switchFile).AGE_CHECK).toBe('NO');
  });

  it('every build reads it: Release through AppIdentity.xcconfig, Debug through debug.xcconfig, which includes that', () => {
    expect(identity).toMatch(/^#include "AgeCheck\.xcconfig"$/m);
    expect(debug).toMatch(/^#include "AppIdentity\.xcconfig"$/m);
    const bases = [...pbx.matchAll(/baseConfigurationReference = \w+ \/\* (\S+) \*\//g)].map((m) => m[1]);
    expect(new Set(bases)).toEqual(new Set(['debug.xcconfig', 'AppIdentity.xcconfig']));
  });

  it('off, it turns into nothing: no compile condition, no entitlements file, no extra linker flag', () => {
    expect(resolve('AGE_CHECK_SWIFT_CONDITION', 'NO')).toBe('');
    expect(resolve('CODE_SIGN_ENTITLEMENTS', 'NO')).toBe('');
    expect(resolve('OTHER_LDFLAGS', 'NO')).toBe('');
  });

  it('on, it compiles the plugin, asks for the entitlement and links the framework weakly (it is new in iOS 26)', () => {
    expect(resolve('AGE_CHECK_SWIFT_CONDITION', 'YES')).toBe('AGE_CHECK');
    expect(resolve('CODE_SIGN_ENTITLEMENTS', 'YES')).toBe('App/AgeCheck.entitlements');
    expect(resolve('OTHER_LDFLAGS', 'YES')).toBe('-weak_framework DeclaredAgeRange');
  });
});

describe('the Xcode project', () => {
  it('the app target keeps its own compile conditions and adds only the switch\'s', () => {
    const conditions = [...pbx.matchAll(/SWIFT_ACTIVE_COMPILATION_CONDITIONS = ("[^"]*"|[^;]+);/g)].map((m) => m[1]);
    // The project's Debug default, then the app target's Debug and Release.
    expect(conditions).toEqual(['DEBUG', '"DEBUG $(AGE_CHECK_SWIFT_CONDITION)"', '"$(AGE_CHECK_SWIFT_CONDITION)"']);
  });

  it('sets no entitlements file or linker flag of its own, which would override the switch', () => {
    expect(pbx).not.toMatch(/CODE_SIGN_ENTITLEMENTS\s*=/);
    expect(pbx).not.toMatch(/OTHER_LDFLAGS\s*=/);
  });

  it('compiles AgeRangePlugin.swift with the app', () => {
    expect(pbx).toMatch(/\/\* AgeRangePlugin\.swift in Sources \*\/,/);
  });
});

describe('the Swift code', () => {
  /** The file's lines without comments and blank lines. */
  const code = (text: string) =>
    text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('//'));

  it('AgeRangePlugin.swift is wholly inside #if AGE_CHECK, so off it compiles to nothing', () => {
    const lines = code(plugin);
    expect(lines[0]).toBe('#if AGE_CHECK');
    expect(lines[lines.length - 1]).toBe('#endif');
    // The first #if is closed only by the last #endif.
    let depth = 0;
    lines.forEach((l, i) => {
      if (l.startsWith('#if ')) depth++;
      if (l === '#endif') depth--;
      if (i < lines.length - 1) expect(depth, `line "${l}"`).toBeGreaterThan(0);
    });
    expect(depth).toBe(0);
  });

  it('only GameViewController registers it, inside #if AGE_CHECK', () => {
    expect(controller).toMatch(/#if AGE_CHECK\n[^#]*bridge\?\.registerPluginInstance\(AgeRangePlugin\(\)\)\n\s*#endif/);
    expect(controller.match(/AgeRangePlugin\(\)/g)).toHaveLength(1);
  });

  it('asks only where iOS says the region requires it, and from iOS 26.2', () => {
    expect(plugin).toMatch(/#available\(iOS 26\.2, \*\)/);
    const eligible = plugin.indexOf('isEligibleForAgeFeatures');
    const request = plugin.indexOf('requestAgeRange(');
    expect(eligible).toBeGreaterThan(0);
    expect(request).toBeGreaterThan(eligible);
  });

  it('stores, reads and sends nothing of its own', () => {
    expect(plugin).not.toMatch(/UserDefaults|FileManager|URLSession|NSURL|Keychain|SecItem|write\(to/);
  });
});

describe('what stays unchanged', () => {
  it('the entitlements file holds the one Declared Age Range key and nothing else', () => {
    const keys = [...entitlements.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1]);
    expect(keys).toEqual(['com.apple.developer.declared-age-range']);
  });

  it('Info.plist and the privacy manifest name no age check', () => {
    for (const file of ['Info.plist', 'PrivacyInfo.xcprivacy']) expect(read(app, file), file).not.toMatch(/DeclaredAgeRange|declared-age-range|AgeRange/);
  });
});
