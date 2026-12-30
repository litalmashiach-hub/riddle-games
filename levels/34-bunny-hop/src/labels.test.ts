import { litter } from '@riddle/level-31-last-acorn/hollow';
import { describe, expect, it } from 'vitest';
import { BURROW_LABELS, BURROW_LABEL_SIZE, BURROW_LABEL_TILT, LEAF_FREE, burrowPos } from './layout';
import { BURROWS } from './rules';

/** The clearing the scene asks the hollow for. */
const CLEARING = 6.2;
/** A leaf reaches this far from its middle at most (its shape is stretched 1.6 times one way). */
const reach = (s: number) => s * 1.6;

/** Fallen leaves whose shape reaches a burrow's number. */
const leavesOnNumbers = (leaves: { x: number; z: number; s: number }[]) =>
  leaves.filter((l) => BURROW_LABELS.some((b) => Math.hypot(l.x - b.position[0], l.z - b.position[2]) < BURROW_LABEL_SIZE / 2 + reach(l.s)));

describe('Bunny Hop: the burrows\' numbers', () => {
  it('has one number per burrow, just in front of it', () => {
    expect(BURROW_LABELS.map((l) => l.text)).toEqual(Array.from({ length: BURROWS }, (_, i) => String(i + 1)));
    BURROW_LABELS.forEach((l, i) => expect(l.position[2]).toBeGreaterThan(burrowPos(i)[2]));
  });

  it('stand high enough that the ground cuts none of them off', () => {
    const lean = BURROW_LABEL_TILT[0] + Math.PI / 2;
    for (const l of BURROW_LABELS) expect(l.position[1] - (BURROW_LABEL_SIZE / 2) * Math.sin(lean)).toBeGreaterThanOrEqual(0.03);
  });

  it('lie under no fallen leaf', () => {
    // Without the clear spots, some leaves would lie on a number (one did on 15).
    expect(leavesOnNumbers(litter(CLEARING).leaves).length).toBeGreaterThan(0);
    expect(leavesOnNumbers(litter(CLEARING, LEAF_FREE).leaves)).toEqual([]);
  });
});
