import { describe, expect, it } from 'vitest';
import { LostPointers, type Press } from './lostPointers';

const touch = (pointerId: number, more: Partial<Press> = {}): Press => ({ pointerId, pointerType: 'touch', isPrimary: true, trusted: true, onControls: true, ...more });

describe('LostPointers', () => {
  it('ends a finger whose lift never came when a new first finger comes down', () => {
    const held = new LostPointers();
    expect(held.press(touch(4))).toEqual([]);
    expect(held.press(touch(5))).toEqual([{ pointerId: 4, pointerType: 'touch' }]);
    expect(held.size).toBe(1);
  });

  it('leaves a real second finger alone, so a pinch still works', () => {
    const held = new LostPointers();
    held.press(touch(4));
    expect(held.press(touch(5, { isPrimary: false }))).toEqual([]);
    expect(held.size).toBe(2);
  });

  it('forgets a finger that lifted or was cancelled', () => {
    const held = new LostPointers();
    held.press(touch(4));
    held.lifted(4);
    expect(held.press(touch(5))).toEqual([]);
  });

  it('takes no press made by a script as new: the game hands label presses on to the scene', () => {
    const held = new LostPointers();
    held.press(touch(4));
    expect(held.press(touch(4, { trusted: false }))).toEqual([]);
    expect(held.press(touch(6, { trusted: false }))).toEqual([]);
    expect(held.size).toBe(2);
  });

  it('never ends the new finger itself, nor a pointer of another kind', () => {
    const held = new LostPointers();
    held.press(touch(1, { pointerType: 'mouse' }));
    held.press(touch(4));
    expect(held.press(touch(4))).toEqual([]);
    expect(held.press(touch(7))).toEqual([{ pointerId: 4, pointerType: 'touch' }]);
  });

  it('holds only fingers that went down on the controls', () => {
    const held = new LostPointers();
    held.press(touch(4, { onControls: false }));
    expect(held.press(touch(5))).toEqual([]);
  });
});
