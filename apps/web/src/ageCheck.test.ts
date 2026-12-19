/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Any load of Capacitor by the age check would show here. With the switch off there must be none.
const capacitorLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('@capacitor/core', () => {
  capacitorLoads.count += 1;
  return {
    Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => true },
    registerPlugin: () => ({ check: async () => ({ status: 'shared', lowerBound: 18 }) }),
  };
});

import { ageAnswer, readAnswer, runAgeCheck, startAgeCheck } from './ageCheck';
import { AGE_CHECK_ON, ageCheckInBuild, ageCheckSwitch } from './ageCheckSwitch';

/**
 * The optional age check (ageCheck.ts, ageCheckSwitch.ts; docs/ios-app.md, "The optional age check"). The switch is
 * off, and off must change nothing: these prove that the page side does nothing then. apps/mobile/src/ageCheck.test.ts
 * proves the same of the native side, and releaseChecks.ts of every built bundle.
 */
const SWITCH_FILE = readFileSync(new URL('../../mobile/ios/AgeCheck.xcconfig', import.meta.url), 'utf8');
const ON = 'AGE_CHECK = YES\n';
const OFF = 'AGE_CHECK = NO\n';

describe('the switch', () => {
  it('is off in the repository (turning it on is the owner\'s decision: change this test with it)', () => {
    expect(ageCheckSwitch(SWITCH_FILE)).toBe(false);
    expect(SWITCH_FILE).toMatch(/^AGE_CHECK = NO$/m);
  });

  it('is on only for an exact YES, as Xcode reads it', () => {
    expect(ageCheckSwitch(ON)).toBe(true);
    for (const text of [OFF, '', 'AGE_CHECK = yes', 'AGE_CHECK = 1', 'AGE_CHECK = true', '// AGE_CHECK = YES', 'AGE_CHECK_X = YES']) {
      expect(ageCheckSwitch(text), text).toBe(false);
    }
  });

  it('never reaches the website build, whatever the switch says', () => {
    expect(ageCheckInBuild('production', ON)).toBe(false);
    expect(ageCheckInBuild('development', ON)).toBe(false);
    expect(ageCheckInBuild('app', OFF)).toBe(false);
    expect(ageCheckInBuild('app', ON)).toBe(true);
  });

  it('is off in this build of the page, which no build set', () => {
    expect(AGE_CHECK_ON).toBe(false);
  });
});

describe('switched off, nothing happens', () => {
  it('asks nothing and loads nothing', async () => {
    const findPlugin = vi.fn(async () => ({ check: vi.fn(async () => ({ status: 'shared', lowerBound: 18 })) }));
    expect(await runAgeCheck(false, findPlugin)).toEqual({ status: 'off' });
    expect(findPlugin).not.toHaveBeenCalled();
  });

  it('the app-wide answer stays "off", and Capacitor is never loaded, not even by a call to start', async () => {
    expect(ageAnswer()).toEqual({ status: 'off' });
    expect(await startAgeCheck()).toEqual({ status: 'off' });
    expect(ageAnswer()).toEqual({ status: 'off' });
    expect(capacitorLoads.count).toBe(0);
  });

  it('stores nothing: the page side holds no storage call', () => {
    const source = readFileSync(new URL('./ageCheck.ts', import.meta.url), 'utf8') + readFileSync(new URL('./ageCheckSwitch.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|Preferences|document\.cookie|fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
  });

  it('main.tsx loads the age check only behind the switch, so the bundler can leave it out', () => {
    const main = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
    expect(main).not.toMatch(/from '\.\/ageCheck'/);
    expect(main).toMatch(/if \(AGE_CHECK_ON\) void import\('\.\/ageCheck'\)/);
  });
});

describe('switched on, the game plays on whatever iOS answers', () => {
  it('passes on the age range iOS shares', async () => {
    const plugin = { check: async () => ({ status: 'shared', lowerBound: 13, upperBound: 15, features: ['age-range-required'] }) };
    expect(await runAgeCheck(true, async () => plugin)).toEqual({ status: 'shared', lowerBound: 13, upperBound: 15, features: ['age-range-required'] });
  });

  it('with no plugin (the website, an older app) it answers "unavailable" and nothing else', async () => {
    expect(await runAgeCheck(true, async () => null)).toEqual({ status: 'unavailable', reason: 'no-plugin' });
    expect(
      await runAgeCheck(true, async () => {
        throw new Error('no bridge');
      }),
    ).toEqual({ status: 'unavailable', reason: 'no-plugin' });
  });

  it('a failed call is "unavailable", never a thrown error', async () => {
    const plugin = { check: async () => Promise.reject(new Error('boom')) };
    expect(await runAgeCheck(true, async () => plugin)).toEqual({ status: 'unavailable', reason: 'error' });
  });
});

describe('reading the native answer', () => {
  it('reads each kind', () => {
    expect(readAnswer({ status: 'not-required' })).toEqual({ status: 'not-required' });
    expect(readAnswer({ status: 'declined' })).toEqual({ status: 'declined', features: [] });
    expect(readAnswer({ status: 'unavailable', reason: 'older-ios' })).toEqual({ status: 'unavailable', reason: 'older-ios' });
    // Under the lowest gate: no lower bound. At or over the highest: no upper bound.
    expect(readAnswer({ status: 'shared', upperBound: 12 })).toEqual({ status: 'shared', lowerBound: null, upperBound: 12, features: [] });
    expect(readAnswer({ status: 'shared', lowerBound: 18 })).toEqual({ status: 'shared', lowerBound: 18, upperBound: null, features: [] });
  });

  it('counts anything malformed as no answer', () => {
    for (const raw of [undefined, null, 'shared', {}, { status: 'yes' }, { status: 'shared', lowerBound: '13' }, { status: 'shared', upperBound: -1 }, { status: 'shared', lowerBound: 13.5 }]) {
      expect(readAnswer(raw).status, JSON.stringify(raw)).toBe('unavailable');
    }
    expect(readAnswer({ status: 'declined', features: ['a', 1, null] })).toEqual({ status: 'declined', features: ['a'] });
  });
});
