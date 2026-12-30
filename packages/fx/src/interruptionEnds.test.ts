import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A call, Siri or an alarm interrupts the game's sound engine while the game is shown, and ends: WebKit either
 * runs the engine again by itself, or leaves it "suspended" (soundLife.ts). A suspended engine with the page
 * shown must be asked to resume, or the music stays off until the player's next touch.
 * e2e/tests/sound-after-interruption.spec.ts plays it through in the built game. Here the page and the engine
 * are stand-ins.
 */

class Ctx {
  state = 'running';
  currentTime = 10;
  resumes = 0;
  private listeners: Record<string, (() => void)[]> = {};
  addEventListener(type: string, fn: () => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  /** The system changes the engine's state, and tells the page. */
  becomes(state: string) {
    this.state = state;
    for (const fn of this.listeners.statechange ?? []) fn();
  }
  resume() {
    this.resumes++;
    return Promise.resolve();
  }
  suspend() {
    return Promise.resolve();
  }
}

let win: Record<string, unknown>;
let doc: { visibilityState: string; addEventListener(type: string, fn: () => void): void; listeners: Record<string, (() => void)[]> };
let ctx: Ctx;

beforeEach(async () => {
  vi.resetModules();
  win = { AudioContext: Ctx, addEventListener() {} };
  doc = {
    visibilityState: 'visible',
    listeners: {},
    addEventListener(type, fn) {
      (doc.listeners[type] ??= []).push(fn);
    },
  };
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const life = await import('./soundLife');
  life.startSoundLife();
  ctx = new (win.AudioContext as typeof Ctx)();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('an interruption that ends while the game is shown', () => {
  it('resumes an engine that the system left suspended', () => {
    ctx.becomes('interrupted');
    expect(ctx.resumes, 'not during the call').toBe(0);
    ctx.becomes('suspended');
    expect(ctx.resumes).toBe(1);
  });

  it('asks nothing of an engine that the system ran again by itself', () => {
    ctx.becomes('interrupted');
    ctx.becomes('running');
    expect(ctx.resumes).toBe(0);
  });

  it('leaves alone an engine suspended while the game is hidden: it is resumed when shown', () => {
    doc.visibilityState = 'hidden';
    for (const fn of doc.listeners.visibilitychange ?? []) fn();
    ctx.becomes('suspended');
    expect(ctx.resumes, 'while hidden').toBe(0);
    doc.visibilityState = 'visible';
    for (const fn of doc.listeners.visibilitychange ?? []) fn();
    expect(ctx.resumes, 'once shown').toBe(1);
  });
});
