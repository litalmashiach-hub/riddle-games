import { describe, expect, it } from 'vitest';
import { restartDoes } from './restart';

describe('restartDoes', () => {
  it('starts the level over once a move is made, turned view or not', () => {
    expect(restartDoes(1, 0, false)).toBe('level');
    expect(restartDoes(3, 0, true)).toBe('level');
  });

  it('starts the level over after every move is undone, while Redo could bring one back', () => {
    expect(restartDoes(0, 2, false)).toBe('level');
    expect(restartDoes(0, 1, true)).toBe('level');
  });

  it('before the first move, only puts back a view the player turned', () => {
    expect(restartDoes(0, 0, true)).toBe('view');
  });

  it('before the first move, with the view as the level opened, has nothing to do (greyed out)', () => {
    expect(restartDoes(0, 0, false)).toBeNull();
  });
});
