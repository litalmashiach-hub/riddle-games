import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { steadyImmediate } from './steadyScheduler';

/** A message channel whose messages come a moment later, until the engine drops it. */
class Channel {
  static open: Channel[] = [];
  works = true;
  port1: { onmessage: (() => void) | null } = { onmessage: null };
  port2 = { postMessage: () => void (this.works && setTimeout(() => this.works && this.port1.onmessage?.(), 1)) };
  constructor() {
    Channel.open.push(this);
  }
}
const make = () => {
  const immediate = steadyImmediate(Channel as unknown as typeof MessageChannel, 100);
  return { immediate, channel: Channel.open.at(-1)! };
};

describe('steadyImmediate', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('does the work once, by the message, while messages arrive', () => {
    const { immediate } = make();
    const run = vi.fn();
    immediate(run);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does the work by the timer when the channel is dropped with a message under way', () => {
    const { immediate, channel } = make();
    const run = vi.fn();
    immediate(run);
    channel.works = false;
    vi.advanceTimersByTime(99);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('waits only for the first lost message', () => {
    const { immediate, channel } = make();
    channel.works = false;
    immediate(() => {});
    vi.advanceTimersByTime(100);
    const run = vi.fn(() => void (run.mock.calls.length < 5 && immediate(run)));
    immediate(run);
    vi.advanceTimersByTime(5);
    expect(run).toHaveBeenCalledTimes(5);
  });

  it('goes back to messages after one that was only late', () => {
    const { immediate, channel } = make();
    channel.works = false;
    immediate(() => {});
    vi.advanceTimersByTime(100);
    channel.works = true;
    channel.port1.onmessage?.();
    const run = vi.fn();
    immediate(run);
    vi.advanceTimersByTime(0);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
