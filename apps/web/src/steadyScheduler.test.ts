import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { steadyImmediate } from './steadyScheduler';

/** Stands in for WebKit's message channels: a message comes a moment later, and none once they are closed. */
let open = true;
class Channel {
  port1: { onmessage: (() => void) | null } = { onmessage: null };
  port2 = { postMessage: () => void (open && setTimeout(() => open && this.port1.onmessage?.(), 1)) };
}

beforeEach(() => {
  open = true;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('MessageChannel', Channel);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("React's own scheduler", () => {
  /** The scheduler react-dom uses, loaded afresh in a page like Safari's, which has no `setImmediate` of its own. */
  async function load(mended: boolean) {
    vi.stubGlobal('setImmediate', undefined);
    if (mended) {
      vi.resetModules();
      await import('./steadyScheduler');
    }
    const fromHere = createRequire(import.meta.url);
    const fromReactDom = createRequire(fromHere.resolve('react-dom/package.json'));
    for (const file of Object.keys(fromReactDom.cache)) if (/[\\/]scheduler[\\/]/.test(file)) delete fromReactDom.cache[file];
    return fromReactDom('scheduler') as { unstable_scheduleCallback(priority: number, work: () => void): void };
  }

  /** Work asked for while the channels are open, as they close, and after. Gives what was done of it. */
  async function workDone(mended: boolean) {
    const scheduler = await load(mended);
    const done: string[] = [];
    const ask = (name: string) => scheduler.unstable_scheduleCallback(3, () => void done.push(name));
    ask('open');
    vi.advanceTimersByTime(1000);
    ask('closing');
    open = false;
    vi.advanceTimersByTime(1000);
    ask('closed');
    vi.advanceTimersByTime(1000);
    return done;
  }

  it('stops for good when the channels close, without the mend', async () => {
    expect(await workDone(false)).toEqual(['open']);
  });

  it('goes on with it', async () => {
    expect(await workDone(true)).toEqual(['open', 'closing', 'closed']);
  });

  it('loads after the mend: main.tsx imports that first', () => {
    const main = readFileSync(join(__dirname, 'main.tsx'), 'utf8');
    expect(/^import .*$/m.exec(main)?.[0]).toBe("import './steadyScheduler';");
  });
});

describe('steadyImmediate', () => {
  it('does the work once, by the message, and leaves no timer behind', () => {
    const run = vi.fn();
    steadyImmediate()(run);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits only for the first lost message', () => {
    const immediate = steadyImmediate();
    open = false;
    const run = vi.fn(() => void (run.mock.calls.length < 5 && immediate(run)));
    immediate(run);
    vi.advanceTimersByTime(99);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10);
    expect(run).toHaveBeenCalledTimes(5);
  });

  it('goes back to messages after one that was only late', () => {
    const immediate = steadyImmediate();
    open = false;
    immediate(() => {});
    vi.advanceTimersByTime(100);
    open = true;
    immediate(() => {});
    vi.advanceTimersByTime(1); // the timer did this one, and its message came after
    const run = vi.fn();
    immediate(run);
    vi.advanceTimersByTime(0);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does every piece of work in turn, whether or not one fails', () => {
    for (open of [true, false]) {
      const immediate = steadyImmediate();
      const done: number[] = [];
      immediate(() => void done.push(1));
      immediate(() => {
        throw new Error('two');
      });
      immediate(() => void done.push(3));
      expect(() => vi.advanceTimersByTime(200)).toThrow('two');
      vi.advanceTimersByTime(200);
      expect(done).toEqual([1, 3]);
    }
  });
});
