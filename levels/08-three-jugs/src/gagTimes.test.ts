import { describe, expect, it } from 'vitest';
import { BURP_MS, EMPTY_MS, gagHoldsTaps } from './gagTimes';

describe('Three Jugs: how long a gag holds the next tap', () => {
  const at = 10_000;
  const burp = [{ kind: 'burp' as const, t0: at }];
  const empty = [{ kind: 'empty' as const, t0: at }];
  const none = [{ kind: 'burp' as const, t0: -1e9 }];

  it('with Reduce Motion off, holds taps while the flask burps or flips, and not after', () => {
    expect(gagHoldsTaps(burp, at + 1, false)).toBe(true);
    expect(gagHoldsTaps(burp, at + BURP_MS - 1, false)).toBe(true);
    expect(gagHoldsTaps(burp, at + BURP_MS, false)).toBe(false);
    expect(gagHoldsTaps(empty, at + EMPTY_MS - 1, false)).toBe(true);
    expect(gagHoldsTaps(empty, at + EMPTY_MS, false)).toBe(false);
    expect(gagHoldsTaps(none, at, false)).toBe(false);
  });

  it('with Reduce Motion on, the flask stays still, so no gag holds a tap', () => {
    for (const gags of [burp, empty, [...burp, ...empty]]) {
      expect(gagHoldsTaps(gags, at, true)).toBe(false);
      expect(gagHoldsTaps(gags, at + 1, true)).toBe(false);
      expect(gagHoldsTaps(gags, at + 500, true)).toBe(false);
    }
  });
});
