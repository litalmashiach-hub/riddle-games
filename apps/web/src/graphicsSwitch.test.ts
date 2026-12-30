import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GRAPHICS_SWITCH, TOP_BAR_SWITCH, graphicsOn, nextQuality, topBarSpare } from './graphicsSwitch';

const here = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(join(here, path), 'utf8');

describe('the graphics switch', () => {
  it('is on in the high setting and off in the low one', () => {
    expect(graphicsOn('high')).toBe(true);
    expect(graphicsOn('low')).toBe(false);
  });

  it('flips the setting with each press, and comes back after two', () => {
    expect(nextQuality('low')).toBe('high');
    expect(nextQuality('high')).toBe('low');
    for (const q of ['low', 'high'] as const) expect(nextQuality(nextQuality(q))).toBe(q);
  });

  it('shows a word that is part of its spoken name, and the name says what it switches', () => {
    // A player who says what they see (Voice Control: "tap HD") finds it, and VoiceOver says "HD graphics, switch, off".
    expect(GRAPHICS_SWITCH.label.toLowerCase().startsWith(GRAPHICS_SWITCH.shown.toLowerCase())).toBe(true);
    expect(GRAPHICS_SWITCH.label).toMatch(/graphics/);
    // Not a name that changes with the state: the state is the switch's own (aria-checked).
    expect(GRAPHICS_SWITCH.label).not.toMatch(/\bSD\b/);
  });

  it('is the same switch, by the same name, on the top bar and on the About screen', () => {
    const top = source('components/GraphicsSwitch.tsx');
    const about = source('screens/AboutScreen.tsx');
    const play = source('screens/PlayScreen.tsx');
    expect(top).toContain('aria-label={GRAPHICS_SWITCH.label}');
    expect(about).toContain('<Switch label={GRAPHICS_SWITCH.label}');
    for (const [where, text] of [['top bar', top], ['About', about]] as const) expect(text, where).toContain('nextQuality(quality)');
    expect(top).toContain('role="switch"');
    expect(top).toContain('aria-checked={on}');
    expect(about).toContain('hint={GRAPHICS_SWITCH.hint}');
    // The play screen draws this switch, and no bare letters of its own.
    expect(play).toContain('<GraphicsSwitch />');
    expect(play).not.toMatch(/'SD'|"SD"|SD graphics/);
  });

  it('is as tall as the round buttons beside it, and its small switch fits inside', () => {
    const s = TOP_BAR_SWITCH;
    expect(s.height).toBe(42);
    // As wide as a round button (46) at least, so it is never the smallest target on the bar, and not as wide as two.
    expect(s.width).toBeGreaterThanOrEqual(46);
    expect(s.width).toBeLessThan(2 * 46);
    // The knob sits inside its track, with the same room above and below, and moves the whole width of it.
    expect(s.knob + 2 * s.inset).toBe(s.track.height);
    expect(s.track.width).toBeGreaterThan(2 * s.knob);
    expect(s.track.height).toBeLessThan(s.height);
  });

  it('leaves room around its word at the largest text size', () => {
    const s = TOP_BAR_SWITCH;
    // "HD" in the game's bold display face measures about 1.3 times its size (31 points at 24); 1.4 leaves a margin.
    const widest = 1.4 * s.fontSize * s.mostGrowth;
    expect(topBarSpare(widest)).toBeGreaterThanOrEqual(2);
    // And at the standard size the word and the switch sit in the middle with room to spare.
    expect(topBarSpare(1.4 * s.fontSize)).toBeGreaterThan(topBarSpare(widest));
  });
});
